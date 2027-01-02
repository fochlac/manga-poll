const { test, expect, DAY, HOUR, createChapter, createSource } = require('../support')

const [a, b, c] = ['a', 'b', 'c'].map((id) => createSource(id))
const date = Date.now() - DAY

test('the feed contains all new chapters and some older ones, newest first', async ({ server, api }) => {
    const locked = createChapter(b, 7, { age: HOUR, lockedUntil: Date.now() + HOUR })
    const sameTime = Date.now() - 2 * HOUR
    await server.start({
        sources: [a, b, c],
        chapters: [
            createChapter(a, 1, { age: 35 * DAY }),
            createChapter(b, 2, { age: 25 * DAY }),
            createChapter(a, 3, { age: 5 * DAY }),
            createChapter(b, 4, { age: 3 * DAY }),
            createChapter(a, 100, { created: sameTime }),
            createChapter(a, 99, { created: sameTime }),
            locked,
            createChapter(c, 8)
        ],
        // the id was replaced twice
        duplicates: { old: 'older', older: 'b' }
    })
    const fetchNumbers = async (body) => (await api.post('/urls/fetch', body)).payload.map(({ chapter }) => Number(chapter))

    expect(await fetchNumbers({ sources: ['a', 'b'], date, limit: 2 })).toEqual([7, 100, 99, 4, 3])
    expect(await fetchNumbers({ sources: ['a', 'old'], date })).toEqual([7, 100, 99, 4, 3, 2, 1])
    expect(await fetchNumbers({ sources: ['a', 'b'], requiredPerSource: 2 })).toEqual([100, 99, 7, 4])
    // nothing twice
    expect(await fetchNumbers({ sources: ['a', 'b'], date, limit: 1, requiredPerSource: 3 })).toEqual([7, 100, 99, 4, 3, 2])
    // never the chapters of other series
    expect(await fetchNumbers({ sources: ['unknown'], date, requiredPerSource: 2 })).toEqual([])
    expect(await fetchNumbers({ sources: [], date, requiredPerSource: 2 })).toEqual([])
    expect((await api.post('/urls/fetch', { sources: ['b'], requiredPerSource: 1 })).body).toEqual({ valid: true, payload: [locked] })
})
