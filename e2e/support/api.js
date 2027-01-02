// Client for the API, used like the released versions of the extension and the web app do it.
const http = require('http')
const { ACCOUNT } = require('./data')

function createApi ({ server, clientIp }) {
    // not fetch(), on Windows Node 24 might crash if the process ends shortly after using it
    const request = (method, path, body, headers) => new Promise((resolve, reject) => {
        http.request(`${server.url}/api${path}`, {
            method,
            agent: false,
            headers: { 'Content-Type': 'application/json', msuid: 'e2e', proxy_ip: clientIp, ...headers }
        }, async (response) => {
            const text = Buffer.concat(await response.toArray()).toString()
            const isJson = response.headers['content-type']?.includes('json')
            const data = isJson ? JSON.parse(text) : text
            resolve({ status: response.statusCode, body: data, payload: data.payload })
        }).on('error', reject).end(body && JSON.stringify(body))
    })

    const api = {
        get: (path, headers) => request('GET', path, undefined, headers),
        post: (path, body, headers) => request('POST', path, body, headers),
        put: (path, body, headers) => request('PUT', path, body, headers),
        delete: (path, headers) => request('DELETE', path, undefined, headers),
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
