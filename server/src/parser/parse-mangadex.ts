import { getUrlKey } from '../utils/keys'
import { getHost, parseDate } from '../utils/parse'
import { compareChapters, RemoteChapter } from './compare-chapters'
import { fetchJson } from './request'
import { createEmptyListResult, createSeriesParser, getSourceInfo } from './series-parser'

const API = 'https://api.mangadex.org'
const PAGE_SIZE = 100

interface FeedEntry {
    id: string
    type: string
    attributes?: { chapter: string | null; translatedLanguage: string; publishAt: string }
}

// The complete list. The order matters: if a chapter was translated more than once, the last translation is used.
async function fetchAllEntries (source: Source): Promise<FeedEntry[]> {
    const entries: FeedEntry[] = []
    let total = 1
    for (let offset = 0; offset < total; offset += PAGE_SIZE) {
        const query = `limit=${PAGE_SIZE}${offset ? `&offset=${offset}` : ''}`
        const page = await fetchJson(`${API}/manga/${source.mangaId}/feed?${query}`)
        entries.push(...page.data)
        total = page.total
    }
    return entries.reverse()
}

// Only the newest entries, until a page contains nothing new.
async function fetchNewEntries (source: Source, isNew: (entry: FeedEntry) => boolean): Promise<FeedEntry[]> {
    const entries: FeedEntry[] = []
    let total = 1
    for (let offset = 0; offset < total; offset += PAGE_SIZE) {
        const query = `limit=${PAGE_SIZE}&offset=${offset}&translatedLanguage[]=en&order[publishAt]=desc`
        const page = await fetchJson(`${API}/manga/${source.mangaId}/feed?${query}`)
        const newEntries = page.data.filter(isNew)
        if (!newEntries.length) break
        entries.push(...newEntries)
        total = page.total
    }
    return entries
}

// Undefined, if something is missing. This must not prevent that chapters are found.
async function fetchInfo (source: Source) {
    try {
        const manga = await fetchJson(`${API}/manga/${source.mangaId}`)
        const description = manga.data?.attributes?.description?.en
        const coverId = manga.data?.relationships?.find(({ type }) => type === 'cover_art')?.id
        if (!description || !coverId) return undefined

        const cover = await fetchJson(`${API}/cover/${coverId}`)
        const fileName = cover.data?.attributes?.fileName
        return fileName && getSourceInfo(source, `https://uploads.mangadex.org/covers/${source.mangaId}/${fileName}.256.jpg`, description)
    }
    catch (e) {
        console.log(`Error fetching the description of ${source.title}: ${e?.message}`)
    }
}

const isEnglishChapter = ({ type, attributes }: FeedEntry) => type === 'chapter' && attributes?.translatedLanguage === 'en'

function createChapters (entries: FeedEntry[], host: string): RemoteChapter[] {
    const chapters = new Map<string, RemoteChapter>()
    entries.filter(isEnglishChapter).forEach(({ id, attributes: { chapter, publishAt } }) => {
        if (!chapters.has(chapter)) {
            chapters.set(chapter, {
                url: `https://mangadex.org/chapter/${id}/1`,
                chapter,
                host,
                getCreated: () => parseDate(publishAt)
            })
        }
    })
    return Array.from(chapters.values())
}

/*
 * Most runs only ask for the newest chapters, usually with a single request. This can't show that an older chapter was
 * replaced or removed, so the complete list is read regularly (readAll) and if nothing is stored yet.
 */
export const mangadex = createSeriesParser(async (source, stored, { readAll }) => {
    const host = getHost(source.url)
    const isStored = ({ attributes }: FeedEntry) => Boolean(stored[getUrlKey({ host, chapter: attributes?.chapter }, source.id)])

    if (!readAll && Object.keys(stored).length) {
        try {
            const entries = await fetchNewEntries(source, (entry) => isEnglishChapter(entry) && Boolean(entry.attributes.chapter) && !isStored(entry))
            return compareChapters(createChapters(entries, host), source, stored)
        }
        catch (e) {
            console.log(`Error reading the newest chapters of ${source.title}, reading all: ${e?.message}`)
        }
    }

    const entries = await fetchAllEntries(source)
    if (!entries.length) {
        return createEmptyListResult(source)
    }

    return {
        ...compareChapters(createChapters(entries, host), source, stored),
        sourceInfo: !source.imageUrl || !source.description ? await fetchInfo(source) : undefined
    }
})
