import { extractMostFrequentValue, findChapterNumber, getHost } from '../utils'

describe('utils', () => {
    it('should ignore empty values when choosing the most frequent one', () => {
        expect(extractMostFrequentValue(['asd', 'dsa', 'dsa', '', '', '', null, undefined])).toEqual('dsa')
    })

    it('should return hosts without subdomain, and the current one for old hosts of asura', () => {
        expect(getHost('https://www.gruppenhaus.de/ferienhaus')).toEqual('gruppenhaus.de')
        expect(getHost('https://asuracomic.net/series/overgeared-12345678')).toEqual('asurascans.com')
    })

    it('should find chapter numbers in the same format as the parsers of the server', () => {
        expect(['Chapter 10.5', 'solo-99-chapter-10-5', '12', 'Extra', undefined].map(findChapterNumber)).toEqual(['10.5', '10.5', '12', undefined, undefined])
    })
})
