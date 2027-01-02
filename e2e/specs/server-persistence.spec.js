const { test, expect, ACCOUNT, DAY, HOUR, createAccount, createChapter, createSource } = require('../support')

test.describe('restart and backup recovery', () => {
    test('persists sources, chapters, accounts, and blacklist across restart', async ({ server, api, sites }) => {
        await server.start({ accounts: [createAccount()] })
        const series = sites.madara.addSeries({ slug: 'persist-story', chapters: [1, 2, 3, 4, 5] })
        const source = await api.follow(series.source)
        await api.post('/stats/warnings/blacklist', { message: 'Hidden warning' }, api.adminHeaders())

        await server.restart()

        expect(await api.followed()).toEqual([source.id])
        expect((await api.chapters(source.id)).map(({ chapter }) => chapter)).toEqual(['5', '4', '3', '2', '1'])
        expect((await api.get('/stats/warnings/blacklist')).payload).toEqual({ 'Hidden warning': true })
    })

    test('falls back to .backup when main database files are corrupted, and reinitializes if backup is also broken', async ({ server, api }) => {
        const src = createSource('backup1111')
        const ch = createChapter(src, 1, { age: HOUR })
        const acc = createAccount({ sources: [src] })

        server.writeDb({})
        server.writeRawDb('sources.json', '{"broken')
        server.writeRawDb('sources.json.backup', JSON.stringify({ [src.id]: src }))
        server.writeRawDb('urls.json', 'not-json')
        server.writeRawDb('urls.json.backup', JSON.stringify({ [ch.id]: ch }))
        server.writeRawDb('links.json', '{bad')
        server.writeRawDb('links.json.backup', JSON.stringify({ [acc.id]: acc }))
        // Both main and backup corrupted for warnings-blacklist -> reinitialized empty & broken backup archived
        server.writeRawDb('warnings-blacklist.json', '{bad')
        server.writeRawDb('warnings-blacklist.json.backup', '{also-bad')

        await server.start()

        expect(await api.followed()).toEqual([src.id])
        expect((await api.chapters(src.id)).map(({ id }) => id)).toEqual([ch.id])
        expect((await api.get('/stats/warnings/blacklist')).payload).toEqual({})
        expect(server.listDbFiles().some((name) => /^warnings-blacklist\.json\.backup_\d+$/.test(name))).toBe(true)
    })

    test('bug S14: broken duplicates.json should fall back to duplicates.json.backup', async ({ server, api }) => {
        // S14 (docs/server.md): duplicates.ts reads duplicates.json directly without falling back to .backup.
        test.fail()
        const kept = createSource('kept111111')
        server.writeDb({
            sources: { [kept.id]: kept },
            urls: {},
            links: { [ACCOUNT.id]: createAccount({ sources: ['oldDup1111'] }) }
        })
        server.writeRawDb('duplicates.json', '{corrupt')
        server.writeRawDb('duplicates.json.backup', JSON.stringify({ oldDup1111: kept.id }))

        await server.start()
        expect(await api.followed()).toEqual([kept.id])
    })
})

test.describe('startup migrations', () => {
    test('migrates asura, realmscans, duplicate urls, invalid chapters, reaper sources, and legacy duplicates', async ({ server, api }) => {
        const asuraOld = createSource('asura11111', {
            type: 'asura',
            title: 'Blade King',
            url: 'https://asura.gg/series/blade-king-a1b2c3d4',
            mangaId: 'blade-king-a1b2c3d4'
        })
        const reaperSrc = createSource('reaper1111', {
            type: 'reaper',
            title: 'Old Reaper',
            url: 'https://reaperscans.com/series/old-reaper',
            mangaId: 'old-reaper'
        })
        const kept = createSource('kept111111')
        const other = createSource('other11111')

        const chAsuraOld = {
            id: 'asura.gg--asura11111--1',
            sourceId: asuraOld.id,
            title: asuraOld.title,
            chapter: '1',
            host: 'asura.gg',
            url: 'https://asura.gg/series/blade-king-a1b2c3d4/chapter/1',
            created: Date.now() - 2 * DAY
        }
        const chAsuraDupOld = {
            id: 'nacm.xyz--asura11111--2',
            sourceId: asuraOld.id,
            title: asuraOld.title,
            chapter: '2',
            host: 'nacm.xyz',
            url: 'https://nacm.xyz/series/blade-king-deadbeef/chapter/2',
            created: Date.now() - 3 * DAY
        }
        const chAsuraExisting = {
            id: 'asurascans.com--asura11111--2',
            sourceId: asuraOld.id,
            title: asuraOld.title,
            chapter: '2',
            host: 'asurascans.com',
            url: 'https://asurascans.com/comics/blade-king-/chapter/2',
            created: Date.now() - DAY
        }
        const chRealm = {
            id: 'realmscans.xyz--kept111111--3',
            sourceId: kept.id,
            title: kept.title,
            chapter: '3',
            host: 'realmscans.xyz',
            url: 'https://realmscans.xyz/manga/story/chapter-3/',
            created: Date.now() - HOUR
        }
        const chDupUrl1 = createChapter(kept, 10, { url: 'https://madara.example/shared-chapter/' })
        const chDupUrl2 = createChapter(other, 10, { url: 'https://madara.example/shared-chapter/' })
        const chBadDot = createChapter(kept, '11.', { url: 'https://madara.example/bad-dot/' })
        const chBadDash = createChapter(kept, '-5', { url: 'https://madara.example/bad-dash/' })
        const chBadWord = createChapter(kept, 'Extra', { url: 'https://madara.example/bad-word/' })
        const chReaper = createChapter(reaperSrc, 1, { age: HOUR })

        await server.start({
            sources: [asuraOld, reaperSrc, kept, other],
            chapters: [chAsuraOld, chAsuraDupOld, chAsuraExisting, chRealm, chDupUrl1, chDupUrl2, chBadDot, chBadDash, chBadWord, chReaper],
            accounts: [createAccount({ sources: [asuraOld.id, reaperSrc.id, 'legacyDup1'], lastSeen: 1 })],
            // Legacy duplicates format stored the entire source object instead of its id
            duplicates: { legacyDup1: kept }
        })

        // Reaper source removed from accounts after its ~1s startup timeout (10ms with pauseFactor)
        await expect.poll(api.followed).toEqual([asuraOld.id, kept.id])

        const allSources = (await api.get('/sources')).payload
        expect(allSources.find(({ id }) => id === reaperSrc.id)).toBeUndefined()
        expect(allSources.find(({ id }) => id === asuraOld.id)).toMatchObject({
            url: 'https://asurascans.com/comics/blade-king-',
            mangaId: 'blade-king-'
        })

        const asuraChapters = await api.chapters(asuraOld.id)
        expect(asuraChapters.map(({ id }) => id).sort()).toEqual([
            'asurascans.com--asura11111--1',
            'asurascans.com--asura11111--2'
        ])
        // Existing normalized entry was kept
        expect(asuraChapters.find(({ chapter }) => chapter === '2').created).toBe(chAsuraExisting.created)

        const keptChapters = await api.chapters(kept.id)
        // Note: realmscans.xyz migration in url-storage.ts:70-76 computes newKey before updating url.host,
        // so newKey === urlKey and delete urls[urlKey] deletes the chapter instead of migrating it (tested below).
        expect(keptChapters.map(({ id }) => id)).toEqual([chDupUrl1.id])
        // Duplicate URL on second source was removed
        expect(await api.chapters(other.id)).toEqual([])

        // Current behaviour: reaper chapters stay in urls.json even though the source was deleted
        const storedUrls = await server.readDbFlushed('urls')
        expect(storedUrls[chReaper.id]).toBeDefined()
        expect(storedUrls[chRealm.id]).toBeUndefined()
    })

    test('realmscans.xyz startup migration should migrate rather than delete chapters', async ({ server, api }) => {
        // Undocumented bug in url-storage.ts:70-76 (docs/server.md claims realmscans.xyz becomes realmscans.to):
        // getUrlKey(url, url.sourceId) is called before url.host = getHost(url.url), so newKey === urlKey and delete removes it.
        test.fail()
        const src = createSource('realm11111')
        const chRealm = {
            id: 'realmscans.xyz--realm11111--3',
            sourceId: src.id,
            title: src.title,
            chapter: '3',
            host: 'realmscans.xyz',
            url: 'https://realmscans.xyz/manga/story/chapter-3/',
            created: Date.now() - HOUR
        }
        await server.start({ sources: [src], chapters: [chRealm] })

        expect(await api.chapters(src.id)).toEqual([
            expect.objectContaining({
                id: 'realmscans.to--realm11111--3',
                host: 'realmscans.to',
                url: 'https://realmscans.to/manga/story/chapter-3/'
            })
        ])
    })

    test('bug S12: following a reaper source should not silently lose it on restart', async ({ server, api, sites }) => {
        // S12 (docs/server.md): POST /api/sources accepts reaperscans.com, but startup deletes it while leaving chapters orphaned.
        test.fail()
        await server.start({ accounts: [createAccount()] })
        const series = sites.reaper.addSeries({ slug: 'doomed-reaper', chapters: [1, 2] })
        const created = await api.post('/sources', series.source)
        if (created.status === 200) {
            await api.sync([{ type: 'follow', id: created.payload.id }])
            await server.restart()
            expect(await api.followed()).toContain(created.payload.id)
        }
    })

    test('bug S13: server starts when two chapters share a url and the first has an invalid trailing dot', async ({ server, api }) => {
        // S13 (docs/server.md): url-storage.ts:105 crashes at startup when uniqueMap points to an entry deleted in the same loop.
        test.fail()
        const src = createSource('crash11111')
        const badFirst = createChapter(src, '12.', { url: 'https://madara.example/manga/crash/ch-12/' })
        const goodSecond = createChapter(src, '12', { url: 'https://madara.example/manga/crash/ch-12/' })
        await server.start({ sources: [src], chapters: [badFirst, goodSecond] })

        expect((await api.chapters(src.id)).map(({ chapter }) => chapter)).toEqual(['12'])
    })
})

test.describe('duplicate merging', () => {
    test('merges exact url+mangaId, mangastream same-title, and mangastream old mangaId duplicates', async ({ server, api }) => {
        const exact1 = createSource('exact11111', { url: 'https://madara.example/manga/dup/', mangaId: '500' })
        const exact2 = createSource('exact22222', { url: 'https://madara.example/manga/dup/', mangaId: '500' })
        const msTitle1 = createSource('mstit11111', { type: 'mangastream', title: 'Same Title', url: 'https://mangastream.example/manga/one/', mangaId: 'one' })
        const msTitle2 = createSource('mstit22222', { type: 'mangastream', title: 'Same Title', url: 'https://mangastream.example/manga/two/', mangaId: 'two' })
        const msOldOnly = createSource('msold11111', { type: 'mangastream', title: 'Old Only', url: 'https://mangastream.example/manga/new-slug/', mangaId: '12345' })
        const msNew = createSource('msnew11111', { type: 'mangastream', title: 'With New', url: 'https://mangastream.example/manga/with-new/', mangaId: 'with-new' })
        const msOldDup = createSource('msold22222', { type: 'mangastream', title: 'With New Old', url: 'https://mangastream.example/manga/with-new/', mangaId: '99999' })

        const oldModified = Date.now() - DAY
        await server.start({
            sources: [exact1, exact2, msTitle1, msTitle2, msOldOnly, msNew, msOldDup],
            chapters: [createChapter(exact1, 1), createChapter(exact2, 2), createChapter(msTitle2, 1)],
            accounts: [createAccount({ sources: [exact2.id, msTitle2.id, msOldDup.id], lastModified: oldModified, lastSeen: 1 })]
        })

        // Account still resolves all merged sources to the kept ids and lastModified was bumped
        const account = await api.account()
        expect(account.sources.map(({ id }) => id)).toEqual([exact1.id, msTitle1.id, msNew.id])
        expect(account.lastModified).toBeGreaterThan(oldModified)

        // Old-only mangastream source had its mangaId updated to the last URL segment
        const allSources = (await api.get('/sources')).payload
        expect(allSources.find(({ id }) => id === msOldOnly.id).mangaId).toBe('new-slug')
        expect(allSources.find(({ id }) => id === exact2.id)).toBeUndefined()
        expect(allSources.find(({ id }) => id === msTitle2.id)).toBeUndefined()
        expect(allSources.find(({ id }) => id === msOldDup.id)).toBeUndefined()

        // Chapters of deleted duplicates were removed; duplicates.json persisted
        const storedUrls = await server.readDbFlushed('urls')
        const storedDups = server.readDb('duplicates')
        expect(Object.values(storedUrls).some(({ sourceId }) => sourceId === exact2.id)).toBe(false)
        expect(storedDups).toMatchObject({
            [exact2.id]: exact1.id,
            [msTitle2.id]: msTitle1.id,
            [msOldDup.id]: msNew.id
        })
    })
})
