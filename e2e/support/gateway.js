/*
 * The only "internet" of the tests: browsers and server send every request to this port, independent of the host. It
 * answers as https://manga.fochlac.com (proxy to the tested server, like nginx) or as one of the fixture sites.
 * Requests to all other hosts are rejected and make the test fail.
 */
const http = require('http')
const https = require('https')
const net = require('net')
const tls = require('tls')
const { createCertificates } = require('./certificates')

const APP_HOST = 'manga.fochlac.com'
// Requests of the browser itself. They are rejected as well, but they don't make the test fail.
const BROWSER_HOSTS = /(^|\.)(gvt1\.com|google\.com|(update|optimizationguide-pa|content-autofill|safebrowsing)\.googleapis\.com)$/

async function createGateway (folder) {
    const certificates = createCertificates(folder)
    const contexts = {}
    const sockets = new Set()
    const gateway = {
        caFile: certificates.caFile,
        spki: certificates.spki,
        // set for each test
        serverPort: null,
        clientIp: 'browser',
        sites: null,
        requests: [],
        blocked: []
    }

    const getHost = (req) => String(req.headers.host).replace(/:\d+$/, '').toLowerCase()

    function proxy (req, res) {
        const headers = { ...req.headers, proxy_ip: gateway.clientIp }
        const options = { host: '127.0.0.1', port: gateway.serverPort, method: req.method, path: req.url, headers, agent: false }
        const upstream = http.request(options, (response) => {
            res.writeHead(response.statusCode, response.headers)
            response.pipe(res)
        })
        // same answer as nginx, if the server isn't running
        upstream.on('error', () => (res.headersSent ? res.destroy() : res.writeHead(502, { 'content-type': 'text/html' }).end('<h1>502 Bad Gateway</h1>')))
        req.pipe(upstream)
    }

    async function handle (req, res) {
        const host = getHost(req)
        gateway.requests.push({ host, method: req.method, path: req.url, time: Date.now() })
        if (host === APP_HOST) {
            return proxy(req, res)
        }
        const site = gateway.sites?.find(host)
        if (site) {
            return site.handle(req, res, host)
        }
        if (!BROWSER_HOSTS.test(host)) {
            gateway.blocked.push(`${req.method} ${host}${req.url}`)
        }
        res.writeHead(403).end('Blocked by the e2e tests.')
    }

    const onRequest = (req, res) => handle(req, res).catch((error) => res.writeHead(500).end(String(error)))
    const plain = http.createServer((req, res) => void onRequest(req, res))
    const secure = https.createServer({
        SNICallback: (host, callback) => {
            contexts[host] = contexts[host] || tls.createSecureContext({ key: certificates.key, cert: certificates.create(host) })
            callback(null, contexts[host])
        }
    }, (req, res) => void onRequest(req, res))

    const server = net.createServer((socket) => {
        sockets.add(socket)
        socket.on('close', () => sockets.delete(socket))
        socket.on('error', () => socket.destroy())
        socket.once('data', (data) => {
            socket.pause()
            socket.unshift(data)
            const isTls = data[0] === 0x16
            ;(isTls ? secure : plain).emit('connection', socket)
            if (!isTls) socket.resume()
        })
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    gateway.port = server.address().port

    gateway.reset = ({ sites, clientIp }) => Object.assign(gateway, { sites, clientIp, requests: [], blocked: [] })
    gateway.close = () => {
        sockets.forEach((socket) => socket.destroy())
        return new Promise((resolve) => server.close(resolve))
    }
    return gateway
}

module.exports = { createGateway, APP_HOST }
