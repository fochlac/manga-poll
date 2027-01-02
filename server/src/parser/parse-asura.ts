import { AnyNode, CheerioAPI } from 'cheerio'
import { normalizeAsuraMangaId, parseNAgoDateString } from '../utils/parse'
import { createParser } from './generic-parser'

const BASEURL = 'https://asurascans.com'

/*
 * New chapters are only available for subscribers during the first hours. The links on the page don't show this, but the
 * props of the "latest updates" component contain the end of the lock. Every value in there is wrapped as [type, value].
 * Returns the end of the lock by chapter path, 0 if the chapter is free.
 */
function getChapterLocks ($: CheerioAPI): Record<string, number> {
    const locks = {}
    try {
        $('astro-island[props*="early_access_until"]').each((_index, elem) => {
            JSON.parse($(elem).attr('props')).chapters?.[1].forEach(([, chapter]) => {
                locks[`${chapter.comic_public_url[1]}/chapter/${chapter.number[1]}`] =
                    chapter.is_premium?.[1] ? Date.parse(chapter.early_access_until?.[1]) || undefined : 0
            })
        })
    }
    catch (e) {
        // the chapters are still found
        console.log(`Error reading the locked chapters of ${BASEURL}: ${e.message}`)
    }
    return locks
}

const findChapterLinks = ($: CheerioAPI, elem: AnyNode) => $(elem).closest('div.grid.grid-cols-12').find('a[href*="/chapter/"]')

export const asura = createParser({
    normalizeTitle: (title) => title.slice(0, 30).replace(/[\W_]+/g, ''),
    selectSeriesEntries: ($) => $('a.font-bold[href^="/comics/"]:not([href*="/chapter/"])')
        .filter((_index, elem) => findChapterLinks($, elem).length > 0),
    getSeriesUrl: ($, elem) => BASEURL + normalizeAsuraMangaId($(elem).attr('href')),
    getSeriesTitle: ($, elem) => $(elem).text(),
    getChapters: ($, elem) => {
        const locks = getChapterLocks($)
        return findChapterLinks($, elem).toArray().map((link) => {
            const path = $(link).attr('href')

            return {
                url: BASEURL + path,
                chapter: path.match(/\/chapter\/([\d.]+)/)?.[1],
                created: parseNAgoDateString($(link).find('time').text()),
                lockedUntil: locks[path]
            }
        })
    }
})
