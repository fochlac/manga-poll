import { parseNAgoDateString } from '../utils/parse'
import { createParser } from './generic-parser'

export const mangagalaxy = createParser({
    selectSeriesEntries: ($) => $('h1:contains(\'Latest Update\')').parent().parent().find('div.grid > div'),
    getSeriesUrl: ($, elem) => $(elem).find('a:has(img)').attr('href'),
    getSeriesTitle: ($, elem) => $(elem).find('div > img').attr('alt').trim().replace('Cover of ', ''),
    getChapters: ($, elem) => $(elem).find('a[href*="chapter"]').toArray().map((link) => ({
        url: $(link).attr('href'),
        chapter: $(link).find('.chapterName').text().trim().match(/^Chapter ([\d.]+)/)?.[1],
        created: parseNAgoDateString($(link).find('time').text())
    }))
})
