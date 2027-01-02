/*
 * Optional proxy between the gateway and the server, only active in tests which use the fixture "traffic". It records
 * what the browsers send, lets single requests fail and simulates a new release of the web app.
 */
const http = require('http')

const parse = (text) => {
    try {
        return JSON.parse(text)
    }
    catch (e) {
        return text
    }
}

async function createTraffic (gateway) {
    let serverPort = gateway.serverPort
    let rules = []
    let release = null
    const requests = []
    const matches = (method, path) => (request) => request.method === method &&
        (path instanceof RegExp ? path.test(request.path) : request.path === path)

    function forward (req, body, callback) {
        const headers = { ...req.headers }
        if (release) {
            // the whole file is needed to change it
            const names = ['if-none-match', 'if-modified-since', 'accept-encoding']
            names.forEach((name) => delete headers[name])
        }
        return new Promise((resolve, reject) => {
            http.request({ host: '127.0.0.1', port: serverPort, method: req.method, path: req.url, headers, agent: false }, (response) => resolve(callback(response)))
                .on('error', reject)
                .end(body)
        })
    }

    const proxy = http.createServer(async (req, res) => {
        const body = Buffer.concat(await req.toArray())
        const request = { method: req.method, path: req.url, body: parse(body.toString()), status: null }
        requests.push(request)
        const writeHead = (status, headers) => {
            request.status = status
            return res.writeHead(status, headers)
        }

        const answer = rules.find(({ matches }) => matches(request))?.answer(request.body)
        if (answer) {
            const { status, json } = answer
            return writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(json))
        }
        try {
            await forward(req, body, async (response) => {
                if (!release || req.url.startsWith('/api/') || !/html|javascript/.test(response.headers['content-type'])) {
                    writeHead(response.statusCode, response.headers)
                    return response.pipe(res)
                }
                const { etag, 'last-modified': _modified, 'content-length': _length, ...headers } = response.headers // eslint-disable-line no-unused-vars
                const content = Buffer.concat(await response.toArray()).toString()
                writeHead(response.statusCode, headers).end(release(content))
            })
        }
        catch (e) {
            // same answer as nginx
            res.headersSent ? res.destroy() : writeHead(502, { 'content-type': 'text/html' }).end('<h1>502 Bad Gateway</h1>')
        }
    })
    await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve))
    const { port } = proxy.address()
    // the server writes its port with each start
    Object.defineProperty(gateway, 'serverPort', {
        configurable: true,
        enumerable: true,
        get: () => port,
        set: (value) => {
            serverPort = value
        }
    })

    const answer = (method, path, answer) => rules.push({ matches: matches(method, path), answer })
    return {
        // { method, path, body, status } of all requests to manga.fochlac.com, status is null until the server has answered
        requests,
        // Bodies of the answered requests, path: string or RegExp
        sent: (method, path) => requests.filter((request) => request.status && matches(method, path)(request)).map(({ body }) => body),
        // All operations that were sent to the account
        operations: () => requests.filter(matches('POST', /^\/api\/links\/\d+\/sync$/)).flatMap(({ body }) => body.operations),

        // Answers instead of the server: answer('POST', '/api/sources', (body) => ({ status: 200, json: {} })). The server
        // gets the request if the function returns nothing.
        answer,
        fail: (method, path, status = 500) => answer(method, path, () => ({ status, json: { valid: false } })),
        // The server answers everything again
        restore () {
            rules = []
        },

        /*
         * Publishes a new release of the web app, which shows the given name in the footer. A release has a new build time,
         * webpack writes it into the service worker.
         */
        releaseWeb (name) {
            const time = Date.now()
            release = (text) => text.replace(/version_\d{13}/g, `version_${time}`).replace(/Designed and developed/g, name)
        },

        async close () {
            Object.defineProperty(gateway, 'serverPort', { configurable: true, enumerable: true, writable: true, value: serverPort })
            proxy.closeAllConnections()
            await new Promise((resolve) => proxy.close(resolve))
        }
    }
}

module.exports = { createTraffic }
