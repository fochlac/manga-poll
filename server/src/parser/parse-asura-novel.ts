import cheerio from 'cheerio'
import { parseNAgoDateString } from '../utils/parse'
import { compareChapters, PAID } from './compare-chapters'
import { fetchBody } from './request'
import { SeriesParser } from './types'

const UNITS = { m: 'minute', h: 'hour', d: 'day', w: 'week', mo: 'month', y: 'year' }

// The front page only contains the last two free chapters of each novel, several can become free at once.
export const asuraNovel: SeriesParser = async (source, stored) => {
    const $ = cheerio.load(await fetchBody(source.url))
    // every value is wrapped as [type, value]
    const { chapters: [, list] } = JSON.parse($('astro-island[props*="totalChapters"]').attr('props'))
    const chapters = list.map(([, { number: [, number], date: [, date], free: [, isFree] }]) => ({
        url: `${source.url}/chapter/${number}`,
        chapter: String(number),
        // "3mo ago"
        created: parseNAgoDateString(date.replace(/[a-z]+/, (unit) => UNITS[unit] || unit)),
        lockedUntil: isFree ? 0 : PAID
    }))

    return {
        ...compareChapters(chapters, source, stored),
        imageUrl: $('meta[property="og:image"]').attr('content'),
        description: $('meta[name="description"]').attr('content')
    }
}
