/* global __SWVERSION__, __PRECACHE_URLS__ */

const version = __SWVERSION__ || 'v1'
const PRECACHE_URLS = __PRECACHE_URLS__

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(version)
            .then((cache) => Promise.all(
                PRECACHE_URLS.map((url) =>
                    fetch(new Request(url, { cache: 'reload' })).then((res) => {
                        if (!res.ok) {
                            throw new Error(`Precache failed for ${url}: ${res.status}`)
                        }
                        return cache.put(url, res)
                    })
                )
            ))
            .then(() => self.skipWaiting())
    )
})

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(keys.filter((key) => key !== version).map((key) => caches.delete(key))))
            .then(() => self.clients.claim())
    )
})

function handleFetch (event) {
    const req = event.request
    if (req.method.toLowerCase() !== 'get' || req.url.indexOf('http') !== 0) {
        return
    }
    const url = new URL(req.url)
    if (
        url.hostname === 'localhost' ||
        url.pathname.startsWith('/api/') ||
        url.pathname === '/sw.js' ||
        url.pathname === '/stats' ||
        url.pathname.startsWith('/stats.')
    ) {
        return
    }

    if (req.mode === 'navigate' && url.origin === self.location.origin) {
        event.respondWith(
            caches.open(version).then((cache) =>
                cache.match('/').then((cached) => {
                    if (cached) return cached
                    return fetch(req).then((res) => {
                        if (res && res.ok) {
                            cache.put('/', res.clone())
                        }
                        return res
                    })
                })
            )
        )
        return
    }

    event.respondWith(
        caches.open(version).then((cache) =>
            cache.match(req).then((cached) => {
                if (cached) return cached
                return fetch(req).then((res) => {
                    if (res && res.ok) {
                        cache.put(req, res.clone())
                    }
                    return res
                })
            })
        )
    )
}

self.addEventListener('fetch', handleFetch)
