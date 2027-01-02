const http = require('http')
const { test, expect, ACCOUNT, DAY, HOUR, createAccount, createChapter, createSource } = require('../support')

test.describe('following sources', () => {
    test('stores source and chapters on first follow and reuses existing source on second follow', async ({ server, api, sites }) => {
        await server.start()
        const series = sites.madara.addSeries({
            slug: 'dragon-blade',
            description: 'A dragon story.',
            image: 'https://madara.example/dragon.png',
            chapters: [1, 2, 3, 4, 5]
        })

        const first = await api.post('/sources', series.source)
        expect(first.status).toBe(200)
        expect(first.body).toEqual({
            valid: true,
            payload: {
                id: expect.stringMatching(/^[A-Za-z0-9_-]{10}$/),
                title: 'Dragon Blade',
                url: series.url,
                mangaId: series.mangaId,
                type: 'madara',
                created: expect.any(Number),
                description: expect.any(String),
                imageUrl: expect.any(String)
            }
        })

        const requestsAfterFirst = sites.madara.requests.length
        const second = await api.post('/sources', series.source)
        expect(second.status).toBe(200)
        expect(second.payload.id).toBe(first.payload.id)
        expect(sites.madara.requests.length).toBe(requestsAfterFirst)

        // GET /api/sources returns all stored sources
        const all = await api.get('/sources')
        expect(all.status).toBe(200)
        expect(all.payload).toEqual([expect.objectContaining({ id: first.payload.id, title: 'Dragon Blade' })])

        // POST /api/sources/:id/upload behaves like POST /api/sources and ignores :id
        const upload = await api.post('/sources/ignored-id/upload', series.source)
        expect(upload.status).toBe(200)
        expect(upload.payload.id).toBe(first.payload.id)

        // Verify persisted files after flush
        const storedSources = await server.readDbFlushed('sources')
        const storedUrls = server.readDb('urls')
        expect(storedSources[first.payload.id]).toMatchObject({
            id: first.payload.id,
            title: 'Dragon Blade',
            url: series.url,
            mangaId: series.mangaId,
            type: 'madara'
        })
        const chapterIds = Object.keys(storedUrls).filter((id) => storedUrls[id].sourceId === first.payload.id)
        expect(chapterIds).toHaveLength(5)
    })

    test('normalizes incoming asura sources and deduplicates against existing ones', async ({ server, api, sites }) => {
        await server.start()
        const series = sites.asura.addSeries({ slug: 'iron-knight', chapters: [1, 2] })

        const first = await api.post('/sources', {
            title: series.title,
            type: 'asura',
            url: 'https://asuracomic.net/series/iron-knight-a1b2c3d4',
            mangaId: 'iron-knight-a1b2c3d4'
        })
        expect(first.status).toBe(200)
        expect(first.payload).toMatchObject({
            url: 'https://asurascans.com/comics/iron-knight-',
            mangaId: 'iron-knight-'
        })

        const second = await api.post('/sources', {
            title: series.title,
            type: 'asura',
            url: 'https://www.asurascans.com/comics/iron-knight-deadbeef',
            mangaId: 'iron-knight-deadbeef'
        })
        expect(second.status).toBe(200)
        expect(second.payload.id).toBe(first.payload.id)
    })

    test('creates source even when site fails and rejects invalid payloads', async ({ server, api, sites }) => {
        await server.start()
        const broken = sites.madara.addSeries({ slug: 'broken-story', chapters: [1] })
        sites.madara.mode = 'down'

        // Parsers turn fetch errors into warnings, so the source is still created with 0 chapters.
        const created = await api.post('/sources', broken.source)
        expect(created.status).toBe(200)
        expect(created.payload).toMatchObject({ title: 'Broken Story', url: broken.url })
        expect(await api.chapters(created.payload.id)).toEqual([])

        // Missing required fields or unsupported parser type return 500
        for (const bad of [
            { url: broken.url, mangaId: '1', type: 'madara' },
            { title: 'No URL', mangaId: '1', type: 'madara' },
            { title: 'No ID', url: broken.url, type: 'madara' },
            { title: 'No Type', url: broken.url, mangaId: '1' },
            { title: 'Unknown', url: broken.url, mangaId: '1', type: 'leviathan' }
        ]) {
            const res = await api.post('/sources', bad)
            expect(res).toEqual({ status: 500, body: { valid: false }, payload: undefined })
        }
    })
})

test.describe('chapters and failures', () => {
    test('a known lock is kept if the site does not contain it', async ({ server, api, sites }) => {
        const series = sites.madara.addSeries({ slug: 'lock-story', chapters: [1, 2, 3, 4, 5] })
        const source = { id: 'locked1111', created: 1, ...series.source }
        const lockedUntil = Date.now() + DAY
        const chapter = createChapter(source, 5, { url: 'https://madara.example/old-address/', lockedUntil })
        await server.start({ sources: [source], chapters: [chapter], accounts: [createAccount({ sources: [source] })] })
        await server.scraped()
        const stored = (await api.chapters(source.id)).find(({ id }) => id === chapter.id)
        expect(stored).toEqual({ ...chapter, url: series.chapterUrl(5) })
    })

    test('a new source is removed again if its chapters can not be fetched', async ({ server, api, sites }) => {
        await server.start()
        await server.scraped()
        sites.madara.mode = 'hang'
        const { source } = sites.madara.addSeries({ slug: 'hanging-story', chapters: [1] })
        const response = api.post('/sources', source)
        await expect.poll(() => sites.madara.requests.length).toBeGreaterThan(0)
        expect((await api.get('/sources')).payload).toHaveLength(1)
        await server.advance(HOUR)
        expect(await response).toEqual({ status: 500, body: { valid: false }, payload: undefined })
        expect((await api.get('/sources')).payload).toEqual([])
        expect(await server.readDbFlushed('sources')).toEqual({})
    })
})

test.describe('addresses and covers from unknown sources', () => {
    let internal
    test.beforeEach(async () => {
        internal = { requests: [] }
        internal.server = http.createServer((req, res) => {
            internal.requests.push(req.url)
            res.end('internal')
        })
        await new Promise((resolve) => internal.server.listen(0, '127.0.0.1', resolve))
        internal.port = internal.server.address().port
    })
    test.afterEach(() => new Promise((resolve) => internal.server.close(resolve)))

    test('series on internal or invalid addresses are rejected', async ({ server, api }) => {
        await server.start()
        for (const url of [
            `http://127.0.0.1:${internal.port}/manga/a/`,
            `http://localhost:${internal.port}/manga/a/`,
            `http://[::ffff:127.0.0.1]:${internal.port}/manga/a/`,
            `http://2130706433:${internal.port}/manga/a/`,
            'http://169.254.169.254/latest/meta-data/',
            'http://192.168.0.1/manga/a/',
            'file:///etc/passwd',
            'javascript:alert(1)',
            `https://madara.example/${'a'.repeat(3000)}/`,
            { href: 'https://madara.example/' }
        ]) {
            expect(await api.post('/sources', { title: 'Internal', url, mangaId: '1', type: 'madara' }))
                .toEqual({ status: 500, body: { valid: false }, payload: undefined })
        }
        expect((await api.post('/sources', { title: 'x'.repeat(1001), url: 'https://madara.example/manga/a/', mangaId: '1', type: 'madara' })).status).toBe(500)
        expect((await api.get('/sources')).payload).toEqual([])
        expect(internal.requests).toEqual([])
    })

    test('covers are never loaded from internal addresses, also not after a redirect', async ({ server, api, sites }) => {
        await server.start({ accounts: [createAccount()] })
        sites.madara.onRequest = (req, res) => {
            if (req.url !== '/redirect.png') return false
            res.writeHead(302, { location: `http://127.0.0.1:${internal.port}/redirected.png` }).end()
            return true
        }
        for (const [slug, image] of [['direct-story', `http://127.0.0.1:${internal.port}/cover.png`], ['redirect-story', 'https://madara.example/redirect.png']]) {
            const series = sites.madara.addSeries({ slug, image, description: 'About.', chapters: [1, 2, 3, 4, 5] })
            const { id } = await api.follow(series.source)
            await expect.poll(() => server.log).toMatch(new RegExp(`Error storing or fetching image for ${series.title}`))
            expect((await api.account()).sources.find((source) => source.id === id)).toMatchObject({ description: 'About.', imageUrl: '' })
        }
        expect(sites.madara.requests).toContain('/redirect.png')
        expect(internal.requests).toEqual([])
    })

    test('only images are stored as cover, independent of their name', async ({ server, api, sites }) => {
        await server.start({ accounts: [createAccount()] })
        const script = '<script>alert(1)</script>'
        const answers = {
            '/page.html': ['image/png', script],
            '/vector.svg': ['image/svg+xml', `<svg xmlns="http://www.w3.org/2000/svg">${script}</svg>`],
            '/large.png': ['image/png', Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.alloc(11 * 1024 * 1024)])],
            '/photo.html': ['text/html', Buffer.from('\xff\xd8\xff\xe0 jpeg', 'latin1')]
        }
        sites.madara.onRequest = (req, res) => {
            const answer = answers[req.url]
            answer && res.writeHead(200, { 'content-type': answer[0] }).end(answer[1])
            return Boolean(answer)
        }
        for (const path of Object.keys(answers)) {
            const slug = path.slice(1).replace('.', '-')
            const series = sites.madara.addSeries({ slug, image: `https://madara.example${path}`, description: 'About.', chapters: [1, 2, 3, 4, 5] })
            const { id } = await api.follow(series.source)
            const getSource = async () => (await api.account()).sources.find((source) => source.id === id)
            await expect.poll(async () => (await getSource()).description).toBe('About.')
            const { imageUrl } = await getSource()
            expect(imageUrl).toBe(path === '/photo.html' ? `/images/img_${id}.jpeg` : '')
            if (imageUrl) {
                expect((await api.raw('GET', imageUrl)).headers['content-type']).toBe('image/jpeg')
            }
        }
    })
})

test.describe('released extension endpoints', () => {
    test('POST /api/sources/bulkMatch matches by id, duplicate, and url+mangaId', async ({ server, api }) => {
        const s1 = createSource('source1111')
        const s2 = createSource('source2222')
        const s3 = createSource('source3333', {
            type: 'asura',
            url: 'https://asurascans.com/comics/star-mage-',
            mangaId: 'star-mage-'
        })
        await server.start({
            sources: [s1, s2, s3],
            duplicates: { oldId11111: s2.id }
        })

        // Exact id match -> hasChanges is false
        const unchanged = await api.post('/sources/bulkMatch', { sources: [s1] })
        expect(unchanged.status).toBe(200)
        expect(unchanged.body).toEqual({
            valid: true,
            payload: { sources: [s1], hasChanges: false }
        })

        // Duplicate id, url+mangaId fallback (incl. Asura normalization), and unknown source omitted
        const mixed = await api.post('/sources/bulkMatch', {
            sources: [
                s1,
                { id: 'oldId11111', url: 'https://madara.example/manga/old/', mangaId: 'old', type: 'madara' },
                { id: 'wrong-id', url: 'https://asuracomic.net/series/star-mage-1234abcd', mangaId: 'star-mage-1234abcd', type: 'asura' },
                { id: 'missing-id', url: 'https://madara.example/manga/nope/', mangaId: 'nope', type: 'madara' }
            ]
        })
        expect(mixed.status).toBe(200)
        expect(mixed.body).toEqual({
            valid: true,
            payload: { sources: [s1, s2, s3], hasChanges: true }
        })

        // Non-array sources -> 400
        expect(await api.post('/sources/bulkMatch', { sources: 'not-a-list' })).toEqual({
            status: 400,
            body: { valid: false },
            payload: undefined
        })
    })

    test('preserves exact response shapes for legacy link and host endpoints', async ({ server, api }) => {
        const s1 = createSource('legacy1111')
        const ch1 = createChapter(s1, 1, { age: HOUR })
        const hide = Date.now() - 2 * DAY
        await server.start({
            sources: [s1],
            chapters: [ch1],
            accounts: [createAccount({ sources: [s1], hiddenChapters: { [ch1.id]: true }, hide })]
        })

        const getRes = await api.get(`/links/${ACCOUNT.key}`)
        expect(getRes.status).toBe(200)
        expect(getRes.body).toEqual({
            valid: true,
            payload: {
                key: ACCOUNT.key,
                sources: [s1],
                hiddenChapters: { [ch1.id]: true },
                hide,
                lastModified: expect.any(Number)
            }
        })

        // PUT with hide: 0 keeps existing hide value
        const putRes = await api.put(`/links/${ACCOUNT.key}`, { hide: 0 })
        expect(putRes.status).toBe(200)
        expect(putRes.payload.hide).toBe(hide)

        // GET /api/sources/hosts returns { stable, unstable }
        await expect.poll(async () => {
            const hosts = await api.get('/sources/hosts')
            return hosts.payload?.unstable?.length
        }).toBe(1)
        const hostsRes = await api.get('/sources/hosts')
        expect(hostsRes.body).toEqual({
            valid: true,
            payload: {
                stable: [],
                unstable: [{
                    name: 'madara.example',
                    url: 'https://madara.example',
                    failureRate: { week: expect.any(Number), day: expect.any(Number), hour: expect.any(Number) }
                }]
            }
        })

        // DELETE returns 204 with empty body
        const delRes = await api.raw('DELETE', `/api/links/${ACCOUNT.key}`)
        expect(delRes.status).toBe(204)
        expect(delRes.text).toBe('')
    })
})
