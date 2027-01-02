/*
 * The only "internet" of the tests: browsers and server send every request to this port, independent of the host. It
 * answers as https://manga.fochlac.com (proxy to the tested server, like nginx) or as one of the fixture sites.
 * Requests to all other hosts are rejected and make the test fail.
 */
const crypto = require('crypto')
const fs = require('fs')
const http = require('http')
const https = require('https')
const net = require('net')
const path = require('path')

const APP_HOST = 'manga.fochlac.com'
// Requests of the browser itself. They are rejected as well, but they don't make the test fail.
const BROWSER_HOSTS = /(^|\.)(gvt1\.com|google\.com|(update|optimizationguide-pa|content-autofill|safebrowsing)\.googleapis\.com)$/

// self-signed and only used here
const certificate = fs.readFileSync(path.join(__dirname, 'certificate.pem'))
const publicKey = new crypto.X509Certificate(certificate).publicKey.export({ type: 'spki', format: 'der' })

async function createGateway () {
    let requests, answers
    const isSame = (method, path) => (request) => request.method === method && request.path === path
    const gateway = {
        // browsers accept the certificate because of this hash
        spki: crypto.createHash('sha256').update(publicKey).digest('base64'),
        // written by server.js with each start
        serverPort: null,

        reset (values) {
            requests = []
            answers = []
            Object.assign(gateway, { blocked: [], ...values })
        },
        // Bodies of the requests from browsers to manga.fochlac.com
        sent: (method, path) => requests.filter(isSame(method, path)).map(({ body }) => JSON.parse(body)),
        // Answers instead of the server until restore() is called, by default with an error
        answer: (method, path, { status = 200, type = 'application/json', content = '{"valid":false}' }) =>
            answers.push({ method, path, status, type, content }),
        restore () {
            answers = []
        }
    }

    async function handleApp (req, res) {
        const body = Buffer.concat(await req.toArray())
        requests.push({ method: req.method, path: req.url, body })
        const answer = answers.find(isSame(req.method, req.url))
        if (answer) {
            return res.writeHead(answer.status, { 'content-type': answer.type }).end(answer.content)
        }
        const headers = { ...req.headers, proxy_ip: gateway.clientIp }
        http.request({ host: '127.0.0.1', port: gateway.serverPort, method: req.method, path: req.url, headers, agent: false }, (response) => {
            res.writeHead(response.statusCode, response.headers)
            response.pipe(res)
        })
            // same answer as nginx, if the server isn't running
            .on('error', () => (res.headersSent ? res.destroy() : res.writeHead(502).end('<h1>502 Bad Gateway</h1>')))
            .end(body)
    }

    async function handle (req, res) {
        const host = String(req.headers.host).replace(/:\d+$/, '').toLowerCase()
        if (host === APP_HOST) return handleApp(req, res)

        const site = gateway.sites?.find(host)
        if (site) return site.handle(req, res, host)

        if (!BROWSER_HOSTS.test(host)) {
            gateway.blocked.push(`${req.method} ${host}${req.url}`)
        }
        res.writeHead(403).end('Blocked by the e2e tests.')
    }

    const onRequest = (req, res) => void handle(req, res).catch((error) => res.writeHead(500).end(String(error)))
    const plain = http.createServer(onRequest)
    const secure = https.createServer({ key: certificate, cert: certificate }, onRequest)
    const server = net.createServer((socket) => {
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
    return gateway
}

module.exports = { createGateway, APP_HOST }
