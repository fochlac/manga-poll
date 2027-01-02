const zlib = require('zlib')
const { test, expect, ACCOUNT, createAccount, createChapter, createSource } = require('../support')

test.describe('static files, covers, errors, and middleware', () => {
    test('serves web app files, SPA fallback on unknown GET paths, and JSON vs HTML 404s', async ({ server, api }) => {
        await server.start()

        const root = await api.raw('GET', '/')
        expect(root.status).toBe(200)
        expect(root.headers['content-type']).toContain('text/html')
        expect(root.text).toContain('<html')

        const statsPage = await api.raw('GET', '/stats.html')
        expect(statsPage.status).toBe(200)
        expect(statsPage.headers['content-type']).toContain('text/html')

        const css = await api.raw('GET', '/index.css')
        expect(css.status).toBe(200)
        expect(css.headers['content-type']).toContain('text/css')

        // Unknown GET path falls back to index.html with 200
        const unknownGet = await api.raw('GET', '/some/unknown/client-route')
        expect(unknownGet.status).toBe(200)
        expect(unknownGet.headers['cache-control']).toBe('public, max-age=0')
        expect(unknownGet.text).toBe(root.text)

        // GET /api/* returns JSON 404
        const api404 = await api.raw('GET', '/api/does-not-exist')
        expect(api404.status).toBe(404)
        expect(api404.body).toEqual({ valid: false, message: 'Unknown Endpoint.' })

        // Non-GET unknown paths return non-JSON HTML 404 (clients check this to detect missing endpoints)
        for (const path of ['/api/does-not-exist', '/does-not-exist']) {
            const res = await api.raw('POST', path, {
                headers: { 'Content-Type': 'application/json' },
                body: '{}'
            })
            expect(res.status).toBe(404)
            expect(typeof res.body).toBe('string')
        }
    })

    test('browsers ask again for each file', async ({ server, api }) => {
        await server.start()
        for (const file of ['/', '/stats.html', '/sw.js', '/stats.js', '/index.css']) {
            const first = await api.raw('GET', file)
            expect(first.headers['cache-control']).toBe('public, max-age=0')
            const second = await api.raw('GET', file, { headers: { 'If-None-Match': first.headers.etag } })
            expect(second.status).toBe(304)
        }
    })

    test('serves downloaded cover images under /images and falls back on missing covers', async ({ server, api, sites }) => {
        await server.start({ accounts: [createAccount()] })
        const series = sites.madara.addSeries({
            slug: 'cover-story',
            description: 'Story with a cover.',
            image: 'https://madara.example/my-cover.png',
            chapters: [1, 2, 3, 4, 5]
        })
        await api.follow(series.source)
        await expect.poll(async () => (await api.account()).sources[0].imageUrl).toMatch(/^\/images\/img_.*\.png$/)
        const { imageUrl } = (await api.account()).sources[0]

        const cover = await api.raw('GET', imageUrl)
        expect(cover.status).toBe(200)
        expect(cover.headers['content-type']).toContain('image/png')
        expect(cover.headers['cache-control']).toBe('public, max-age=2592000')
        expect(cover.headers['x-content-type-options']).toBe('nosniff')
        // PNG magic header
        expect(cover.buffer.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]))

        // missing files aren't answered with the start page
        for (const path of ['/images/nonexistent-cover.png', '/index.00000000.js']) {
            const missing = await api.raw('GET', path)
            expect(missing.status).toBe(404)
        }
    })

    test('supports gzip compression, CORS preflight, and rejects malformed JSON', async ({ server, api }) => {
        const src = createSource('comp111111')
        const chapters = Array.from({ length: 30 }, (_, i) => createChapter(src, i + 1, { age: (30 - i) * 1000 }))
        await server.start({ sources: [src], chapters })

        // Compressible response (> 1KB) with Accept-Encoding: gzip
        const compressed = await api.raw('POST', '/api/urls/fetch', {
            headers: { 'Content-Type': 'application/json', 'Accept-Encoding': 'gzip' },
            body: JSON.stringify({ sources: [src.id], requiredPerSource: 30 })
        })
        expect(compressed.status).toBe(200)
        expect(compressed.headers['content-encoding']).toBe('gzip')
        expect(compressed.headers['access-control-allow-origin']).toBe('*')
        const decoded = JSON.parse(zlib.gunzipSync(compressed.buffer).toString('utf8'))
        expect(decoded.valid).toBe(true)
        expect(decoded.payload).toHaveLength(30)

        // CORS preflight
        const preflight = await api.raw('OPTIONS', '/api/sources', {
            headers: { Origin: 'https://example.org', 'Access-Control-Request-Method': 'POST' }
        })
        expect(preflight.status).toBe(204)
        expect(preflight.headers['access-control-allow-origin']).toBe('*')

        // Broken JSON returns 400 non-JSON HTML
        const brokenJson = await api.raw('POST', '/api/urls/fetch', {
            headers: { 'Content-Type': 'application/json' },
            body: '{"broken'
        })
        expect(brokenJson.status).toBe(400)
        expect(typeof brokenJson.body).toBe('string')
    })

    test('the rate limit slows clients down and only blocks real abuse', async ({ server, api }) => {
        await server.start({ accounts: [createAccount()] })
        const sendRequests = async (count, ip) => {
            const results = await Promise.all(Array.from({ length: count }, () => api.get('/sources/hosts', { proxy_ip: ip })))
            return results.filter(({ status }) => status === 429)
        }
        expect(await sendRequests(299, '192.0.2.1')).toEqual([])
        const blocked = await sendRequests(5, '192.0.2.1')
        expect(blocked).toHaveLength(5)
        expect(blocked[0].body).toEqual({ valid: false, message: 'Too many requests.' })

        // others aren't affected, and it ends after 30 seconds
        expect(await sendRequests(1, '192.0.2.2')).toEqual([])
        await server.advance(30 * 1000)
        expect(await sendRequests(1, '192.0.2.1')).toEqual([])
    })

    test('clients with many requests have to wait, until the next period starts', async ({ server, api }) => {
        // the delay of 5 seconds takes one second
        await server.start({}, { pauseFactor: 0.2 })
        const measure = async () => {
            const start = Date.now()
            expect((await api.get('/sources/hosts')).status).toBe(200)
            return Date.now() - start
        }
        for (let count = 1; count < 50; count++) {
            await api.get('/sources/hosts')
        }
        expect(await measure()).toBeGreaterThan(950)
        await server.advance(30 * 1000)
        expect(await measure()).toBeLessThan(950)
    })

    test('account keys are not written to the log', async ({ server, api }) => {
        await server.start({ accounts: [createAccount()] })
        await api.get(`/links/${ACCOUNT.key}`, { msuid: ACCOUNT.key })
        await api.sync([{ type: 'read', id: 'a' }])
        await api.put(`/links/${ACCOUNT.key}`, { hide: 5 }, { msuid: ACCOUNT.key })
        await api.raw('GET', `/unknown/page?link=${ACCOUNT.key}`)
        expect(server.log).toContain(`/api/links/<account ${ACCOUNT.id}>/sync`)
        expect(server.log).not.toContain(ACCOUNT.key)
    })

    test('push subscriptions of old clients are answered with 404', async ({ server, api }) => {
        await server.start()
        expect((await api.post('/subscriptions', { topics: ['a'], key: 'token' })).status).toBe(404)
    })
})
