// Client for the API, used like the released versions of the extension and the web app do it.
const http = require('http')
const { ACCOUNT } = require('./data')

// not fetch(), on Windows Node 24 might crash if the process ends shortly after using it
const send = (url, { body, ...options }) => new Promise((resolve, reject) => {
    const request = http.request(url, { agent: false, ...options }, async (response) => {
        try {
            const buffer = Buffer.concat(await response.toArray())
            resolve({ status: response.statusCode, headers: response.headers, buffer, text: buffer.toString() })
        }
        catch (error) {
            reject(error)
        }
    })
    request.on('error', reject)
    request.end(body)
})

function createApi ({ server, clientIp }) {
    const parseBody = (text) => {
        try {
            return JSON.parse(text)
        }
        catch (e) {
            return text
        }
    }

    async function request (method, path, body, headers) {
        const { status, text } = await send(`${server.url}/api${path}`, {
            method,
            body: body === undefined ? undefined : JSON.stringify(body),
            headers: { 'Content-Type': 'application/json', msuid: 'e2e', proxy_ip: clientIp, ...headers }
        })
        const data = parseBody(text)
        return { status, body: data, payload: data?.payload }
    }

    async function raw (method, fullPath, { body, headers = {} } = {}) {
        const { status, headers: responseHeaders, buffer, text } = await send(`${server.url}${fullPath}`, {
            method,
            body,
            headers: { proxy_ip: clientIp, ...headers }
        })
        return { status, headers: responseHeaders, buffer, text, body: parseBody(text) }
    }

    const api = {
        get: (path, headers) => request('GET', path, undefined, headers),
        post: (path, body, headers) => request('POST', path, body, headers),
        put: (path, body, headers) => request('PUT', path, body, headers),
        delete: (path, headers) => request('DELETE', path, undefined, headers),
        raw,
        request,
        adminHeaders: () => ({ authentication: server.adminPassword() }),

        // The stored account including its sources
        account: async (key = ACCOUNT.key) => (await api.get(`/links/${key}`)).payload,
        // Ids of the followed series
        followed: async (key) => (await api.account(key)).sources.map(({ id }) => id),
        sync: (operations, { key = ACCOUNT.key, lastModified = 0 } = {}) => api.post(`/links/${key}/sync`, { lastModified, operations }),
        // Creates the source like the extension does it, adds it to the account and returns it. Waits for the first scrape.
        async follow (source, key) {
            const { status, payload } = await api.post('/sources', source)
            if (status !== 200) throw new Error(`Unable to create the source, status ${status}.`)
            await api.sync([{ type: 'follow', id: payload.id }], { key })
            return payload
        },
        // All chapters of a source, newest first
        chapters: async (sourceId) => (await api.post('/urls/fetch', { sources: [sourceId], requiredPerSource: 10000 })).payload
    }
    return api
}

module.exports = { createApi }
