import cheerio from 'cheerio'
import { getHost, joinUrl, parseDate } from '../utils/parse'
import { compareChapters } from './compare-chapters'
import { fetchBody } from './request'
import { createEmptyListResult, createSeriesParser, getSourceInfo } from './series-parser'

const BASEURL = 'https://fanfox.net'

const readNumber = (text: string) => text.match(/^[_\d.-]+/)?.[0]

export const fanfox = createSeriesParser(async (source, stored) => {
    const $ = cheerio.load(await fetchBody(source.url, { headers: { cookie: 'isAdult=1;' } }))
    const host = getHost(source.url)

    const chapters = $('#chapterlist .detail-main-list li')
        .toArray()
        .map((elem) => {
            const url = $(elem).find('a').attr('href')
            // e.g. "Vol.03 Ch.012 - Title"
            const title = $(elem).find('.title3, .title3a').text()
            const chapter = readNumber(title.replace(/^.*Ch\./, '').replace(/ - .*/, ''))
            const volume = Number(readNumber(title.replace(/^.*Vol\./, '').replace(/\sCh\..*/, '')))

            return {
                url: url.includes(BASEURL) ? url : joinUrl(BASEURL, url),
                chapter: `${chapter}${!isNaN(volume) ? ` (Vol. ${volume})` : ''}`,
                host,
                getCreated: () => parseDate($(elem).find('.title2').text())
            }
        })

    if (!chapters.length) {
        return createEmptyListResult(source)
    }

    return {
        ...compareChapters(chapters, source, stored, (url) => /^https:\/\/fanfox.net\/manga\/.*\/c([\d.]*)\/1.html$/.test(url)),
        sourceInfo: getSourceInfo(source, $('.detail-info-cover-img').attr('src'), $('.detail-info-right .fullcontent').text())
    }
})
