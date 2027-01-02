// Starts and controls the production build of the server.
const { spawn } = require('child_process')
const { once } = require('events')
const fs = require('fs')
const path = require('path')
const { toDatabase } = require('./data')
const paths = require('./paths')
const { waitFor } = require('./wait')

const SCRAPE_INTERVAL = 10 * 60 * 1000

function createServer ({ folder, gateway }) {
    const dbFolder = path.join(folder, 'db')
    fs.mkdirSync(dbFolder, { recursive: true })
    // below the ports which are used for outgoing connections
    const port = 20000 + Math.floor(Math.random() * 10000)
    gateway.serverPort = port
    let child = null

    async function send (message) {
        const reply = once(child, 'message')
        child.send(message)
        return (await reply)[0]
    }

    const server = {
        url: `http://127.0.0.1:${port}`,
        dbFolder,
        log: '',

        // Writes the given data (see data.js, everything is optional) to the database and starts the server. Without data the current database is used.
        async start (data) {
            if (child) throw new Error('The server is already running.')
            if (data) server.writeDb(toDatabase(data))

            const offset = server.log.length
            child = spawn(process.execPath, [paths.serverEntry], {
                cwd: paths.server,
                stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
                env: {
                    ...process.env,
                    NODE_OPTIONS: `--require "${paths.hook.replace(/\\/g, '/')}"`,
                    // the gateway has the same certificate for all hosts
                    NODE_TLS_REJECT_UNAUTHORIZED: '0',
                    PORT: String(port),
                    DB_PATH: dbFolder,
                    LINK_FAILURE_DELAY: '100',
                    ENVM: '',
                    // no browser is installed there, so the server can't start one which ignores the gateway
                    PLAYWRIGHT_BROWSERS_PATH: path.join(paths.build, 'no-browsers'),
                    E2E_GATEWAY_PORT: String(gateway.port)
                }
            })
            const append = (chunk) => {
                server.log += chunk
            }
            child.stdout.on('data', append)
            child.stderr.on('data', append)
            child.on('exit', (code) => {
                append(`[e2e] Server stopped with code ${code}.\n`)
                child = null
            })
            await waitFor(() => {
                if (!child) throw new Error(`The server didn't start:\n${server.log.slice(offset)}`)
                return server.log.includes('listening to', offset)
            }, 'The server didn\'t start.')
        },

        // Like a deployment: the server stores its data.
        async stop () {
            if (!child) return
            child.send({ type: 'stop' })
            await once(child, 'exit')
        },

        // Like a crash: changes which aren't stored yet are lost.
        async kill () {
            if (!child) return
            child.kill('SIGKILL')
            await once(child, 'exit')
        },

        async restart (data) {
            await server.stop()
            await server.start(data)
        },

        // Skips time on the server, all timers that are due are executed. The clock of the browsers isn't changed.
        advance: (ms) => send({ type: 'advance', ms }),

        // Waits until the scraper isn't running. It also runs after each start and for new sources.
        scraped: () => waitFor(async () => !(await send({})).isScraping, 'The scraper is still running.', 30000),

        // Skips 10 minutes and waits until all sites were checked and the new chapters are available.
        async scrape () {
            await server.scraped()
            await server.advance(SCRAPE_INTERVAL)
            await server.scraped()
        },

        writeDb (files) {
            fs.readdirSync(dbFolder).forEach((file) => fs.rmSync(path.join(dbFolder, file)))
            Object.entries(files).forEach(([name, data]) => fs.writeFileSync(path.join(dbFolder, `${name}.json`), JSON.stringify(data)))
        },

        // Content of a file of the database, e.g. "links". Changes are written after 500ms, chapters after 60s or with stop().
        readDb: (name) => JSON.parse(fs.readFileSync(path.join(dbFolder, `${name}.json`), 'utf8')),

        // isn't stored in any test
        adminPassword: () => /authentication === '(.+)'/.exec(fs.readFileSync(path.join(paths.server, 'dist/utils/authentication.js'), 'utf8'))[1],

        async reset () {
            await server.kill()
            server.log = ''
            server.writeDb({})
        }
    }
    return server
}

module.exports = { createServer }
