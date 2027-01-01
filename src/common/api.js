const TIMEOUT = 30 * 1000

export function API (baseUrl, db) {
    async function request (method, path, body) {
        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), TIMEOUT)
        try {
            const response = await fetch(`${baseUrl}/api${path}`, {
                method,
                body: body && JSON.stringify(body),
                signal: controller.signal,
                headers: {
                    msuid: await db.settings.uid.read(),
                    Accept: 'application/json',
                    'Content-Type': 'application/json'
                }
            })
            const { status } = response
            if (status === 204 || status === 304) {
                return { valid: true, payload: null, status }
            }
            const data = await response.json().catch(() => ({ valid: false, reason: status === 404 ? 'unsupported' : undefined }))
            return { ...data, status }
        }
        catch (error) {
            return { valid: false, error }
        }
        finally {
            clearTimeout(timeout)
        }
    }

    async function requestPayload (...args) {
        const { valid, payload, status, error } = await request(...args)
        if (!valid || !payload) {
            throw error || new Error(`Request to "${args[1]}" failed with status ${status}.`)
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
        Subscription: {
            subscribe: (topics, key) => request('POST', '/subscriptions', { topics, key }),
            unsubscribe: (topics, key) => request('DELETE', '/subscriptions', { topics, key })
        },
        Link: {
            insert: (account) => request('POST', '/links', account),
            read: (key, changedSince) => request('GET', `/links/${key}${changedSince ? `?changedSince=${changedSince}` : ''}`),
            update: (key, account) => request('PUT', `/links/${key}`, account),
            sync: (key, changes) => request('POST', `/links/${key}/sync`, changes),
            delete: (key) => request('DELETE', `/links/${key}`)
        },
        Hosts: {
            read: () => request('GET', '/sources/hosts')
        }
    }
}
