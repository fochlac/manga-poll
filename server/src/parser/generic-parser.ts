import cheerio, { AnyNode, Cheerio, CheerioAPI } from 'cheerio'
import { getHost } from '../utils/parse'
import { fetchCloudflarePage, testForCloudFlare } from './cloudflare'
import { compareChapters, RemoteChapter } from './compare-chapters'
import { fetchPage } from './request'
import { FrontPageParser, SourceResult, StoredChapters } from './types'

interface ParserOptions {
    browserlessSelector?: string
    normalizeTitle?: (title: string) => string
    selectSeriesEntries: ($: CheerioAPI) => Cheerio<AnyNode>
    getSeriesUrl: ($: CheerioAPI, elem: AnyNode) => string
    getSeriesTitle: ($: CheerioAPI, elem: AnyNode) => string
    getMangaId: (url: string) => string
    getChapters: (options: { $: CheerioAPI; elem: AnyNode; host: string }) => RemoteChapter[]
}

const getPath = (url: string) => url.split('/').slice(3).join('/')

// For sites where the newest chapters of all series are on the front page.
export const createParser = ({
    browserlessSelector,
    normalizeTitle = (title) => title.replace(/[\W_]+/g, ''),
    selectSeriesEntries,
    getSeriesUrl,
    getSeriesTitle,
    getMangaId,
    getChapters
}: ParserOptions): FrontPageParser => {
    function parseFrontPage (sources: Source[], stored: Record<string, StoredChapters>, body: string): SourceResult[] {
        const $ = cheerio.load(body)
        const host = getHost(sources[0].url)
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
            if (!source) {
                return []
            }

            const mangaId = getMangaId(url)
            const hasChanged = source.url !== url || source.title !== title || source.mangaId !== mangaId

            return {
                ...compareChapters(getChapters({ $, elem, host }), source, stored[source.id] || {}),
                source,
                sourceInfo: hasChanged ? { update: { mangaId, url, title } } : undefined
            }
        })
    }

    async function fetchFrontPage (sources: Source[], stored: Record<string, StoredChapters>): Promise<SourceResult[]> {
        try {
            const url = sources[0].url.split('/').slice(0, 3).join('/')
            const page = await fetchPage(url)
            let { body } = page

            try {
                testForCloudFlare(body, page.status)
            }
            catch (e) {
                body = await fetchCloudflarePage(url, browserlessSelector)
            }

            return body ? parseFrontPage(sources, stored, body) : []
        }
        catch (err) {
            const host = getHost(sources[0].url)
            return sources.map((source) => ({
                urls: [],
                source,
                warnings: [[host, `Error fetching frontpage for ${host}: ${err?.message || 'Unknown Error.'}`, 0]]
            }))
        }
    }

    return { fetchFrontPage }
}
