import { parseNAgoDateString } from '../utils/parse'
import { createParser } from './generic-parser'

export const mangastream = createParser({
    selectSeriesEntries: ($) => $('a.series:has(h4)'),
    getSeriesUrl: ($, elem) => $(elem).attr('href'),
    getSeriesTitle: ($, elem) => $(elem).attr('title'),
    getChapters: ($, elem) => $(elem).parent().find('li').toArray().map((li) => ({
        url: $(li).find('a').attr('href'),
        chapter: $(li).find('a').text().trim().match(/^Chapter ([\d.]+)/)?.[1],
        created: parseNAgoDateString($(li).find('span').text())
    }))
})
