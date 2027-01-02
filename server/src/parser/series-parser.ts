import { getHost } from '../utils/parse'
import { ChapterResult, SeriesParser, SourceInfo } from './types'

// Cover and description, if the source doesn't have them yet and the site delivers both.
export function getSourceInfo (source: Source, imageUrl: string, description: string): SourceInfo | undefined {
    return imageUrl?.length && description?.length && (!source.imageUrl || !source.description)
        ? { imageUrl, description }
        : undefined
}

export function createEmptyListResult (source: Source): ChapterResult {
    const host = getHost(source.url)
    return {
        urls: [],
        warnings: [[host, `Invalid chapterlist found for ${source.title} on ${host}: Recieved empty URL-List`, 0]]
    }
}

// For sites where every series has its own page. All errors are returned as warning.
export const createSeriesParser = (fetchSeries: SeriesParser['fetchSeries']): SeriesParser => ({
    fetchSeries: async (source, stored, options) => {
        try {
            return await fetchSeries(source, stored, options)
        }
        catch (err) {
            const host = getHost(source.url)
            const message = `Error fetching chapterlist for ${source.title} on ${host}: ${err?.message || 'Unknown Error.'}`
            return { urls: [], warnings: [[host, message, 0]] }
        }
    }
})
