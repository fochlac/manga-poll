import { parseNAgoDateString } from '../utils/parse'
import { createParser } from './generic-parser'

export const flame = createParser({
    selectSeriesEntries: ($) => $('.info a[href*="/series/"]'),
    getSeriesUrl: ($, elem) => $(elem).attr('href'),
    getSeriesTitle: ($, elem) => $(elem).attr('title'),
    getChapters: ($, elem) => $(elem).parent().parent().find('.chapter-list a').toArray().map((link) => ({
        url: $(link).attr('href'),
        chapter: $(link).find('.epxs').text().trim().match(/^Chapter ([\d.]+)/)?.[1],
        created: parseNAgoDateString($(link).find('.epxdate').text())
    }))
})
