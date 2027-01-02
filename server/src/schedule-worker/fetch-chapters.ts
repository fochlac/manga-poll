// Entry point of the worker thread. It is started for each run and has no access to the database.
import { parentPort } from 'worker_threads'
import { allowBrowser, closeBrowser } from '../parser/cloudflare'
import { ScrapeOptions, StoredChapters } from '../parser/types'
import { WorkerRequest, WorkerResponse } from './messages'
import { scrape } from './scrape'

const sources: Source[] = []
const chapters: Record<string, StoredChapters> = {}

const send = (message: WorkerResponse) => parentPort.postMessage(message)

// an error outside of the jobs, e.g. in the browser, must not stop the others
process.on('unhandledRejection', (e: Error) => console.log('Unhandled error while fetching chapters:', e?.message || e))

async function run (options: ScrapeOptions) {
    allowBrowser(options.allowBrowser)
    await scrape(sources, chapters, options, (result) => send({ type: 'RESULT', result }))
    send({ type: 'DONE' })
    await closeBrowser()
    // nothing else keeps the thread alive
    parentPort.close()
}

parentPort.on('message', (message: WorkerRequest) => {
    if (message.type === 'SOURCES') {
        sources.push(...message.sources)
        Object.assign(chapters, message.chapters)
    }
    else {
        // stops the thread, so the scheduler notices it
        run(message.options).catch((e) => setImmediate(() => {
            throw e
        }))
    }
})
