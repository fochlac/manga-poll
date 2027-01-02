const queues = {}
const PAGE_LOCK = 'manga-scout-page'

const getLocks = () => (typeof navigator !== 'undefined' && navigator.locks) || null

// Runs fn exclusively. Web Locks also cover the other contexts of the same origin (popup, service worker, tabs).
export function withLock (name, fn) {
    const locks = getLocks()
    if (locks) {
        return locks.request(`manga-scout-${name}`, fn)
    }
    const result = (queues[name] || Promise.resolve()).then(fn)
    queues[name] = result.catch(() => null)
    return result
}

// Popup and web app hold a shared lock as long as they are open, the browser releases it even if they crash.
export function registerPage () {
    getLocks()?.request(PAGE_LOCK, { mode: 'shared' }, () => new Promise(() => {}))
}

// Without Web Locks other pages can't be noticed.
export async function hasOpenPage () {
    const { held = [] } = await getLocks()?.query() || {}
    return held.some(({ name }) => name === PAGE_LOCK)
}
