/*
 * Loaded into the server and its worker threads with NODE_OPTIONS=--require. The application code isn't changed:
 *
 * 1. Every outgoing connection ends up at the gateway of the test, which answers as the manga sites.
 * 2. Time can be skipped. Timers of at least 20 seconds, e.g. the 10 minute scrape, only run if enough time is skipped.
 * 3. The temporary build uses the modules of ./server/node_modules.
 */
const Module = require('module')
const net = require('net')
const path = require('path')
const { isMainThread } = require('worker_threads')
const paths = require('./paths')

// --- network ---
const isLocal = (host) => !host || /^(localhost|127\.[\d.]+|::1)$/.test(host)
const { connect } = net.Socket.prototype
net.Socket.prototype.connect = function (...args) {
    // net.connect() passes the already normalized arguments as array
    const normalized = Array.isArray(args[0]) ? args[0] : net._normalizeArgs(args)
    const [options] = normalized
    if (!options.path && !isLocal(options.host)) {
        normalized[0] = { ...options, host: '127.0.0.1', port: Number(process.env.E2E_GATEWAY_PORT), lookup: undefined }
    }
    return connect.call(this, normalized)
}

// --- time ---
const LONG = 20 * 1000
const NEVER = 2 ** 31 - 1
const RealDate = Date
let offset = Number(process.env.E2E_CLOCK_OFFSET) || 0
const longTimers = new Map()

global.Date = class extends RealDate {
    constructor (...args) {
        args.length ? super(...args) : super(RealDate.now() + offset)
    }
    static now () {
        return RealDate.now() + offset
    }
}
;['Timeout', 'Interval'].forEach((name) => {
    const { [`set${name}`]: set, [`clear${name}`]: clear } = global
    global[`set${name}`] = (fn, delay, ...args) => {
        if (!(delay >= LONG)) return set(fn, delay, ...args)
        const timer = set(() => null, NEVER)
        longTimers.set(timer, { fn, delay, due: Date.now() + delay, isInterval: name === 'Interval' })
        return timer
    }
    global[`clear${name}`] = (timer) => {
        longTimers.delete(timer)
        clear(timer)
    }
})

// Like waking up a computer: each timer that is due runs once, even if an interval was missed several times.
function advance (ms) {
    offset += ms
    // for threads that are started later
    process.env.E2E_CLOCK_OFFSET = String(offset)
    Array.from(longTimers).filter(([, { due }]) => due <= Date.now()).forEach(([timer, { fn, delay, isInterval }]) => {
        isInterval ? longTimers.set(timer, { fn, delay, due: Date.now() + delay, isInterval }) : clearTimeout(timer)
        fn()
    })
}

// --- modules ---
const { _nodeModulePaths } = Module
Module._nodeModulePaths = (from) => (path.resolve(from).startsWith(paths.server) ? [paths.serverModules] : _nodeModulePaths(from))

// --- control ---
if (isMainThread) {
    let scraperCount = 0
    process.on('worker', (worker) => {
        scraperCount++
        worker.on('exit', () => scraperCount--)
    })
    process.on('message', ({ type, ms }) => {
        // there are no signals on windows
        if (type === 'stop') return process.emit('SIGTERM')
        if (type === 'advance') advance(ms)
        process.send({ isScraping: scraperCount > 0 })
    })
}
