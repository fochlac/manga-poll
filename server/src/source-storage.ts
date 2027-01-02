import { customAlphabet, urlAlphabet } from 'nanoid'
import { deleteSourcesFromLinks, markLinksWithSourceChanged } from './link-storage'
import { createWrite, getDbPath, readFile } from './utils/db'
import { isPublicUrl } from './utils/network'
import { normalizeAsuraMangaId, normalizeAsuraUrl } from './utils/parse'

declare global {
    interface Source {
        id: string
        title: string
        type: string
        url: string
        created: number
        mangaId: string
        description?: string
        imageUrl?: string
    }
}

// Updates come from the scraper, which would find them again after a crash. New and removed sources are written faster,
// because accounts refer to them.
const UPDATE_DELAY = 20 * 1000

const nanoid = customAlphabet(urlAlphabet, 10)
const sourcesPath = getDbPath('sources.json')
const writeSources = createWrite(sourcesPath)

const sources: Record<string, Source> = readFile<Source>(
    sourcesPath,
    (sources) => {
        let modified = false
        const deletionList = []
        Object.keys(sources).forEach((key) => {
            if (sources[key].url?.includes('reaperscans.com')) {
                delete sources[key]
                deletionList.push(key)
                modified = true
            }
            if (sources[key] && sources[key].type === 'asura') {
                const normalizedUrl = normalizeAsuraUrl(sources[key].url)
                const normalizedMangaId = normalizeAsuraMangaId(sources[key].mangaId)

                if (sources[key].url !== normalizedUrl || sources[key].mangaId !== normalizedMangaId) {
                    sources[key].url = normalizedUrl
                    sources[key].mangaId = normalizedMangaId
                    modified = true
                }
            }
        })
        setTimeout(() => {
            if (deletionList.length) {
                console.log(`Removed ${deletionList.length} sources with reaperscans.com URLs.`)
                deleteSourcesFromLinks(deletionList)
            }
        }, 1000)

        return modified
    },
    writeSources
)

export const getSources = () => sources

export const getSource = (id: string): Source | undefined =>
    Object.prototype.hasOwnProperty.call(sources, id) ? sources[id] : undefined

// Id of the first source for each address, created with the first search after a change.
let sourceIndex: Map<string, string> | null = null
const getIndexKey = (url: string, mangaId: string) => `${url}\n${mangaId}`

export function findSource (url: string, mangaId: string): Source | undefined {
    if (!sourceIndex) {
        sourceIndex = new Map()
        Object.values(sources).forEach(({ id, url, mangaId }) => {
            const key = getIndexKey(url, mangaId)
            if (!sourceIndex.has(key)) {
                sourceIndex.set(key, id)
            }
        })
    }
    return sources[sourceIndex.get(getIndexKey(url, mangaId))]
}

function save (delay?: number) {
    sourceIndex = null
    writeSources(sources, delay)
    triggerSourceChangeCallbacks()
}

export async function addSource (title: string, url: string, mangaId: string, type: string, imageUrl = '', description = ''): Promise<Source> {
    if (type === 'asura') {
        url = normalizeAsuraUrl(url)
        mangaId = normalizeAsuraMangaId(mangaId)
    }
    const entry = {
        title,
        url,
        imageUrl,
        description,
        id: nanoid(),
        created: Date.now(),
        mangaId,
        type
    }
    sources[entry.id] = entry
    save()
    return entry
}

export async function updateSource (id: string, { title, url, mangaId, imageUrl, description }: Partial<Source>): Promise<Source> {
    const entry = getSource(id)
    if (!entry) {
        throw new Error(`Cannot update. Source with ${id} doesn't exist.`)
    }
    if (entry.type === 'asura') {
        url = normalizeAsuraUrl(url)
        mangaId = normalizeAsuraMangaId(mangaId)
    }
    if (url !== entry.url && !isPublicUrl(url)) {
        console.log(`Ignored invalid address "${url}" for source ${id}.`)
        url = entry.url
    }
    const changes = {
        title: title ?? entry.title,
        url,
        mangaId: mangaId ?? entry.mangaId,
        imageUrl: imageUrl || entry.imageUrl,
        description: description || entry.description
    }
    if (Object.keys(changes).some((key) => changes[key] !== entry[key])) {
        Object.assign(entry, changes)
        markLinksWithSourceChanged(id)
        save(UPDATE_DELAY)
    }
    return entry
}

export function removeSource (id: string) {
    if (!getSource(id)) {
        throw new Error(`Cannot delete. Source with ${id} doesn't exist.`)
    }
    delete sources[id]
    save()
    return true
}

const callbacks = []

export function registerSourceChangeCallback (cb) {
    callbacks.push(cb)
}

function triggerSourceChangeCallbacks () {
    try {
        callbacks.forEach((fn) => typeof fn === 'function' && fn())
    }
    catch (e) {
        console.error(e)
    }
}
