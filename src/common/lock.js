const queues = {}

// Runs fn exclusively. Web Locks also cover the other contexts of the same origin (popup, service worker, tabs).
export function withLock (name, fn) {
    if (typeof navigator !== 'undefined' && navigator.locks) {
        return navigator.locks.request(`manga-scout-${name}`, fn)
    }
    const result = (queues[name] || Promise.resolve()).then(fn)
    queues[name] = result.catch(() => null)
    return result
}
