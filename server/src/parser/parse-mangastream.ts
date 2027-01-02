import { getLastPathSegment, parseNAgoDateString } from '../utils/parse'
import { createParser } from './generic-parser'

export const mangastream = createParser({
    selectSeriesEntries: ($) => $('a.series:has(h4)'),
    browserlessSelector: 'a.series:has(h4)',
    getSeriesUrl: ($, elem) => $(elem).attr('href'),
    getSeriesTitle: ($, elem) => $(elem).attr('title'),
    getMangaId: getLastPathSegment,
    getChapters: ({ $, elem, host }) => {
        const chapters = $(elem).parent().find('li').toArray()
        return chapters.map((li) => {
            const link = $(li).find('a')

            return {
                url: link.attr('href'),
                chapter: link.text().trim().match(/^Chapter ([\d.]+)/)?.[1],
                host,
                getCreated: () => parseNAgoDateString($(li).find('span').text())
            }
        })
    }
})
