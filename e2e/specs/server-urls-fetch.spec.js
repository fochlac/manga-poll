const { test, expect, DAY, HOUR, createChapter, createSource } = require('../support')

const [a, b, c] = ['srcA', 'srcB', 'srcC'].map((id) => createSource(id))
const asuraSrc = createSource('asura1', {
    title: 'Asura Story',
    type: 'asura',
    mangaId: 'asura-story-',
    url: 'https://asurascans.com/comics/asura-story-'
})

test.describe('POST /api/urls/fetch', () => {
    test('returns exact chapter shapes including optional lockedUntil', async ({ server, api }) => {
        const lockTime = Date.now() + 4 * HOUR
        const ch1 = createChapter(a, 1, { age: HOUR })
        const ch2 = createChapter(asuraSrc, 2, { age: 2 * HOUR, lockedUntil: lockTime })
        await server.start({ sources: [a, asuraSrc], chapters: [ch1, ch2] })

        const { status, body, payload } = await api.post('/urls/fetch', {
            sources: [a.id, asuraSrc.id],
            date: Date.now() - DAY
        })

        expect(status).toBe(200)
        expect(body).toEqual({ valid: true, payload })
        expect(payload).toEqual([
            {
                id: ch1.id,
                title: a.title,
                url: ch1.url,
                chapter: '1',
                host: 'madara.example',
                created: ch1.created,
                sourceId: a.id
            },
            {
                id: ch2.id,
                title: asuraSrc.title,
                url: ch2.url,
                chapter: '2',
                host: 'asurascans.com',
                created: ch2.created,
                sourceId: asuraSrc.id,
                lockedUntil: lockTime
            }
        ])
    })

    test('filters by date and limit across time buckets, newest first', async ({ server, api }) => {
        // Chapters span > 30 days so they cross the ~11.6-day time index buckets.
        const chapters = [
            createChapter(a, 1, { age: 35 * DAY }),
            createChapter(a, 2, { age: 25 * DAY }),
            createChapter(b, 3, { age: 15 * DAY }),
            createChapter(a, 4, { age: 5 * DAY }),
            createChapter(b, 5, { age: 3 * DAY }),
            createChapter(a, 6, { age: 2 * HOUR }),
            createChapter(b, 7, { age: HOUR }),
            createChapter(a, 8, { age: 30 * 60 * 1000 }),
            createChapter(b, 9, { age: 10 * 60 * 1000 }),
            createChapter(c, 10, { age: 5 * 60 * 1000 })
        ]
        await server.start({ sources: [a, b, c], chapters })

        const date = Date.now() - DAY
        // 4 chapters of a/b are newer than date (> limit of 2); all 4 plus 2 older ones are returned.
        const { status, payload } = await api.post('/urls/fetch', { sources: [a.id, b.id], date, limit: 2 })
        expect(status).toBe(200)
        expect(payload.map(({ chapter }) => chapter)).toEqual(['9', '8', '7', '6', '5', '4'])
        expect(payload.every(({ sourceId }) => sourceId !== c.id)).toBe(true)

        // Larger limit walks back across older ~11.6-day buckets.
        const deeper = await api.post('/urls/fetch', { sources: [a.id, b.id], date, limit: 4 })
        expect(deeper.payload.map(({ chapter }) => chapter)).toEqual(['9', '8', '7', '6', '5', '4', '3', '2'])
    })

    test('uses default limit of 25 when limit is omitted', async ({ server, api }) => {
        const newer = createChapter(a, 40, { age: HOUR })
        const older = Array.from({ length: 30 }, (_, index) =>
            createChapter(a, 30 - index, { age: 2 * DAY + index * HOUR })
        )
        await server.start({ sources: [a], chapters: [newer, ...older] })

        const { payload } = await api.post('/urls/fetch', { sources: [a.id], date: Date.now() - DAY })
        // 1 newer chapter + 25 default older chapters
        expect(payload).toHaveLength(26)
        expect(payload[0].chapter).toBe('40')
        expect(payload[25].chapter).toBe('6')
    })

    test('requiredPerSource appends newest chapters per source even if already present', async ({ server, api }) => {
        const chapters = [
            createChapter(a, 1, { age: 10 * DAY }),
            createChapter(a, 2, { age: 9 * DAY }),
            createChapter(a, 3, { age: 8 * DAY }),
            createChapter(b, 1, { age: 2 * HOUR }),
            createChapter(b, 2, { age: HOUR })
        ]
        await server.start({ sources: [a, b], chapters })

        // requiredPerSource alone without date
        const onlyRequired = await api.post('/urls/fetch', { sources: [a.id, b.id], requiredPerSource: 2 })
        expect(onlyRequired.status).toBe(200)
        expect(onlyRequired.payload.map(({ sourceId, chapter }) => `${sourceId}:${chapter}`)).toEqual([
            'srcA:3', 'srcA:2', 'srcB:2', 'srcB:1'
        ])

        // Combined with date: requiredPerSource appends duplicates (clients deduplicate)
        const combined = await api.post('/urls/fetch', {
            sources: [a.id, b.id],
            date: Date.now() - DAY,
            limit: 1,
            requiredPerSource: 1
        })
        expect(combined.payload.map(({ sourceId, chapter }) => `${sourceId}:${chapter}`)).toEqual([
            'srcB:2', 'srcB:1', 'srcA:3', 'srcA:3', 'srcB:2'
        ])

        // requiredPerSource without sources returns empty list
        const noSources = await api.post('/urls/fetch', { requiredPerSource: 2 })
        expect(noSources.payload).toEqual([])
    })

    test('handles empty sources, unknown ids, neither filter, and omitted sources', async ({ server, api }) => {
        const chapters = [createChapter(a, 1, { age: HOUR }), createChapter(b, 2, { age: 2 * HOUR })]
        await server.start({ sources: [a, b], chapters })

        const date = Date.now() - DAY
        expect((await api.post('/urls/fetch', { sources: [], date, limit: 10, requiredPerSource: 2 })).payload).toEqual([])
        expect((await api.post('/urls/fetch', { sources: ['unknown1', 'unknown2'], date, limit: 10, requiredPerSource: 2 })).payload).toEqual([])
        expect((await api.post('/urls/fetch', { sources: [a.id] })).payload).toEqual([])

        // Mix of known and unknown returns only known source's chapters
        const mixed = await api.post('/urls/fetch', { sources: ['unknown', a.id], date, limit: 10 })
        expect(mixed.payload.map(({ sourceId }) => sourceId)).toEqual([a.id])

        // Without sources but with date returns chapters of all sources
        const all = await api.post('/urls/fetch', { date, limit: 10 })
        expect(all.payload.map(({ sourceId }) => sourceId)).toEqual([a.id, b.id])
    })

    test('resolves old duplicate source ids including chains', async ({ server, api }) => {
        const chapters = [createChapter(a, 1, { age: 2 * HOUR }), createChapter(a, 2, { age: HOUR })]
        await server.start({
            sources: [a, b],
            chapters: [...chapters, createChapter(b, 1, { age: 3 * HOUR })],
            duplicates: { old1: 'old2', old2: a.id }
        })

        const byDate = await api.post('/urls/fetch', { sources: ['old1'], date: Date.now() - DAY })
        expect(byDate.payload.map(({ id }) => id)).toEqual([chapters[1].id, chapters[0].id])

        const byRequired = await api.post('/urls/fetch', { sources: ['old1'], requiredPerSource: 1 })
        expect(byRequired.payload.map(({ id }) => id)).toEqual([chapters[1].id])
    })

    test('bug S9: returns at most limit older chapters when nothing is newer than date', async ({ server, api }) => {
        // S9 (docs/server.md): when no chapter is newer than date, findIndex returns -1 so index starts past the end.
        test.fail()
        const chapters = Array.from({ length: 6 }, (_, index) =>
            createChapter(a, index + 1, { age: (6 - index) * DAY })
        )
        await server.start({ sources: [a], chapters })

        const { payload } = await api.post('/urls/fetch', {
            sources: [a.id],
            date: Date.now() - HOUR,
            limit: 3
        })
        expect(payload.map(({ chapter }) => chapter)).toEqual(['6', '5', '4'])
    })

    test('bug S23: orders chapters with the same created timestamp numerically', async ({ server, api }) => {
        // S23 (docs/server.md): same-timestamp chapters are compared with localeCompare so "99" sorts before "100".
        test.fail()
        const sameTime = Date.now() - HOUR
        const chapters = [98, 99, 100].map((number) => createChapter(a, number, { created: sameTime }))
        await server.start({ sources: [a], chapters })

        const { payload } = await api.post('/urls/fetch', { sources: [a.id], requiredPerSource: 2 })
        expect(payload.map(({ chapter }) => chapter)).toEqual(['100', '99'])
    })
})
