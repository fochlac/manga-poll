import cheerio, { AnyNode, Cheerio, CheerioAPI } from 'cheerio'
import { getLastPathSegment } from '../utils/parse'
import { compareChapters, RemoteChapter } from './compare-chapters'
import { fetchBody } from './request'
import { FrontPageParser } from './types'

interface ParserOptions {
    normalizeTitle?: (title: string) => string
    selectSeriesEntries: ($: CheerioAPI) => Cheerio<AnyNode>
    getSeriesUrl: ($: CheerioAPI, elem: AnyNode) => string
    getSeriesTitle: ($: CheerioAPI, elem: AnyNode) => string
    getChapters: ($: CheerioAPI, elem: AnyNode) => RemoteChapter[]
}

const getPath = (url: string) => url.split('/').slice(3).join('/')

async function fetchFrontPage (url: string, allowBrowser: boolean) {
    try {
        return await fetchBody(url)
    }
    catch (e) {
        if (!e.message.includes('Cloudflare')) throw e
        console.log(`Cloudflare detected for ${url}.`)
        // not an error, the page is read in a later run
        if (!allowBrowser) return ''
        const { fetchWithBrowser } = await import('./browser')
        return fetchWithBrowser(url)
    }
}

// For sites where the newest chapters of all series are on the front page.
export const createParser = ({
    normalizeTitle = (title) => title.replace(/[\W_]+/g, ''),
    selectSeriesEntries,
    getSeriesUrl,
    getSeriesTitle,
    getChapters
}: ParserOptions): FrontPageParser => async (sources, stored, allowBrowser) => {
    const $ = cheerio.load(await fetchFrontPage(new URL(sources[0].url).origin, allowBrowser))
    const trackedSeries: Record<string, Source> = {}
    sources.forEach((source) => {
        trackedSeries[getPath(source.url)] = source
        const title = normalizeTitle(source.title)
        if (title) {
            trackedSeries[title] = source
        }
    })

    return selectSeriesEntries($).toArray().flatMap((elem) => {
        const url = getSeriesUrl($, elem)
        const title = getSeriesTitle($, elem)
        const source = trackedSeries[getPath(url)] || trackedSeries[normalizeTitle(title)]

        return source ? {
            ...compareChapters(getChapters($, elem), source, stored),
            update: { mangaId: getLastPathSegment(url), url, title }
        } : []
    })
}
