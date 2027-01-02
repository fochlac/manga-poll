import { getUrlKey } from '../utils/keys'
import { getHost } from '../utils/parse'
import { ChapterResult, StoredChapters } from './types'

// lockedUntil of chapters that have to be bought and become free at an unknown time, the last valid date. Clients use it too.
export const PAID = 8.64e15

export interface RemoteChapter {
    url: string
    chapter: string
    created: number
    // 0: not locked, undefined: the parser doesn't know it
    lockedUntil?: number
}

const VALID_CHAPTER = /^[\d.-]+(\s\(Vol.\s\d+\))?$/

// Finds the new and changed chapters of a page. If a page contains the same chapter twice, the last one is used.
export function compareChapters (chapters: RemoteChapter[], source: Source, storedChapters: StoredChapters) {
    const host = getHost(source.url)
    const result: ChapterResult = { sourceId: source.id, urls: [], oldUrls: [], warnings: [] }
    const unique = new Map(chapters.map((chapter) => [getUrlKey({ host, chapter: chapter.chapter }, source.id), { ...chapter, host }]))

    unique.forEach((chapter, key) => {
        const { url, lockedUntil } = chapter
        const stored = storedChapters[key]
        if (!/^https?:/.test(url) || !VALID_CHAPTER.test(chapter.chapter)) {
            result.warnings.push([key, `Invalid url found for ${source.title}: ${JSON.stringify(chapter)}`])
        }
        else if (!stored) {
            result.urls.push(chapter)
        }
        else if (stored.url !== url || lockedUntil !== undefined && lockedUntil !== (stored.lockedUntil || 0)) {
            result.oldUrls.push(chapter)
        }
    })
    return result
}
