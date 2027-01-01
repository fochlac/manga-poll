const { test, expect, ACCOUNT, WRONG_KEY, UNKNOWN_KEY, DAY, HOUR, createAccount, createChapter, createSource } = require('../support')

const KEY = ACCOUNT.key
const [a, b, c] = ['a', 'b', 'c'].map((id) => createSource(id))
const hide = Date.now() - 3 * DAY

const startServer = (server, account, options) => server.start({
    sources: [a, b, c],
    chapters: [a, b, c].flatMap((source) => [createChapter(source, 1, { age: 2 * DAY }), createChapter(source, 2, { age: HOUR })]),
    accounts: [createAccount({ sources: [a, b], hide, ...account })]
}, options)

test.describe('sync with operations', () => {
    test('creates an account which can be used with its key', async ({ server, api }) => {
        await startServer(server)
        const { status, payload } = await api.post('/links', { sources: ['a', 'c'], hiddenChapters: { x: true }, hide: 5 })

        expect(status).toBe(200)
        expect(payload.key).toMatch(/^\d{15}$/)
        expect(payload).toEqual({
            key: payload.key,
            sources: [expect.objectContaining({ id: 'a', title: 'Story A', url: a.url }), expect.objectContaining({ id: 'c' })],
            hiddenChapters: { x: true },
            hide: 5,
            lastModified: expect.any(Number)
        })
        expect(await api.account(payload.key)).toEqual(payload)
        expect(await api.followed()).toEqual(['a', 'b'])
    })

    test('applies and stores all types of operations', async ({ server, api }) => {
        await startServer(server)
        const { status, body } = await api.sync([
            { type: 'follow', id: 'c' },
            { type: 'unfollow', id: 'a' },
            { type: 'read', id: 'madara.example--b--1' }
        ])
        expect(status).toBe(200)
        expect(body).toMatchObject({ valid: true, lastModified: expect.any(Number) })

        const account = await api.account()
        expect(account.sources.map(({ id }) => id)).toEqual(['b', 'c'])
        expect(account.hiddenChapters).toEqual({ 'madara.example--b--1': true })
        expect(account.hide).toBe(hide)

        // operations can be repeated safely
        await api.sync([{ type: 'follow', id: 'c' }, { type: 'unfollow', id: 'a' }])
        expect(await api.followed()).toEqual(['b', 'c'])

        await server.restart()
        expect(await api.followed()).toEqual(['b', 'c'])
        expect((await api.account()).hiddenChapters).toEqual({ 'madara.example--b--1': true })
    })

    test('readAll only moves forward and keeps newer chapters read', async ({ server, api }) => {
        const until = Date.now() - DAY
        await startServer(server, { hiddenChapters: { 'madara.example--a--1': true, 'madara.example--a--2': true, unknown: true } })
        await api.sync([{ type: 'readAll', until }])
        // chapter 2 is newer than the timestamp, it was read by another client
        expect(await api.account()).toMatchObject({ hide: until, hiddenChapters: { 'madara.example--a--2': true } })
        expect(Object.keys((await api.account()).hiddenChapters)).toHaveLength(1)

        await api.sync([{ type: 'readAll', until: until - HOUR }])
        expect((await api.account()).hide).toBe(until)
    })

    test('only answers with the account if something else has changed', async ({ server, api }) => {
        await startServer(server)
        const first = await api.sync([])
        expect(first.payload).toMatchObject({ key: KEY, sources: [{ id: 'a' }, { id: 'b' }] })
        expect(first.body.lastModified).toBe(first.payload.lastModified)

        // nothing but the own change
        const own = await api.sync([{ type: 'unfollow', id: 'a' }], { lastModified: first.body.lastModified })
        expect(own.payload).toBeNull()
        expect(own.body.lastModified).toBeGreaterThan(first.body.lastModified)

        // a second client still has the old state
        const other = await api.sync([{ type: 'follow', id: 'c' }], { lastModified: first.body.lastModified })
        expect(other.payload.sources.map(({ id }) => id)).toEqual(['b', 'c'])

        const unchanged = await api.sync([], { lastModified: other.body.lastModified })
        expect(unchanged.body).toEqual({ valid: true, lastModified: other.body.lastModified, payload: null })
    })

    test('rejects invalid operations without changing the account', async ({ server, api }) => {
        await startServer(server)
        const invalid = [undefined, {}, [{ type: 'unfollow' }], [{ type: 'remove', id: 'a' }], [{ type: 'readAll', until: 'x' }], [{ type: 'unfollow', id: 'a' }, null]]
        for (const operations of invalid) {
            const { status, body } = await api.sync(operations)
            expect({ status, body }).toEqual({ status: 400, body: { valid: false, reason: 'invalid' } })
        }
        expect(await api.followed()).toEqual(['a', 'b'])
    })

    test('resolves the ids of merged sources', async ({ server, api }) => {
        await server.start({ sources: [b, c], accounts: [createAccount({ sources: ['a', 'b'] })], duplicates: { a: 'c' } })
        expect(await api.followed()).toEqual(['c', 'b'])
        await api.sync([{ type: 'unfollow', id: 'a' }])
        expect(await api.followed()).toEqual(['b'])
    })
})

test.describe('keys', () => {
    test('unknown and malformed keys', async ({ server, api }) => {
        await startServer(server)
        expect(await api.sync([], { key: UNKNOWN_KEY })).toMatchObject({ status: 404, body: { valid: false, reason: 'unknown' } })
        expect(await api.get(`/links/${UNKNOWN_KEY}`)).toMatchObject({ status: 400, body: { valid: false } })
        for (const key of ['123', `${KEY}1`, 'abcdefghijklmno']) {
            expect(await api.sync([], { key })).toMatchObject({ status: 400, body: { valid: false } })
            expect(await api.get(`/links/${key}`)).toMatchObject({ status: 400, body: { valid: false } })
        }
    })

    test('a wrong password changes nothing and is answered slowly', async ({ server, api }) => {
        // the 5 seconds take 0.5 seconds
        await startServer(server, {}, { pauseFactor: 0.1 })
        const requests = [
            () => api.sync([{ type: 'unfollow', id: 'a' }], { key: WRONG_KEY }),
            () => api.put(`/links/${WRONG_KEY}`, { sources: ['c'] })
        ]
        for (const request of requests) {
            const start = Date.now()
            expect(await request()).toMatchObject({ status: 400, body: { valid: false } })
            expect(Date.now() - start).toBeGreaterThan(450)
        }
        expect(await api.followed()).toEqual(['a', 'b'])
    })

    test('three failures lock the account for 10 seconds', async ({ server, api }) => {
        await startServer(server)
        for (let count = 0; count < 3; count++) {
            expect((await api.delete(`/links/${WRONG_KEY}`)).status).toBe(400)
        }
        expect((await api.get(`/links/${KEY}`)).status).toBe(400)
        expect((await api.sync([])).status).toBe(400)

        await server.advance(11 * 1000)
        expect(await api.followed()).toEqual(['a', 'b'])
    })

    test('a deleted account stays deleted', async ({ server, api }) => {
        await startServer(server)
        expect((await api.delete(`/links/${KEY}`)).status).toBe(204)

        const check = async () => {
            const deleted = { status: 404, body: { valid: false, reason: 'deleted' } }
            expect(await api.sync([{ type: 'follow', id: 'a' }])).toMatchObject(deleted)
            expect(await api.get(`/links/${KEY}`)).toMatchObject(deleted)
            expect(await api.put(`/links/${KEY}`, { sources: ['a'] })).toMatchObject(deleted)
            expect(await api.delete(`/links/${KEY}`)).toMatchObject(deleted)
        }
        await check()
        await server.restart()
        await check()
    })
})

// used by released versions of the extension
test.describe('complete lists', () => {
    test('GET answers 304 if nothing has changed', async ({ server, api }) => {
        await startServer(server)
        const { lastModified } = await api.account()
        expect((await api.get(`/links/${KEY}?changedSince=${lastModified}`)).status).toBe(304)
        expect((await api.get(`/links/${KEY}?changedSince=${lastModified - 1}`)).payload.sources).toHaveLength(2)

        await api.sync([{ type: 'follow', id: 'c' }])
        expect((await api.get(`/links/${KEY}?changedSince=${lastModified}`)).payload.sources).toHaveLength(3)
    })

    test('PUT replaces the sent values only', async ({ server, api }) => {
        await startServer(server, { hiddenChapters: { x: true } })
        const { status, payload } = await api.put(`/links/${KEY}`, { sources: ['c'] })
        expect(status).toBe(200)
        expect(payload).toMatchObject({ key: KEY, sources: [{ id: 'c' }], hiddenChapters: { x: true }, hide })

        await api.put(`/links/${KEY}`, { hiddenChapters: { y: true }, hide: hide + 1 })
        expect(await api.account()).toMatchObject({ sources: [{ id: 'c' }], hiddenChapters: { y: true }, hide: hide + 1 })
        expect((await api.account()).hiddenChapters).toEqual({ y: true })
    })

    test('PUT ignores an empty list of series if the account has some', async ({ server, api }) => {
        await startServer(server)
        const { status, payload } = await api.put(`/links/${KEY}`, { sources: [], hiddenChapters: { x: true }, hide: hide + 1 })
        expect(status).toBe(200)
        expect(payload).toMatchObject({ sources: [{ id: 'a' }, { id: 'b' }], hiddenChapters: { x: true }, hide: hide + 1 })
        expect(await api.followed()).toEqual(['a', 'b'])

        // the last series can still be removed with an operation
        await api.sync([{ type: 'unfollow', id: 'a' }, { type: 'unfollow', id: 'b' }])
        expect(await api.followed()).toEqual([])
    })

    test('PUT restores an account that is unknown to the server', async ({ server, api }) => {
        await server.start({ sources: [a, b, c] })
        const { status, payload } = await api.put(`/links/${KEY}`, { sources: ['a', 'c'], hiddenChapters: { x: true }, hide })
        expect(status).toBe(200)
        expect(payload).toMatchObject({ key: KEY, sources: [{ id: 'a' }, { id: 'c' }], hiddenChapters: { x: true }, hide })
        expect(await api.followed()).toEqual(['a', 'c'])
        expect((await api.get(`/links/${WRONG_KEY}`)).status).toBe(400)
    })

    test('changes of both protocols can be mixed', async ({ server, api }) => {
        await startServer(server)
        const { body } = await api.sync([])
        await api.put(`/links/${KEY}`, { sources: ['a', 'b', 'c'] })
        const { payload } = await api.sync([{ type: 'unfollow', id: 'a' }], { lastModified: body.lastModified })
        expect(payload.sources.map(({ id }) => id)).toEqual(['b', 'c'])
    })
})
