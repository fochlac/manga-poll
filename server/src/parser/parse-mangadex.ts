import { parseDate } from '../utils/parse'
import { compareChapters } from './compare-chapters'
import { fetchJson } from './request'
import { SeriesParser } from './types'

const API = 'https://api.mangadex.org'
// the maximum of the API
const PAGE_SIZE = 500

interface FeedEntry {
    id: string
    attributes: { chapter: string | null; publishAt: string }
}

async function fetchInfo (mangaId: string) {
    const { data: { attributes, relationships } } = await fetchJson(`${API}/manga/${mangaId}`)
    const coverId = relationships.find(({ type }) => type === 'cover_art').id
    const cover = await fetchJson(`${API}/cover/${coverId}`)
    return {
        imageUrl: `https://uploads.mangadex.org/covers/${mangaId}/${cover.data.attributes.fileName}.256.jpg`,
        description: attributes.description.en
    }
}

export const mangadex: SeriesParser = async (source, stored) => {
    const entries: FeedEntry[] = []
    let total = 1
    for (let offset = 0; offset < total; offset += PAGE_SIZE) {
        const page = await fetchJson(`${API}/manga/${source.mangaId}/feed?limit=${PAGE_SIZE}&offset=${offset}&translatedLanguage[]=en`)
        entries.push(...page.data)
        total = page.total
    }
    if (!entries.length) {
        throw new Error('Recieved empty URL-List')
    }

    // one-shots don't have a number
    const chapters = entries.filter(({ attributes }) => attributes.chapter).map(({ id, attributes }) => ({
        url: `https://mangadex.org/chapter/${id}/1`,
        chapter: attributes.chapter,
        created: parseDate(attributes.publishAt)
    }))

    return {
        ...compareChapters(chapters, source, stored),
        // some series don't have a cover or a description
        ...!source.imageUrl || !source.description ? await fetchInfo(source.mangaId).catch(() => null) : null
    }
}
