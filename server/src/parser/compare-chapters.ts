import { getUrlKey } from '../utils/keys'
import { ChapterResult, StoredChapters } from './types'

export interface RemoteChapter {
    url: string
    chapter: string
    host: string
    // 0: not locked, undefined: the parser doesn't know it
    lockedUntil?: number
    // only called for new chapters, because most of them are already known and reading dates is slow
    getCreated: () => number
}

const VALID_CHAPTER = /^[\d.-]+(\s\(Vol.\s\d+\))?$/

function hasLockChanged (stored: Url, chapter: Partial<Url>) {
    const isLocked = ({ lockedUntil }: Partial<Url>) => lockedUntil > Date.now()

    return chapter.lockedUntil !== undefined && chapter.lockedUntil !== stored.lockedUntil && (isLocked(chapter) || isLocked(stored))
}

// Finds the new and changed chapters of a page. If a page contains the same chapter twice, the last one is used.
export function compareChapters (
    chapters: RemoteChapter[],
    source: Source,
    storedChapters: StoredChapters,
    isValidUrl: (url: string) => boolean = () => true
): Required<Pick<ChapterResult, 'urls' | 'oldUrls' | 'warnings'>> {
    const valid = new Map<string, RemoteChapter>()
    const invalid = new Map<string, string>()

    chapters.forEach((chapter) => {
        const key = getUrlKey(chapter, source.id)
        if (chapter.url && isValidUrl(chapter.url) && VALID_CHAPTER.test(String(chapter.chapter)) && chapter.host) {
            valid.set(key, chapter)
        }
        else {
            invalid.set(`Invalid url found for ${source.title}: ${JSON.stringify(chapter)}`, key)
        }
    })

    const urls: Partial<Url>[] = []
    const oldUrls: Partial<Url>[] = []
    valid.forEach(({ getCreated, ...chapter }, key) => {
        const stored = storedChapters[key]
        if (!stored) {
            urls.push({ ...chapter, created: getCreated() })
        }
        else if (stored.url !== chapter.url || !stored.chapter || hasLockChanged(stored, chapter)) {
            oldUrls.push(chapter)
        }
    })

    return { urls, oldUrls, warnings: Array.from(invalid, ([message, key]) => [key, message, -1]) }
}
