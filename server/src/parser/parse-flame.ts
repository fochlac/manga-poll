import { getLastPathSegment, parseNAgoDateString } from '../utils/parse'
import { createParser } from './generic-parser'

export const flame = createParser({
    selectSeriesEntries: ($) => $('.info a[href*="/series/"]'),
    getSeriesUrl: ($, elem) => $(elem).attr('href'),
    getSeriesTitle: ($, elem) => $(elem).attr('title'),
    getMangaId: getLastPathSegment,
    getChapters: ({ $, elem, host }) => {
        const chapters = $(elem).parent().parent().find('.chapter-list a').toArray()
        return chapters.map((link) => ({
            url: $(link).attr('href'),
            chapter: $(link).find('.epxs').text().trim().match(/^Chapter ([\d.]+)/)?.[1],
            host,
            getCreated: () => parseNAgoDateString($(link).find('.epxdate').text())
        }))
    }
})
