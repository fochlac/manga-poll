import { createWrite, getDbPath, readFile } from './utils/db'
import { getUrlKey } from './utils/keys'
import { getHost, isAsuraHost, normalizeAsuraChapter, normalizeAsuraUrl } from './utils/parse'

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

const ASURA_ADDRESS = /asura\.gg|nacm\.xyz|asuratoon\.com|asuracomics\.gg|asuracomic\.net|asurascans\.com/

const PERIOD = 7 * 24 * 60 * 60 * 1000

const urlsPath = getDbPath('urls.json')
// The file is large, but clients already know the new chapters. After a crash the scraper would find lost ones again with
// an older date, and "read all" would hide them.
const writeUrls = createWrite(urlsPath, 2 * 1000)
const urls = readFile<Url>(urlsPath, migrateUrls, writeUrls)
// ids of the chapters of each source, newest first
const sourceIdMap = createSourceIdMap()

function isValidUrl (key: string, { chapter }: Url) {
    return !/[._-]$/.test(key) && /^\d[\d.-]*(\s\(Vol.\s\d+\))?$/.test(String(chapter))
}

// address, host and number of a chapter with an outdated address
function getCurrentAddress (key: string, url: Url): Pick<Url, 'url' | 'host' | 'chapter'> {
    if (key.includes('realmscans.xyz')) {
        const address = String(url.url).replace('realmscans.xyz', 'realmscans.to')
        return { url: address, host: getHost(address), chapter: url.chapter }
    }
    if (isAsuraHost(url.host) || ASURA_ADDRESS.test(key) || ASURA_ADDRESS.test(url.url || '')) {
        const address = normalizeAsuraUrl(url.url)
        return { url: address, host: getHost(address || ''), chapter: normalizeAsuraChapter(address, url.chapter) }
    }
    return url
}

function migrateUrls (urls: Record<string, Url>) {
    let modified = false
    const remove = (key: string) => {
        delete urls[key]
        modified = true
    }

    Object.keys(urls).forEach((key) => {
        const url = urls[key]
        if (!url) {
            return remove(key)
        }
        const address = getCurrentAddress(key, url)
        const newKey = address === url ? key : getUrlKey(address, url.sourceId)
        if (newKey !== key) {
            remove(key)
            urls[newKey] = urls[newKey] || url
        }
        if (url.url !== address.url || url.host !== address.host || url.chapter !== address.chapter || url.id !== newKey) {
            Object.assign(url, { url: address.url, host: address.host, chapter: address.chapter, id: newKey })
            modified = true
        }
    })

    const addresses = new Set<string>()
    Object.keys(urls).forEach((key) => {
        const url = urls[key]
        if (!isValidUrl(key, url) || addresses.has(url.url)) {
            return remove(key)
        }
        addresses.add(url.url)
    })
    return modified
}

function createSourceIdMap () {
    const map = new Map<string, string[]>()
    // the parsed file contains a copy of these texts for each chapter
    const texts = new Map<string, string>()
    const share = (text: string) => texts.get(text) ?? (texts.set(text, text), text)

    Object.keys(urls).forEach((key) => {
        const url = urls[key]
        url.id = key
        url.title = share(url.title)
        url.host = share(url.host)
        url.sourceId = share(url.sourceId)
        const keys = map.get(url.sourceId)
        keys ? keys.push(key) : map.set(url.sourceId, [key])
    })
    map.forEach((keys) => keys.sort((key1, key2) => compareUrls(urls[key1], urls[key2])))
    return map
}

// newest first, chapters found at the same time are sorted by their number
function compareUrls (url1: Url, url2: Url) {
    return url2.created - url1.created ||
        parseFloat(url2.chapter) - parseFloat(url1.chapter) ||
        String(url2.chapter).localeCompare(String(url1.chapter), undefined, { numeric: true })
}

function addToSourceIdMap (url: Url) {
    const keys = sourceIdMap.get(url.sourceId) || []
    const index = keys.findIndex((key) => compareUrls(url, urls[key]) < 0)
    keys.splice(index === -1 ? keys.length : index, 0, url.id)
    sourceIdMap.set(url.sourceId, keys)
}

export function updateUrl (source: Source, newUrl: Partial<Url>): Url | undefined {
    const stored = urls[getUrlKey(newUrl, source.id)]
    // the source might have been deleted while it was scraped
    if (!stored) return

    const { url, chapter, host, lockedUntil = stored.lockedUntil } = newUrl
    if (stored.url !== url || stored.chapter !== chapter || stored.host !== host || stored.lockedUntil !== lockedUntil) {
        Object.assign(stored, { url, chapter, host }, lockedUntil !== undefined && { lockedUntil })
        writeUrls(urls)
    }
    return stored
}

export function addUrl (source: Source, isNew = false) {
    return (newEntry: Url) => {
        const id = getUrlKey(newEntry, source.id)
        if (urls[id]) {
            // found by two runs at the same time, the date must not change anymore
            return updateUrl(source, { ...newEntry, chapter: String(newEntry.chapter) })
        }
        const entry: Url = {
            url: newEntry.url,
            id,
            created: !isNew ? Date.now() : newEntry.created,
            chapter: String(newEntry.chapter),
            host: newEntry.host,
            title: source.title,
            sourceId: source.id
        }
        if (newEntry.lockedUntil) {
            entry.lockedUntil = newEntry.lockedUntil
        }
        urls[id] = entry
        addToSourceIdMap(entry)
        writeUrls(urls)
        return entry
    }
}

export function getUrls () {
    return urls
}

export const getSortedUrlKeysForSource = (sourceId: string): string[] => sourceIdMap.get(sourceId) || []

export const hasChapters = (sourceId: string): boolean => getSortedUrlKeysForSource(sourceId).length > 0

// all stored chapters of the passed sources, for the scraper
export function getUrlsOfSources (sourceIds: string[]): Record<string, Url> {
    const result: Record<string, Url> = {}
    sourceIds.forEach((sourceId) => getSortedUrlKeysForSource(sourceId).forEach((key) => {
        result[key] = urls[key]
    }))
    return result
}

/*
 * All chapters since `date` and up to `limit` older ones, newest first. Without `sourceIds` the chapters of all sources
 * are used.
 */
export function getUrlsSince (date: number, limit: number, sourceIds: string[] = Array.from(sourceIdMap.keys())): Url[] {
    const lists = sourceIds.map((sourceId) => ({ keys: getSortedUrlKeysForSource(sourceId), index: 0 }))
    // moves through the lists of all sources, each call continues where the previous one stopped
    const takeUntil = (minCreated: number) => {
        const result: Url[] = []
        lists.forEach((list) => {
            while (list.index < list.keys.length && !(urls[list.keys[list.index]].created < minCreated)) {
                result.push(urls[list.keys[list.index++]])
            }
        })
        return result.sort(compareUrls)
    }

    const newer = takeUntil(date)
    let older: Url[] = []
    // most sources have far more old chapters than necessary, so only look at the next older period
    for (let period = PERIOD; older.length < limit && lists.some(({ keys, index }) => index < keys.length); period *= 2) {
        older = older.concat(takeUntil(date - period > 0 ? date - period : -Infinity))
    }
    return newer.concat(older.slice(0, limit))
}

export function deleteUrlBySource (sourceId: string) {
    const keys = getSortedUrlKeysForSource(sourceId)
    if (!keys.length) return

    keys.forEach((key) => delete urls[key])
    sourceIdMap.delete(sourceId)
    writeUrls(urls)
}
