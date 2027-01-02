// Starts and controls the production build of the server.
const { spawn } = require('child_process')
const fs = require('fs')
const net = require('net')
const path = require('path')
const { toDatabase } = require('./data')
const paths = require('./paths')
const { waitFor } = require('./wait')

const MINUTE = 60 * 1000
const SCRAPE_INTERVAL = 10 * MINUTE
// The only place that depends on the log messages of the server. Both are written once per run of the scraper.
const SCRAPE_STARTED = /^Fetching new chapters\.\.\./gm
const SCRAPE_FINISHED = /^(Fetching chapters took|Error fetching chapters:|Unexpected Error while (creating|updating) source)/gm

const getFreePort = () => new Promise((resolve) => {
    const server = net.createServer().listen(0, '0.0.0.0', () => {
        const { port } = server.address()
        server.close(() => resolve(port))
    })
})

function createServer ({ folder, gateway }) {
    const dbFolder = path.join(folder, 'db')
    fs.mkdirSync(dbFolder, { recursive: true })

    let child = null
    let log = ''
    let lastId = 0
    const replies = new Map()
    const count = (regex) => (log.match(regex) || []).length

    function request (message) {
        return new Promise((resolve, reject) => {
            const id = ++lastId
            replies.set(id, resolve)
            child.send({ id, ...message }, (error) => error && reject(error))
        })
    }

    const server = {
        url: null,
        get isRunning () {
            return Boolean(child)
        },
        get log () {
            return log
        },

        /*
         * Writes the given data (see data.js, everything is optional) to the database and starts the server. Without data
         * the current database is used. env overwrites environment variables of the server.
         */
        async start (data, { env = {}, pauseFactor = 0.01 } = {}) {
            if (child) throw new Error('The server is already running.')
            if (data) server.writeDb(toDatabase(data))

            for (let attempt = 0; attempt < 3; attempt++) {
                const port = await getFreePort()
                const start = log.length
                child = spawn(process.execPath, [paths.serverEntry], {
                    cwd: paths.server,
                    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
                    env: {
                        ...process.env,
                        NODE_OPTIONS: `--require "${paths.hook.replace(/\\/g, '/')}"`,
                        NODE_EXTRA_CA_CERTS: gateway.caFile,
                        PORT: String(port),
                        DB_PATH: dbFolder,
                        // no browser is installed there, so the server can't start one which ignores the gateway
                        PLAYWRIGHT_BROWSERS_PATH: path.join(paths.build, 'no-browsers'),
                        MANGA_GAPI_SERVER_KEY: '',
                        ENVM: '',
                        E2E_GATEWAY_PORT: String(gateway.port),
                        E2E_PAUSE_FACTOR: String(pauseFactor),
                        ...env
                    }
                })
                const current = child
                const append = (chunk) => {
                    log += chunk
                }
                current.stdout.on('data', append)
                current.stderr.on('data', append)
                current.on('message', ({ id }) => {
                    replies.get(id)?.()
                    replies.delete(id)
                })
                current.on('exit', (code) => {
                    append(`[e2e] Server stopped with code ${code}.\n`)
                    if (child === current) child = null
                })

                try {
                    await waitFor(() => {
                        if (!child) throw new Error(`The server didn't start:\n${log.slice(start)}`)
                        // the first run of the scraper starts immediately
                        return log.slice(start).includes('listening to') && log.slice(start).match(SCRAPE_STARTED)
                    }, () => `The server didn't start:\n${log.slice(start)}`)
                    server.url = `http://127.0.0.1:${port}`
                    gateway.serverPort = port
                    return
                }
                catch (error) {
                    // Two parallel workers can race on the ephemeral port between getFreePort() and listen().
                    if (attempt < 2 && log.slice(start).includes('EADDRINUSE')) continue
                    throw error
                }
            }
        },

        // Like a deployment: the server gets the chance to store its data.
        async stop () {
            if (!child) return
            const exited = new Promise((resolve) => child.once('exit', resolve))
            child.send({ type: 'stop' })
            await exited
        },

        // Like a crash, changes of the last 500ms might be lost.
        async kill () {
            if (!child) return
            const exited = new Promise((resolve) => child.once('exit', resolve))
            child.kill('SIGKILL')
            await exited
        },

        async restart (data, options) {
            await server.stop()
            await server.start(data, options)
        },

        // Skips time on the server, all timers that are due are executed. The clock of the browsers isn't changed.
        advance: (ms) => request({ type: 'advance', ms }),

        // The worker thread of the active run dies, the server itself keeps running.
        crashScraper: () => request({ type: 'crashScraper' }),

        // Waits until the scraper isn't running. It also runs after each start and for new sources.
        scraped: () => waitFor(() => count(SCRAPE_STARTED) <= count(SCRAPE_FINISHED), 'The scraper is still running.', 30000),

        // Skips 10 minutes and waits until all sites were checked and the new chapters are available.
        async scrape () {
            await server.scraped()
            const before = count(SCRAPE_STARTED)
            await server.advance(SCRAPE_INTERVAL)
            await waitFor(() => count(SCRAPE_STARTED) > before, 'The scraper was not started after 10 minutes.')
            await server.scraped()
        },

        writeDb (files) {
            fs.readdirSync(dbFolder).forEach((file) => fs.rmSync(path.join(dbFolder, file)))
            Object.entries(files).forEach(([name, data]) => fs.writeFileSync(path.join(dbFolder, `${name}.json`), JSON.stringify(data)))
        },

        // Writes a raw file (e.g. "sources.json" or "sources.json.backup") into the database folder without clearing other files.
        writeRawDb (filename, content) {
            fs.writeFileSync(path.join(dbFolder, filename), content)
        },

        listDbFiles: () => fs.readdirSync(dbFolder),

        // Content as text, e.g. of "urls.json.backup"
        readRawDb: (filename) => fs.readFileSync(path.join(dbFolder, filename), 'utf8'),

        // Time of the last write of each file
        dbTimes: () => Object.fromEntries(fs.readdirSync(dbFolder).map((file) => [file, fs.statSync(path.join(dbFolder, file)).mtimeMs])),

        // Content of a file of the database, e.g. "links". The server writes changes after at most 500ms.
        readDb: (name) => JSON.parse(fs.readFileSync(path.join(dbFolder, `${name}.json`), 'utf8')),

        // Stops the server first so pending delayed writes are flushed to disk, then reads the database file.
        async readDbFlushed (name) {
            await server.stop()
            return server.readDb(name)
        },

        // Reads the admin password at runtime from the compiled server build without storing it in any test file.
        adminPassword () {
            const source = fs.readFileSync(path.join(paths.server, 'dist', 'utils', 'authentication.js'), 'utf8')
            const match = /authentication\s*===\s*(['"])((?:\\.|(?!\1).)*)\1/.exec(source)
            if (!match) throw new Error('Unable to read admin password from the server build.')
            return match[2]
        },

        async reset () {
            await server.kill()
            log = ''
            server.writeDb({})
        }
    }
    return server
}

module.exports = { createServer }
