import { extractMostFrequentValue, findChapterNumber, getHost, pad, randomId } from '../utils'

describe('utils', () => {
    describe('extractMostFrequentValue', () => {
        it('should extract the most frequent value', () => {
            expect(extractMostFrequentValue(['asd', 'asd', 'dsa', '', null, undefined])).toEqual('asd')
            expect(extractMostFrequentValue(['asd', 'dsa', 'dsa', '', null, undefined])).toEqual('dsa')
        })
    })

    describe('pad', () => {
        it('should extract the most frequent value', () => {
            expect(pad(2, 5)).toEqual('00002')
            expect(pad(22)).toEqual('22')
            expect(pad(222)).toEqual('222')
            expect(pad(2)).toEqual('02')
            expect(pad(2, 0)).toEqual('2')
        })
    })

    describe('getHost', () => {
        it('should extract the most frequent value', () => {
            expect(getHost('https://reaperscans.com/series/my-oppa-is-too-innocent/chapter-20/')).toEqual('reaperscans.com')
            expect(getHost('https://www.gruppenhaus.de/ferienhaus')).toEqual('gruppenhaus.de')
            expect(getHost('https://asuracomic.net/series/overgeared-12345678')).toEqual('asurascans.com')
        })
    })

    describe('findChapterNumber', () => {
        it('should have the same format as the parsers of the server', () => {
            expect(['Chapter 10.5', 'solo-99-chapter-10-5', '12', 'Extra', undefined].map(findChapterNumber)).toEqual(['10.5', '10.5', '12', undefined, undefined])
        })
    })

    describe('randomId', () => {
        it('return different values', () => {
            for (let i = 0; i < 1000; i++) {
                expect(randomId()).not.toEqual(randomId())
            }

            expect(randomId(5)).toHaveLength(5)
            expect(randomId(15)).toHaveLength(15)
            expect(randomId(55)).toHaveLength(55)
        })
    })
})
