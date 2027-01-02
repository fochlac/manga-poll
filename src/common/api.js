const TIMEOUT = 30 * 1000

export function API (baseUrl, db) {
    async function request (method, path, body) {
        const response = await fetch(`${baseUrl}/api${path}`, {
            method,
            body: body && JSON.stringify(body),
            // missing in Safari 15
            signal: AbortSignal.timeout?.(TIMEOUT),
            headers: {
                msuid: await db.getUserId(),
                Accept: 'application/json',
                'Content-Type': 'application/json'
            }
        })
        return response.status === 204 ? { valid: true } : response.json()
    }

    async function requestPayload (method, path, body) {
        const { valid, payload } = await request(method, path, body)
        if (!valid) {
            throw new Error(`Request to "${path}" failed.`)
        }
        return payload
    }

    return {
        Urls: {
            read: (sources, limit, date, requiredPerSource) =>
                requestPayload('POST', '/urls/fetch', { sources, date, limit, requiredPerSource })
        },
        Source: {
            insert: (source) => requestPayload('POST', '/sources', source)
        },
        Link: {
            insert: (account) => requestPayload('POST', '/links', account),
            read: (key) => requestPayload('GET', `/links/${key}`),
            update: (key, account) => requestPayload('PUT', `/links/${key}`, account),
            sync: (key, changes) => request('POST', `/links/${key}/sync`, changes),
            delete: (key) => requestPayload('DELETE', `/links/${key}`)
        },
        Hosts: {
            read: () => requestPayload('GET', '/sources/hosts')
        }
    }
}
