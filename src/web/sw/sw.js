/* global __SWVERSION__ */
// Answers everything except the API from the cache of this release, so the app starts at once and without connection.

// created when the app is built, so each release has its own cache
const version = __SWVERSION__
const APP = ['/', '/index.css', '/index.js']
const IGNORED = /^\/(api\/|sw\.js|stats)/

self.addEventListener('install', (event) => {
    // not from the HTTP cache of the browser, it might still have the last release
    const requests = APP.map((url) => new Request(url, { cache: 'reload' }))
    event.waitUntil(caches.open(version).then((cache) => cache.addAll(requests)))
    self.skipWaiting()
})

async function removeOldCaches () {
    const names = await caches.keys()
    await Promise.all(names.filter((name) => name !== version).map((name) => caches.delete(name)))
    await self.clients.claim()
}
self.addEventListener('activate', (event) => event.waitUntil(removeOldCaches()))

async function respond (request) {
    const cache = await caches.open(version)
    // all addresses of the app have the same page
    const cached = await cache.match(request.mode === 'navigate' ? '/' : request)
    if (cached) return cached

    const response = await fetch(request)
    if (response.ok) {
        cache.put(request, response.clone())
    }
    return response
}

self.addEventListener('fetch', (event) => {
    const { origin, hostname, pathname } = new URL(event.request.url)
    if (event.request.method === 'GET' && origin === location.origin && hostname !== 'localhost' && !IGNORED.test(pathname)) {
        event.respondWith(respond(event.request))
    }
})
