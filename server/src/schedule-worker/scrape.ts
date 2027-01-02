import { asura } from '../parser/parse-asura'
import { fanfox } from '../parser/parse-fanfox'
import { flame } from '../parser/parse-flame'
import { genkan } from '../parser/parse-genkan'
import { madara } from '../parser/parse-madara'
import { mangadex } from '../parser/parse-mangadex'
import { mangagalaxy } from '../parser/parse-mangagalaxy'
import { mangastream } from '../parser/parse-mangastream'
import { webtoon } from '../parser/parse-webtoons'
import { checkSourceType, Parser, ScrapeOptions, SourceType, StoredChapters } from '../parser/types'
import { getHost } from '../utils/parse'
import { ScrapeResult } from './messages'

const parsers: Record<SourceType, Parser> = {
    asura,
    fanfox,
    flame,
    genkan,
    madara,
    mangadex,
    mangagalaxy,
    mangastream,
    webtoon
}

const MAX_JOBS = Math.max(1, Number(process.env.THREADS) || 100)
const MAX_JOBS_PER_HOST = 3

type Job = () => Promise<ScrapeResult[]>

interface HostJobs {
    jobs: Job[]
    count: number
    duration: number
}

function createJobs (sources: Source[], stored: Record<string, StoredChapters>, options: ScrapeOptions, onResult: (result: ScrapeResult) => void) {
    const hosts = new Map<string, HostJobs>()
    const frontPageHosts = new Set<string>()

    function addJob (host: string, jobSources: Source[], run: Job) {
        if (!hosts.has(host)) {
            hosts.set(host, { jobs: [], count: 0, duration: 0 })
        }
        hosts.get(host).count += 1
        hosts.get(host).jobs.push(() => run().catch((e) =>
            jobSources.map(({ id }) => ({ sourceId: id, error: e?.message || String(e) }))
        ))
    }

    sources.forEach((source) => {
        // one broken source must not prevent that the others are checked
        try {
            const host = getHost(source.url)
            if (!checkSourceType(source.type)) {
                return onResult({
                    sourceId: source.id,
                    result: { urls: [], warnings: [[host, `No parser for the type "${source.type}" of ${source.title}.`, 0]] }
                })
            }

            const parser = parsers[source.type as SourceType]
            if ('fetchSeries' in parser) {
                addJob(host, [source], async () => [
                    { sourceId: source.id, result: await parser.fetchSeries(source, stored[source.id] || {}, options) }
                ])
            }
            else if (!frontPageHosts.has(host)) {
                frontPageHosts.add(host)
                const hostSources = sources.filter(({ url }) => getHost(String(url)) === host)
                addJob(host, hostSources, async () =>
                    (await parser.fetchFrontPage(hostSources, stored)).map(({ source, ...result }) => ({ sourceId: source.id, result }))
                )
            }
        }
        catch (e) {
            onResult({ sourceId: source.id, error: e?.message || String(e) })
        }
    })
    return hosts
}

/*
 * Checks all sources and passes the results to onResult as soon as they are available. Only a few jobs of the same host
 * run at the same time, so a slow host can't block the others.
 */
export async function scrape (
    sources: Source[],
    stored: Record<string, StoredChapters>,
    options: ScrapeOptions,
    onResult: (result: ScrapeResult) => void
) {
    const hosts = createJobs(sources, stored, options, onResult)

    // each lane works on one host until nothing is left
    const lanes = Array.from({ length: MAX_JOBS_PER_HOST }, () => Array.from(hosts.values())).flat()
    async function runLanes () {
        for (let lane = lanes.shift(); lane; lane = lanes.shift()) {
            for (let job = lane.jobs.shift(); job; job = lane.jobs.shift()) {
                const start = Date.now()
                ;(await job()).forEach(onResult)
                lane.duration += Date.now() - start
            }
        }
    }
    await Promise.all(Array.from({ length: MAX_JOBS }, runLanes))

    console.log(Array.from(hosts.entries())
        .sort(([host1], [host2]) => host1.localeCompare(host2))
        .map(([host, { count, duration }]) => `${host}: ${count} in ${Math.round(duration / 1000)}s.`)
        .join('\n')
    )
}
