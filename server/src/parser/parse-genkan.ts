import cheerio from 'cheerio'
import { getHost, joinUrl, parseNAgoDateString } from '../utils/parse'
import { compareChapters } from './compare-chapters'
import { fetchBody } from './request'
import { SeriesParser } from './types'

export const genkan: SeriesParser = async (source, stored) => {
    const $ = cheerio.load(await fetchBody(source.url))

    const chapters = $('#content > .container > .row > .col-lg-9 .card .list-item').toArray().map((elem) => {
        const chapter = $(elem).find('span').text().trim()
        return {
            url: $(elem).find('a').attr('href'),
            chapter,
            // chapters of the same day are sorted by their number
            created: parseNAgoDateString($(elem).find('.item-company').text()) + (Number(chapter) || 0)
        }
    })
    if (!chapters.length) {
        throw new Error('Recieved empty URL-List')
    }

    let imageUrl = $('.media-comic-card a.media-content').attr('style')?.match(/background-image:\s*url\(([^)]*)\)/)?.[1]
    if (imageUrl && !imageUrl.includes(getHost(source.url))) {
        imageUrl = joinUrl(new URL(source.url).origin, imageUrl)
    }

    return {
        ...compareChapters(chapters, source, stored),
        imageUrl,
        description: $('meta[name="description"]').attr('content')
    }
}
