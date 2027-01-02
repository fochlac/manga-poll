import { normalizeHidden, normalizeUrl, sortUrls } from '../chapters'

const HOUR = 60 * 60 * 1000
const url = (chapter, created, values) => ({ id: `a--b--${chapter}`, chapter: String(chapter), title: 'Story', created, ...values })
const chapters = (urls) => urls.map(({ chapter }) => chapter)

describe('chapters', () => {
    it('should sort by date, and by number if they were released together', () => {
        expect(chapters(sortUrls([url(8, 1000), url(11, 1003), url(9, 1001), url('10.5', 1002), url(10, 1004), url(1, 1000 + HOUR)])))
            .toEqual(['1', '11', '10.5', '10', '9', '8'])
        expect(chapters(sortUrls([url('Extra', HOUR), url(2, HOUR), url('3 (Vol. 1)', HOUR)]))).toEqual(['3 (Vol. 1)', '2', 'Extra'])
    })

    it('should use the first one of chapters with the same id', () => {
        expect(sortUrls([url(1, 5, { title: 'New' }), url(2, 1), url(1, 5)])).toEqual([url(2, 1), url(1, 5, { title: 'New' })])
    })

    it('should normalize chapters of asura, also if their number was wrong', () => {
        expect(normalizeUrl({
            url: 'https://asuracomic.net/series/regressor-of-the-fallen-family-7f873ca6/chapter/124',
            host: 'asuracomic.net',
            chapter: '12412',
            sourceId: 'source123',
            id: 'old-id'
        })).toEqual({
            url: 'https://asurascans.com/comics/regressor-of-the-fallen-family-7f873ca6/chapter/124',
            host: 'asurascans.com',
            chapter: '124',
            sourceId: 'source123',
            id: 'asurascans.com--source123--124'
        })
    })

    it('should rename the read marks of moved chapters', () => {
        const moved = { id: 'asuracomic.net--x--Chapter5', sourceId: 'x', chapter: 'Chapter 5', host: 'asuracomic.net', url: 'https://asuracomic.net/series/a-12345678/chapter/5' }
        expect(normalizeHidden({ [moved.id]: true, 'asura.gg--x--4': true, 'madara.example--y--3': true, other: true }, [moved]))
            .toEqual({ 'asurascans.com--x--5': true, 'asurascans.com--x--4': true, 'madara.example--y--3': true, other: true })
    })
})
