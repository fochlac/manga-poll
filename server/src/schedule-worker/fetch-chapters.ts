// Entry point of the worker thread. It is started for each run and has no access to the database.
import { parentPort, workerData } from 'worker_threads'
import { scrape } from './scrape'

// an error outside of the jobs, e.g. in the browser, must not stop the others
process.on('unhandledRejection', (e: Error) => console.log('Unhandled error while fetching chapters:', e?.message || e))

const { sources, chapters, allowBrowser } = workerData
scrape(sources, chapters, allowBrowser, (result) => parentPort.postMessage(result))
    // only stops the thread, together with everything that is still open
    .then(() => process.exit())
