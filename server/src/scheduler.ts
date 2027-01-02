import { join } from 'path'
import { Worker } from 'worker_threads'
import { ChapterResult } from './parser/types'
import { getLinkSources } from './link-storage'
import { getSources, updateSource } from './source-storage'
import { logWarning, resetStatsCache } from './stats'
import { addUrl, getUrlsOfSources, hasChapters, updateUrl } from './url-storage'
import { storeImage } from './utils/images'

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE

const RUN_INTERVAL = 10 * MINUTE
const BROWSER_INTERVAL = 6 * HOUR
// only if the worker hangs, all its requests have their own limits
const WORKER_TIME_LIMIT = HOUR

async function updateInfo (source: Source, { imageUrl, description, update }: ChapterResult) {
    await updateSource(source.id, { ...source, ...update })

    const isMissing = !source.description || !source.imageUrl
    // the images of the last host can't be loaded
    if (isMissing && description && imageUrl && !imageUrl.includes('fmcdn.mfcdn.net')) {
        const storedImage = await storeImage(source, imageUrl).catch((e) => {
            console.log(`Error storing or fetching image for ${source.title}: ${e?.message || e}`)
            return undefined
        })
        await updateSource(source.id, { ...source, description, imageUrl: storedImage })
    }
}

function storeResult (result: ChapterResult, isNew: boolean) {
    const { sourceId, urls, oldUrls, warnings } = result
    const source = getSources()[sourceId]
    if (!source) {
        // deleted during the run
        return
    }
    updateInfo(source, result).catch((e) => console.log(`Error updating source ${source.title}: ${e?.message || e}`))
    oldUrls?.forEach((url) => updateUrl(source, url))
    if (urls.length) {
        console.log(`${urls.length} new urls for ${source.title}.`)
        resetStatsCache()
        urls.forEach(addUrl(source, !hasChapters(sourceId) || isNew))
    }
    warnings?.forEach(([key, message]) => logWarning(key, message))
}

// isNew: use the dates of the site for new chapters, instead of the current time
async function fetchForSources (sources: Source[], isNew: boolean, allowBrowser = false) {
    const start = Date.now()
    console.log('Fetching new chapters...')

    await new Promise<void>((resolve, reject) => {
        const worker = new Worker(join(__dirname, 'schedule-worker/fetch-chapters.js'), {
            workerData: { sources, chapters: getUrlsOfSources(sources.map(({ id }) => id)), allowBrowser },
            // without it, a lack of memory would stop the whole server
            resourceLimits: { maxOldGenerationSizeMb: 1024 }
        })
        const timer = setTimeout(() => worker.terminate(), WORKER_TIME_LIMIT)

        worker.on('message', (result: ChapterResult) => {
            try {
                storeResult(result, isNew)
            }
            catch (e) {
                console.log(`Error storing the chapters of ${result.sourceId}:`, e?.message || e)
            }
        })
        worker.on('error', reject)
        worker.on('exit', (code) => {
            clearTimeout(timer)
            code ? reject(new Error(`The worker stopped with code ${code}.`)) : resolve()
        })
    })
    console.log('Fetching chapters took ' + Math.floor((Date.now() - start) / 1000) + ' seconds.')
}

let isRunning = false
let lastBrowserRun = 0

async function fetchFollowedSources (isNew = false) {
    if (isRunning) {
        console.log('The previous run is still active, skipping this one.')
        return
    }
    isRunning = true
    try {
        const allowBrowser = Date.now() - lastBrowserRun >= BROWSER_INTERVAL
        if (allowBrowser) {
            lastBrowserRun = Date.now()
        }
        const allSources = getSources()
        await fetchForSources(getLinkSources().map((id) => allSources[id]).filter(Boolean), isNew, allowBrowser)
    }
    catch (e) {
        // an unhandled rejection would stop the server
        console.log('Error fetching chapters:', e?.message || e)
    }
    finally {
        isRunning = false
    }
}

export function init () {
    setInterval(fetchFollowedSources, RUN_INTERVAL)
    fetchFollowedSources(true)
}

export const fetchSource = (source: Source, isNew: boolean) => fetchForSources([source], isNew)
