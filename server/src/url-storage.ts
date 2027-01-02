import { PAID } from './parser/compare-chapters'
import { openFile } from './utils/db'
import { getUrlKey } from './utils/keys'

declare global {
    interface Url {
        id: string
        title: string
        url: string
        chapter: string
        host: string
        created: number
        sourceId: string
        // end of the early access for paying users
        lockedUntil?: number
    }
}

// writing 50 MB blocks the server, and during a run new chapters arrive all the time
const [urls, save] = openFile<Url>('urls.json', 60 * 1000)
const chaptersBySource = new Map<string, Url[]>()

Object.values(urls).forEach(addToSource)
chaptersBySource.forEach((chapters) => chapters.sort(compareUrls))

// newest first, chapters found at the same time are sorted by their number
function compareUrls (url1: Url, url2: Url) {
    return url2.created - url1.created || parseFloat(url2.chapter) - parseFloat(url1.chapter)
}

function addToSource (url: Url) {
    if (!chaptersBySource.has(url.sourceId)) {
        chaptersBySource.set(url.sourceId, [])
    }
    chaptersBySource.get(url.sourceId).push(url)
}

// newest first
export const getChapters = (sourceId: string): Url[] => chaptersBySource.get(sourceId) || []

export const hasChapters = (sourceId: string): boolean => chaptersBySource.has(sourceId)

export function getUrls () {
    return urls
}

export function updateUrl (source: Source, { url, chapter, host, lockedUntil }: Partial<Url>) {
    const stored = urls[getUrlKey({ chapter, host }, source.id)]
    // the source might have been deleted while it was scraped
    if (!stored) return

    if (stored.lockedUntil === PAID && lockedUntil === 0) {
        // new for everyone who waits for the free chapters
        stored.created = Date.now()
        getChapters(source.id).sort(compareUrls)
    }
    Object.assign(stored, { url, chapter, host }, lockedUntil !== undefined && { lockedUntil })
    save()
}

export function addUrl (source: Source, isNew = false) {
    return ({ url, chapter, host, created, lockedUntil }: Url) => {
        const id = getUrlKey({ chapter, host }, source.id)
        // found by two runs at the same time, the date must not change anymore
        if (urls[id]) return

        urls[id] = {
            url,
            id,
            created: isNew ? created : Date.now(),
            chapter: String(chapter),
            host,
            title: source.title,
            sourceId: source.id,
            ...(lockedUntil && { lockedUntil })
        }
        addToSource(urls[id])
        getChapters(source.id).sort(compareUrls)
        save()
    }
}

// all stored chapters of the passed sources, for the scraper
export const getUrlsOfSources = (sourceIds: string[]): Record<string, Url> =>
    Object.fromEntries(sourceIds.flatMap(getChapters).map((url) => [url.id, url]))

// All chapters since `date` and up to `limit` older ones, newest first.
export function getUrlsSince (date: number, limit: number, sourceIds: string[]): Url[] {
    const addOlder = (chapters: Url[]) => {
        const newerCount = chapters.findIndex(({ created }) => created < date)
        return newerCount === -1 ? chapters : chapters.slice(0, newerCount + limit)
    }
    return addOlder(sourceIds.flatMap((sourceId) => addOlder(getChapters(sourceId))).sort(compareUrls))
}

export function deleteUrlBySource (sourceId: string) {
    getChapters(sourceId).forEach(({ id }) => delete urls[id])
    chaptersBySource.delete(sourceId)
    save()
}
