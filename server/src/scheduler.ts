import { join } from 'path'
import { Worker } from 'worker_threads'
import { ScrapeOptions, SourceInfo } from './parser/types'
import { ScrapeResult, WorkerRequest, WorkerResponse } from './schedule-worker/messages'
import { getLinkSources } from './link-storage'
import { getSources, updateSource } from './source-storage'
import { logWarning, resetStatsCache } from './stats'
import { sendTopicMessage } from './subscriptions-controller'
import { addUrl, getUrls, getUrlsOfSources, hasChapters, updateUrl } from './url-storage'
import { storeImage } from './utils/images'
import { getUrlKey } from './utils/keys'
import { getHost } from './utils/parse'

const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE

const RUN_INTERVAL = 10 * MINUTE
const THOROUGH_RUN_INTERVAL = 6 * HOUR
// Results are collected, because each change writes the complete database files
const STORE_INTERVAL = 30 * SECOND
// the worker is stopped, if it delivers nothing for this time
const WORKER_TIME_LIMIT = 15 * MINUTE
const WORKER_EXIT_TIME_LIMIT = 30 * SECOND
const SOURCES_PER_MESSAGE = 10

const nextTick = () => new Promise((resolve) => setImmediate(resolve))

async function sendSources (worker: Worker, sources: Source[], options: ScrapeOptions) {
    const send = (message: WorkerRequest) => worker.postMessage(message)

    for (let start = 0; start < sources.length; start += SOURCES_PER_MESSAGE) {
        const part = sources.slice(start, start + SOURCES_PER_MESSAGE)
        send({
            type: 'SOURCES',
            sources: part,
            chapters: Object.fromEntries(part.map(({ id }) => [id, getUrlsOfSources([id])]))
        })
        // other requests are handled in between
        await nextTick()
    }
    send({ type: 'START', options })
}

// Resolves after the last result. Rejects as soon as the worker dies.
function runWorker (sources: Source[], options: ScrapeOptions, onResult: (result: ScrapeResult) => void): Promise<void> {
    return new Promise((resolve, reject) => {
        // the memory limit only stops the worker, without it the whole server would be stopped
        const worker = new Worker(join(__dirname, 'schedule-worker/fetch-chapters.js'), { resourceLimits: { maxOldGenerationSizeMb: 1024 } })
        let isDone = false
        let error: Error
        let timer = setTimeout(stop, WORKER_TIME_LIMIT)

        function stop () {
            error = error || new Error('The worker doesn\'t answer.')
            // Only if nothing else helps: in the tests, this once crashed the whole process (Node 24 on Windows).
            worker.terminate()
        }

        worker.on('message', (message: WorkerResponse) => {
            if (message.type === 'DONE') {
                isDone = true
                clearTimeout(timer)
                timer = setTimeout(stop, WORKER_EXIT_TIME_LIMIT)
            }
            else {
                timer.refresh()
                onResult(message.result)
            }
        })
        worker.on('error', (e) => {
            error = e
        })
        worker.on('exit', (code) => {
            clearTimeout(timer)
            isDone ? resolve() : reject(error || new Error(`The worker stopped with code ${code}.`))
        })

        sendSources(worker, sources, options).catch((e) => {
            error = e
            stop()
        })
    })
}

async function updateInfo (source: Source, { imageUrl, description, update }: SourceInfo) {
    // it might have been changed or deleted while the cover was loaded
    const getCurrent = () => getSources()[source.id]
    const save = (values: Partial<Source>) => updateSource(source.id, { ...getCurrent(), ...values })

    if (update) {
        console.log(`Updating source ${source.id} from "${source.title}" (${source.url}) to "${update.title}" (${update.url}).`)
        await save(update)
    }

    const isMissing = !source.description || !source.imageUrl
    if (isMissing && description && imageUrl && !imageUrl.includes('fmcdn.mfcdn.net')) {
        const storedImage = await storeImage(source, imageUrl).catch((e) => {
            console.log(`Error storing or fetching image for ${source.title}: ${e?.message || e}`)
            return undefined
        })
        // without a change, clients would load all their data again
        if (storedImage || !getCurrent()?.description) {
            console.log(`Updating source image + description for ${source.title}.`)
            await save({ description, imageUrl: storedImage })
        }
    }
}

function storeResult ({ sourceId, result, error }: ScrapeResult, scrapedSource: Source, isNew: boolean) {
    const source = getSources()[sourceId]
    if (!source) {
        // deleted during the run
        return
    }
    const host = getHost(source.url)
    if (!result) {
        console.log(`Error fetching urls for source ${source.title} on ${host}:\n`, error)
        logWarning(host, 'Unknown Error while fetching chapters.', 0)
        return
    }

    const { sourceInfo, urls, oldUrls, warnings } = result
    if (sourceInfo) {
        const wasEdited = (['title', 'url', 'mangaId'] as const).some((key) => source[key] !== scrapedSource[key])
        updateInfo(source, wasEdited ? { ...sourceInfo, update: undefined } : sourceInfo)
            .catch((e) => console.log(`Error updating source ${source.title}: ${e?.message || e}`))
    }

    // a source that was followed or edited during the run is fetched twice at the same time
    const isStored = (url: Partial<Url>) => Boolean(getUrls()[getUrlKey(url, sourceId)])
    const changedUrls = (oldUrls || []).filter(isStored)
    if (changedUrls.length) {
        console.log(`Updating ${changedUrls.length} urls for source ${source.title}.`)
        changedUrls.forEach((url) => updateUrl(source, url))
    }
    const newUrls = urls.filter((url) => !isStored(url))
    if (newUrls.length) {
        console.log(`${newUrls.length} new urls for ${source.title} on "${host}".`)
        resetStatsCache()
        sendTopicMessage(sourceId)
        // the title might have been updated above
        newUrls.forEach(addUrl(getSources()[sourceId], !hasChapters(sourceId) || isNew))
    }
    warnings?.forEach(([key, message, limit]) => logWarning(key, message, limit))
}

// isNew: use the dates of the site for new chapters, instead of the current time
async function fetchForSources (sources: Source[], isNew: boolean, options: ScrapeOptions) {
    const start = Date.now()
    console.log('Fetching new chapters...')
    const scrapedSources = new Map(sources.map((source) => [source.id, { ...source }]))
    let results: ScrapeResult[] = []

    function storeResults () {
        const current = results
        results = []
        current.forEach((result) => {
            try {
                storeResult(result, scrapedSources.get(result.sourceId), isNew)
            }
            catch (e) {
                console.log(`Error storing the chapters of ${result.sourceId}:`, e?.message || e)
            }
        })
    }

    const timer = setInterval(storeResults, STORE_INTERVAL)
    try {
        if (sources.length) {
            await runWorker(sources, options, (result) => results.push(result))
        }
    }
    finally {
        clearInterval(timer)
        storeResults()
    }
    console.log('Fetching chapters took ' + Math.floor((Date.now() - start) / 1000) + ' seconds.')
}

let isRunning = false
let lastThoroughRun = 0

async function fetchFollowedSources (isNew = false) {
    if (isRunning) {
        console.log('The previous run is still active, skipping this one.')
        return
    }
    isRunning = true
    try {
        const isThorough = Date.now() - lastThoroughRun >= THOROUGH_RUN_INTERVAL
        if (isThorough) {
            lastThoroughRun = Date.now()
        }
        const allSources = getSources()
        const sources = getLinkSources().map((id) => allSources[id]).filter(Boolean)
        await fetchForSources(sources, isNew, { readAll: isThorough, allowBrowser: isThorough })
    }
    catch (e) {
        // an unhandled rejection would stop the server
        console.log('Error fetching chapters:', e?.message || e)
    }
    finally {
        isRunning = false
    }
}

let timer: NodeJS.Timeout

export function init () {
    clearInterval(timer)
    timer = setInterval(fetchFollowedSources, RUN_INTERVAL)
    fetchFollowedSources(true)
}

export const fetchSource = (source: Source, isNew: boolean) => fetchForSources([source], isNew, { readAll: true })
