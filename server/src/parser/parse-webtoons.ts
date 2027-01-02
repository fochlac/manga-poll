import { parseStringPromise } from 'xml2js'
import { createAgent } from '../utils/fetch'
import { getHost, parseDate } from '../utils/parse'
import { compareChapters } from './compare-chapters'
import { fetchBody } from './request'
import { createEmptyListResult, createSeriesParser, getSourceInfo } from './series-parser'

const agent = createAgent({ rejectUnauthorized: false })

export const webtoon = createSeriesParser(async (source, stored) => {
    const host = getHost(source.url)
    const rss = await parseStringPromise(await fetchBody(`${source.url}/rss?title_no=${source.mangaId}`, { agent }))
    const channel = rss?.rss?.channel?.[0]

    const chapters = channel?.item?.map((item) => {
        const url = item.link[0]

        return {
            url,
            chapter: url.split('episode_no=')[1]?.split('&')[0],
            host,
            getCreated: () => parseDate(item.pubDate?.[0])
        }
    })

    if (!chapters) {
        return createEmptyListResult(source)
    }

    return {
        ...compareChapters(chapters, source, stored),
        sourceInfo: getSourceInfo(source, channel.image?.[0]?.url?.[0], channel.description?.[0])
    }
})
