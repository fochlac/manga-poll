// The formats which are used by released versions of the extension. Following, reading and wrong keys: server/src/__tests__/sync.test.js
const { test, expect, ACCOUNT, UNKNOWN_KEY, DAY, HOUR, createAccount, createChapter, createSource } = require('../support')

const KEY = ACCOUNT.key
const [a, b, c] = ['a', 'b', 'c'].map((id) => createSource(id))
const hide = Date.now() - 3 * DAY

const startServer = (server, account) => server.start({
    sources: [a, b, c],
    chapters: [createChapter(a, 1, { age: 2 * DAY }), createChapter(a, 2, { age: HOUR })],
    accounts: [createAccount({ sources: [a, b], hide, ...account })]
})

test('sync applies operations and only answers with the account if something else has changed', async ({ server, api }) => {
    await startServer(server, { hiddenChapters: { x: true } })
    const first = await api.sync([])
    expect(first).toMatchObject({ status: 200, body: { valid: true } })
    expect(first.payload).toEqual({ key: KEY, sources: [a, b], hiddenChapters: { x: true }, hide, lastModified: first.body.lastModified })

    const { lastModified } = first.body
    const own = await api.sync([{ type: 'unfollow', id: 'a' }, { type: 'read', id: 'y' }], { lastModified })
    expect(own.body).toEqual({ valid: true, lastModified: expect.any(Number), payload: null })
    expect(own.body.lastModified).toBeGreaterThan(lastModified)

    // a second client still has the old state
    const other = await api.sync([{ type: 'follow', id: 'c' }], { lastModified })
    expect(other.payload).toMatchObject({ sources: [b, c], hiddenChapters: { x: true, y: true } })
})

test('marking everything as read only moves forward and keeps newer chapters read', async ({ server, api }) => {
    const until = Date.now() - DAY
    await startServer(server, { hiddenChapters: { 'madara.example--a--1': true, 'madara.example--a--2': true } })
    await api.sync([{ type: 'readAll', until }])
    await api.sync([{ type: 'readAll', until: until - HOUR }])
    const { hide, hiddenChapters } = await api.account()
    expect(hide).toBe(until)
    // it was read by another client
    expect(hiddenChapters).toEqual({ 'madara.example--a--2': true })
})

test('complete lists of version 2.1', async ({ server, api }) => {
    await startServer(server, { hiddenChapters: { x: true } })
    const { lastModified } = await api.account()
    expect((await api.get(`/links/${KEY}?changedSince=${lastModified}`)).status).toBe(304)
    expect((await api.get(`/links/${KEY}?changedSince=${lastModified - 1}`)).payload.sources).toEqual([a, b])

    // only the sent values are replaced, and an empty list is ignored
    expect(await api.put(`/links/${KEY}`, { sources: [], hiddenChapters: { y: true } }))
        .toMatchObject({ status: 200, body: { valid: true }, payload: { key: KEY, sources: [a, b], hide } })
    await api.put(`/links/${KEY}`, { sources: ['c'], hide: hide + 1 })
    const account = await api.account()
    expect(account).toEqual({ key: KEY, sources: [c], hiddenChapters: { y: true }, hide: hide + 1, lastModified: expect.any(Number) })
    expect(account.lastModified).toBeGreaterThan(lastModified)

    // broken lists would stop the scraper
    expect((await api.put(`/links/${KEY}`, { sources: 'a' })).status).toBe(400)
    expect(await api.followed()).toEqual(['c'])

    // restores an account which got lost on the server
    await api.put(`/links/${UNKNOWN_KEY}`, { sources: ['a'], hiddenChapters: { x: true }, hide })
    expect(await api.account(UNKNOWN_KEY)).toMatchObject({ key: UNKNOWN_KEY, sources: [a], hiddenChapters: { x: true }, hide })
})

test('a deleted account stays deleted, also after a restart', async ({ server, api }) => {
    await startServer(server)
    expect((await api.delete(`/links/${KEY}`)).status).toBe(204)
    await server.restart()
    const deleted = { status: 404, body: { valid: false, reason: 'deleted' } }
    expect(await api.sync([{ type: 'follow', id: 'a' }])).toMatchObject(deleted)
    expect(await api.put(`/links/${KEY}`, { sources: ['a'] })).toMatchObject(deleted)
})

test('bulkMatch finds series by id, old id and address', async ({ server, api }) => {
    const asura = createSource('asura', { type: 'asura', url: 'https://asurascans.com/comics/star-mage-', mangaId: 'star-mage-' })
    await server.start({ sources: [a, b, asura], duplicates: { old: 'b' } })
    expect((await api.post('/sources/bulkMatch', { sources: [a] })).body).toEqual({ valid: true, payload: { sources: [a], hasChanges: false } })

    const { payload } = await api.post('/sources/bulkMatch', {
        sources: [
            a,
            { ...b, id: 'old' },
            { ...asura, id: 'x', url: 'https://asuracomic.net/series/star-mage-1234abcd', mangaId: 'star-mage-1234abcd' },
            createSource('unknown')
        ]
    })
    expect(payload).toEqual({ sources: [a, b, asura], hasChanges: true })
})
