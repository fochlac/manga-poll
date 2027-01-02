// What the main process needs to know about the parsers. The parsers themselves are only loaded by the worker.
import { normalizeAsuraMangaId, normalizeAsuraUrl } from './utils/parse'

export { checkSourceType } from './parser/types'
export { headers } from './utils/fetch'

export function createSource (
    type: string,
    mangaId: string,
    title: string,
    url: string,
    imageUrl?: string,
    description?: string
) {
    const missingFields = Object.entries({ title, url, mangaId, type })
        .filter(([, value]) => !value)
        .map(([name]) => name)
    if (missingFields.length) {
        throw Error(`Parsing source failed - following fields are empty ${missingFields.join(', ')}.`)
    }
    if (type === 'asura') {
        url = normalizeAsuraUrl(url)
        mangaId = normalizeAsuraMangaId(mangaId)
    }
    return {
        type,
        mangaId,
        title,
        url,
        imageUrl,
        description
    }
}
