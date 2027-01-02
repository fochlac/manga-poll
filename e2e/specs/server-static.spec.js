const zlib = require('zlib')
const { test, expect, createAccount, createChapter, createSource } = require('../support')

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

        // Unknown GET path falls back to index.html with 200 and must-revalidate
        const unknownGet = await api.raw('GET', '/some/unknown/client-route')
        expect(unknownGet.status).toBe(200)
        expect(unknownGet.headers['cache-control']).toBe('must-revalidate')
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
        // PNG magic header
        expect(cover.buffer.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]))

        // Oddity Q13 (docs/server.md): missing cover under /images falls through to index.html with 200.
        const missing = await api.raw('GET', '/images/nonexistent-cover.png')
        expect(missing.status).toBe(200)
        expect(missing.headers['content-type']).toContain('text/html')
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
})
