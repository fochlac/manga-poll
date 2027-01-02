// Writing, backups and broken files: server/src/utils/__tests__/db.test.js
const { test, expect, ACCOUNT, DAY, HOUR, createAccount, createChapter, createSource } = require('../support')

test('a shutdown stores everything', async ({ server, api, sites }) => {
    await server.start({ accounts: [createAccount()] })
    const source = await api.follow(sites.madara.addSeries({ slug: 'my-story', chapters: [1, 2] }).source)
    const { key } = (await api.post('/links', { sources: [source.id], hiddenChapters: { x: true }, hide: 5 })).payload
    await api.sync([{ type: 'read', id: 'y' }])
    const chapters = await api.chapters(source.id)
    expect(chapters).toHaveLength(2)

    await server.restart()
    expect(await api.account()).toMatchObject({ sources: [{ id: source.id }], hiddenChapters: { y: true } })
    expect(await api.account(key)).toMatchObject({ sources: [{ id: source.id }], hiddenChapters: { x: true }, hide: 5 })
    expect(await api.chapters(source.id)).toEqual(chapters)
})

test('a crash keeps the changes of accounts, chapters are found again', async ({ server, api, sites }) => {
    await server.start({ accounts: [createAccount()] })
    const series = sites.madara.addSeries({ slug: 'my-story', chapters: [1] })
    const source = await api.follow(series.source)
    await expect.poll(() => server.readDb('links')[ACCOUNT.id].sources).toEqual([source.id])
    await server.advance(60 * 1000)
    series.addChapter(2)
    await server.scrape()
    await server.kill()
    expect(Object.keys(server.readDb('urls'))).toHaveLength(1)

    await server.start()
    await server.scraped()
    expect(await api.followed()).toEqual([source.id])
    expect(await api.chapters(source.id)).toHaveLength(2)
})

test('duplicates are merged at the start', async ({ server, api }) => {
    const address = { url: 'https://madara.example/manga/same/', mangaId: 'same' }
    const stream = (id) => createSource(id, { type: 'mangastream', title: 'Same Title', url: `https://stream.example/manga/${id}/` })
    const sources = [createSource('kept', address), createSource('copy', address), stream('one'), stream('two')]
    const account = createAccount({ sources: ['oldest', 'two'], lastSeen: 1 })
    await server.start({
        sources,
        chapters: [createChapter(sources[0], 1), createChapter(sources[1], 2)],
        accounts: [account],
        duplicates: { oldest: 'copy' }
    })
    const { lastModified } = await api.account()
    expect(lastModified).toBeGreaterThan(account.lastModified)
    await server.restart()
    expect(await api.followed()).toEqual(['kept', 'one'])
    expect((await api.get('/sources')).payload).toEqual([sources[0], sources[2]])
    expect(await api.chapters('copy')).toMatchObject([{ sourceId: 'kept' }])
})

test('the irregular data of older versions can be used', async ({ server, api, sites }) => {
    const series = sites.madara.addSeries({ slug: 'my-story', chapters: [1] })
    const healthy = { id: 'healthy', ...series.source }
    const old = createSource('old')
    const date = Date.now() - DAY
    await server.start({
        sources: [
            healthy,
            old,
            { id: 'reaper', title: 'Some Story', type: 'reaper', mangaId: 'some-story', url: '/series/some-story' },
            { id: 'stream', title: 'Some Id', type: 'mangastream', mangaId: 'some-id', url: '/6241/some-id/' }
        ],
        chapters: [
            createChapter(old, 2, { age: HOUR }),
            createChapter(old, 1, { created: null }),
            createChapter(createSource('deleted'), 1)
        ],
        accounts: [
            createAccount({ sources: ['healthy', 'reaper', 'stream', 'deleted', 'replaced'] }),
            { ...createAccount({ id: '1111111111' }), sources: undefined, hiddenChapters: undefined },
            createAccount({ id: '2222222222', sources: ['old'], hiddenChapters: undefined, lastSeen: undefined })
        ],
        duplicates: { replaced: old }
    })
    await server.scraped()
    series.addChapter(2)
    await server.scrape()
    expect(await api.chapters('healthy')).toHaveLength(2)

    const sourceIds = ['healthy', 'reaper', 'stream', 'old']
    expect(await api.followed()).toEqual(sourceIds)
    const feed = await api.post('/urls/fetch', { sources: [...sourceIds, 'deleted'], date, limit: 25, requiredPerSource: 2 })
    expect(feed.payload.map(({ sourceId, chapter }) => `${sourceId} ${chapter}`).sort())
        .toEqual(['deleted 1', 'healthy 1', 'healthy 2', 'old 1', 'old 2'])
    expect(await api.account('541111131111121')).toMatchObject({ sources: [], hiddenChapters: {} })
    expect(await api.account('542222232222221')).toMatchObject({ sources: [{ id: 'old' }], hiddenChapters: {} })
    expect((await api.get('/stats/sources')).status).toBe(200)
    expect((await api.get('/sources/hosts')).status).toBe(200)
})
