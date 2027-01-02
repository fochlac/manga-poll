import { CheerioAPI } from 'cheerio'
import { getLastPathSegment, normalizeAsuraMangaId, parseNAgoDateString } from '../utils/parse'
import { createParser } from './generic-parser'

const BASEURL = 'https://asurascans.com'

const lockCache = new WeakMap<CheerioAPI, Record<string, number>>()

/*
 * New chapters are only available for subscribers during the first hours. The links on the page don't show this, but the
 * props of the "latest updates" component contain the end of the lock. Every value in there is wrapped as [type, value].
 * Returns the end of the lock by chapter path, 0 if the chapter is free.
 */
export function getChapterLocks ($: CheerioAPI): Record<string, number> {
    if (!lockCache.has($)) {
        const locks = {}
        $('astro-island[props*="early_access_until"]').each((_index, elem) => {
            try {
                const chapters = JSON.parse($(elem).attr('props')).chapters?.[1] || []
                chapters.forEach(([, chapter]) => {
                    const lockedUntil = chapter.is_premium?.[1] ? Date.parse(chapter.early_access_until?.[1]) : 0
                    if (chapter.comic_public_url?.[1] && !isNaN(lockedUntil)) {
                        locks[`${chapter.comic_public_url[1]}/chapter/${chapter.number?.[1]}`] = lockedUntil
                    }
                })
            }
            catch (e) {
                console.log(`Error reading the locked chapters of ${BASEURL}: ${e?.message}`)
            }
        })
        lockCache.set($, locks)
    }
    return lockCache.get($)
}

export const asura = createParser({
    normalizeTitle: (title) => title.slice(0, 30).replace(/[\W_]+/g, ''),
    selectSeriesEntries: ($) => $('a.font-bold[href^="/comics/"]').filter((_index, elem) => {
        const href = $(elem).attr('href')
        if (!/^\/comics\/[^/]+\/?$/.test(href)) {
            return false
        }

        return $(elem).closest('div.grid.grid-cols-12').find('a[href*="/chapter/"]').length > 0
    }),
    getSeriesUrl: ($, elem) => BASEURL + normalizeAsuraMangaId($(elem).attr('href')),
    getSeriesTitle: ($, elem) => $(elem).text(),
    getMangaId: (url) => normalizeAsuraMangaId(getLastPathSegment(url)),
    getChapters: ({ $, elem, host }) => {
        const locks = getChapterLocks($)
        const chapters = $(elem).closest('div.grid.grid-cols-12').find('a[href*="/chapter/"]').toArray()
        return chapters.map((link) => {
            const path = $(link).attr('href')

            return {
                url: BASEURL + path,
                chapter: String(path).match(/\/chapter\/([\d.]+)/)?.[1],
                host,
                lockedUntil: locks[path],
                getCreated: () => parseNAgoDateString($(link).find('time').text())
            }
        })
    }
})
