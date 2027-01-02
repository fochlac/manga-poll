import cheerio from 'cheerio'
import { getHost, joinUrl, parseNAgoDateString } from '../utils/parse'
import { compareChapters } from './compare-chapters'
import { fetchBody } from './request'
import { createEmptyListResult, createSeriesParser, getSourceInfo } from './series-parser'

export const genkan = createSeriesParser(async (source, stored) => {
    const $ = cheerio.load(await fetchBody(source.url))
    const host = getHost(source.url)

    const chapters = $('#content > .container > .row > .col-lg-9 .card .list-item')
        .toArray()
        .map((elem) => {
            const chapter = $(elem).find('span').text().trim()
            return {
                url: $(elem).find('a').attr('href'),
                chapter,
                host,
                // chapters of the same day are sorted by their number
                getCreated: () => parseNAgoDateString($(elem).find('.item-company').text()) + (Number(chapter) || 0)
            }
        })

    if (!chapters.length) {
        return createEmptyListResult(source)
    }

    let imageUrl = $('.media-comic-card a.media-content').attr('style')?.match(/background-image:\s*url\(([^)]*)\)/)?.[1]
    if (imageUrl && !imageUrl.includes(host)) {
        imageUrl = joinUrl(new URL(source.url).origin, imageUrl)
    }

    return {
        ...compareChapters(chapters, source, stored),
        sourceInfo: getSourceInfo(source, imageUrl, $('meta[name="description"]').attr('content'))
    }
})
