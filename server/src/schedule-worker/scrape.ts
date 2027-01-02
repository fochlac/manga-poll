import { asura } from '../parser/parse-asura'
import { asuraNovel } from '../parser/parse-asura-novel'
import { fanfox } from '../parser/parse-fanfox'
import { flame } from '../parser/parse-flame'
import { genkan } from '../parser/parse-genkan'
import { madara } from '../parser/parse-madara'
import { mangadex } from '../parser/parse-mangadex'
import { mangagalaxy } from '../parser/parse-mangagalaxy'
import { mangastream } from '../parser/parse-mangastream'
import { webtoon } from '../parser/parse-webtoons'
import { ChapterResult, FrontPageParser, SeriesParser, StoredChapters } from '../parser/types'
import { getHost } from '../utils/parse'

// every type has to be added to parser/types.ts too
const seriesParsers: Record<string, SeriesParser> = { 'asura-novel': asuraNovel, fanfox, genkan, madara, mangadex, webtoon }
const frontPageParsers: Record<string, FrontPageParser> = { asura, flame, mangagalaxy, mangastream }

const MAX_JOBS_PER_HOST = 3

/*
 * Checks all sources and passes the results to onResult as soon as they are available. Each host has its own queue, so a
 * slow one can't block the others.
 */
export async function scrape (
    sources: Source[],
    stored: StoredChapters,
    allowBrowser: boolean,
    onResult: (result: ChapterResult) => void
) {
    async function scrapeHost (host: string) {
        const start = Date.now()
        const hostSources = sources.filter(({ url }) => getHost(url) === host)
        const frontPageSources = hostSources.filter(({ type }) => frontPageParsers[type])
        const seriesSources = hostSources.filter(({ type }) => !frontPageParsers[type])

        // errors are only reported, the other sources are still checked
        const report = ({ id }: Source, name: string) => (e: Error) =>
            onResult({ sourceId: id, urls: [], warnings: [[host, `Error fetching ${name}: ${e.message}`]] })

        async function checkFrontPage () {
            const [source] = frontPageSources
            const results = await frontPageParsers[source.type](frontPageSources, stored, allowBrowser)
            results.forEach(onResult)
        }
        async function checkSeries () {
            for (let source = seriesSources.shift(); source; source = seriesSources.shift()) {
                const check = async () => onResult(await seriesParsers[source.type](source, stored))
                await check().catch(report(source, `chapterlist for ${source.title} on ${host}`))
            }
        }

        await Promise.all([
            frontPageSources.length && checkFrontPage().catch(report(frontPageSources[0], `frontpage for ${host}`)),
            ...Array.from({ length: MAX_JOBS_PER_HOST }, checkSeries)
        ])
        console.log(`${host}: ${hostSources.length} in ${Math.round((Date.now() - start) / 1000)}s.`)
    }

    await Promise.all(Array.from(new Set(sources.map(({ url }) => getHost(url))), scrapeHost))
}
