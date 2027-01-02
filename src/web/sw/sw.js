/* global __SWVERSION__ */
import 'regenerator-runtime/runtime.js'

const version = __SWVERSION__ || 0

self.addEventListener('install', () => self.skipWaiting())

function handleFetch (event) {
    if (
        event.request.url.includes('localhost') ||
        event.request.url.includes('/api/') ||
      // Ensure that chrome-extension:// requests don't trigger the default route.
      event.request.url.indexOf('http') !== 0 ||
      event.request.method.toLowerCase() !== 'get'
    ) {
        return
    }
    const req = event.request

    event.respondWith(
        caches
            .open(version)
            .then((cache) => cache.match(req))
            .then((res) => {
                if (res) {
                    return res
                }
                return Promise.all([fetch(req.clone()), caches.open(version)])
                    .then(([res, cache]) => {
                        cache.put(req.clone(), res.clone())
                        return res
                    })
            })
            .catch((err) => console.warn(err))
    )
}

self.addEventListener('fetch', handleFetch)
