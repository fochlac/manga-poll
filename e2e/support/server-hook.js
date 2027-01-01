/*
 * Loaded into the server and all its child processes with NODE_OPTIONS=--require. The application code isn't changed:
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
const { _nodeModulePaths, _resolveFilename } = Module
Module._nodeModulePaths = (from) => (isBuild(from) ? [paths.serverModules] : _nodeModulePaths(from))
Module._resolveFilename = function (request, ...args) {
    // esm is used to load the (CommonJS) script of the worker, but it crashes with Node 24
    if (request === 'esm') {
        return path.join(__dirname, 'esm-shim.js')
    }
    // tiny-worker resolves the script of the worker relative to its own folder
    const match = /^(?:\.\.\/){3}dist\/(.*)/.exec(request)
    if (match) {
        return path.join(paths.server, 'dist', match[1])
    }
    return _resolveFilename.call(this, request, ...args)
}

// --- control ---
if (process.send && process.env.E2E_CONTROL) {
    // only for the server itself, not for its child processes
    delete process.env.E2E_CONTROL
    process.on('message', ({ id, type, ms }) => {
        if (type === 'stop') {
            // there are no signals on windows
            return process.emit('SIGTERM')
        }
        if (type === 'advance') {
            clock.advance(ms)
            process.env.E2E_CLOCK_OFFSET = String(clock.offset)
        }
        process.send({ id })
    })
    process.channel.unref()
}
