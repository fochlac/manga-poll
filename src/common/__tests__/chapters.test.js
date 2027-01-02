import { normalizeHidden, normalizeUrls, reuseEntries, reuseList, sortUrls } from '../chapters'

const HOUR = 60 * 60 * 1000
const url = (chapter, created, values) => ({ id: `a--b--${chapter}`, chapter: String(chapter), title: 'Story', created, ...values })
const chapters = (urls) => urls.map(({ chapter }) => chapter)

describe('chapters', () => {
    it('should sort by date, and by number if they were released together', () => {
        expect(chapters(sortUrls([url(8, 1000), url(11, 1003), url(9, 1001), url('10.5', 1002), url(10, 1004), url(1, 1000 + HOUR)])))
            .toEqual(['1', '11', '10.5', '10', '9', '8'])
        expect(chapters(sortUrls([url('Extra', HOUR), url(2, HOUR), url('3 (Vol. 1)', HOUR), url(4, undefined)]))).toEqual(['3 (Vol. 1)', '2', 'Extra', '4'])
    })

    it('should have the same result for the same chapters in another order', () => {
        const urls = Array.from({ length: 50 }, (_, index) => url(index % 25, 1000 + (index % 7) * 300, { id: `a--b--${index}` }))
        const sorted = normalizeUrls(urls)
        expect(normalizeUrls(urls.slice().reverse())).toEqual(sorted)
        expect(sortUrls(sorted)).toEqual(sorted)
    })

    it('should rename the read marks of moved chapters', () => {
        const moved = { id: 'asuracomic.net--x--Chapter5', sourceId: 'x', chapter: 'Chapter 5', host: 'asuracomic.net', url: 'https://asuracomic.net/series/a-12345678/chapter/5' }
        expect(normalizeHidden({ [moved.id]: true, 'asura.gg--x--4': true, 'madara.example--y--3': true, other: true }, [moved]))
            .toEqual({ 'asurascans.com--x--5': true, 'asurascans.com--x--4': true, 'madara.example--y--3': true, other: true })
        expect(normalizeHidden(undefined)).toEqual({})
    })

    it('should keep the identity of unchanged objects', () => {
        const previous = [url(1, 1), url(2, 2)]
        const same = reuseEntries(previous, JSON.parse(JSON.stringify(previous)))
        expect(reuseList(previous, same)).toBe(previous)
        const [first, second] = reuseEntries(previous, [url(2, 2), url(1, 5)])
        expect(first).toBe(previous[1])
        expect(second).toEqual(url(1, 5))
    })
})
