import https from 'https'
import { parseStringPromise } from 'xml2js'
import { publicAgent, publicLookup } from '../utils/network'
import { parseDate } from '../utils/parse'
import { compareChapters } from './compare-chapters'
import { fetchBody } from './request'
import { SeriesParser } from './types'

// the certificate of this site can't always be verified
const httpsAgent = new https.Agent({ family: 4, lookup: publicLookup, rejectUnauthorized: false } as https.AgentOptions)
const agent = (url: { href: string }) => publicAgent(url) && httpsAgent

export const webtoon: SeriesParser = async (source, stored) => {
    const rss = await parseStringPromise(await fetchBody(`${source.url}/rss?title_no=${source.mangaId}`, { agent }))
    const channel = rss.rss.channel[0]
    if (!channel.item) {
        throw new Error('Recieved empty URL-List')
    }

    const chapters = channel.item.map(({ link: [url], pubDate }) => ({
        url,
        chapter: url.split('episode_no=')[1]?.split('&')[0],
        created: parseDate(pubDate?.[0])
    }))

    return {
        ...compareChapters(chapters, source, stored),
        imageUrl: channel.image?.[0].url?.[0],
        description: channel.description?.[0]
    }
}
