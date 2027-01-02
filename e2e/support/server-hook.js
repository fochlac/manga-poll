/*
 * Loaded into the server and its worker threads with NODE_OPTIONS=--require. The application code isn't changed:
 *
 * 1. Every outgoing connection ends up at the gateway of the test, which answers as the manga sites. DNS and UDP to
 *    anything but this computer fail and are written to the log, which makes the test fail.
 * 2. Time can be skipped, see clock.js.
 * 3. The temporary build uses the modules of ./server/node_modules.
 */
const dgram = require('dgram')
const dns = require('dns')
const Module = require('module')
const net = require('net')
const path = require('path')
const workerThreads = require('worker_threads')
const { installClock } = require('./clock')
const paths = require('./paths')

const gatewayPort = Number(process.env.E2E_GATEWAY_PORT)
const isLocal = (host) => !host || /^(localhost|127(\.\d+){3}|::1|::ffff:127(\.\d+){3}|0\.0\.0\.0|::)$/.test(host)
const blocked = (type, host) => {
    console.log(`[e2e-blocked] ${type} ${host}`)
    return Object.assign(new Error(`Blocked by the e2e tests: ${type} ${host}`), { code: 'ENOTFOUND' })
}

// --- network ---
const { connect } = net.Socket.prototype
net.Socket.prototype.connect = function (...args) {
    // net.connect() passes the already normalized arguments as array
    const normalized = Array.isArray(args[0]) ? args[0] : net._normalizeArgs(args)
    const options = normalized[0]
    if (!options.path && !isLocal(options.host)) {
        normalized[0] = { ...options, host: '127.0.0.1', port: gatewayPort, lookup: undefined }
    }
    return connect.call(this, normalized)
}

const lookup = dns.lookup
dns.lookup = (host, options, callback = options) =>
    (isLocal(host) ? lookup(host, options, callback) : process.nextTick(callback, blocked('dns', host)))
const promiseLookup = dns.promises.lookup
dns.promises.lookup = async (host, options) => {
    if (!isLocal(host)) throw blocked('dns', host)
    return promiseLookup(host, options)
}
Object.keys(dns).filter((name) => /^(resolve|reverse)/.test(name)).forEach((name) => {
    dns[name] = (host, ...args) => process.nextTick(args.pop(), blocked('dns', host))
    dns.promises[name] = async (host) => {
        throw blocked('dns', host)
    }
})
const { send } = dgram.Socket.prototype
dgram.Socket.prototype.send = function (...args) {
    const host = args.slice(1).find((arg) => typeof arg === 'string')
    if (!isLocal(host)) throw blocked('udp', host)
    return send.apply(this, args)
}

// --- time ---
const clock = installClock({
    offset: Number(process.env.E2E_CLOCK_OFFSET) || 0,
    pauseFactor: Number(process.env.E2E_PAUSE_FACTOR) || 1
})

// --- modules ---
const isBuild = (folder) => path.resolve(folder).startsWith(paths.server)
const { _nodeModulePaths } = Module
Module._nodeModulePaths = (from) => (isBuild(from) ? [paths.serverModules] : _nodeModulePaths(from))

// --- control ---
const crashChannel = new workerThreads.BroadcastChannel('e2e-crash-scraper')
crashChannel.unref()
if (!workerThreads.isMainThread) {
    crashChannel.onmessage = () => {
        throw new Error('Crash caused by the test.')
    }
}
else if (process.send) {
    process.on('message', ({ id, type, ms }) => {
        if (type === 'stop') {
            // there are no signals on windows
            return process.emit('SIGTERM')
        }
        if (type === 'advance') {
            clock.advance(ms)
            // for threads that are started later
            process.env.E2E_CLOCK_OFFSET = String(clock.offset)
        }
        if (type === 'crashScraper') {
            crashChannel.postMessage(null)
        }
        process.send({ id })
    })
    process.channel.unref()
}
