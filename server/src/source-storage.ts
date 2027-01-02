import { customAlphabet, urlAlphabet } from 'nanoid'
import { markLinksWithSourceChanged } from './link-storage'
import { openFile } from './utils/db'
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

const nanoid = customAlphabet(urlAlphabet, 10)
const [sources, save] = openFile<Source>('sources.json')

export const getSources = () => sources

export const getSource = (id: string): Source | undefined => sources[id]

export const findSource = (url: string, mangaId: string): Source | undefined =>
    Object.values(sources).find((source) => source.url === url && String(source.mangaId) === String(mangaId))

export function normalizeSource<T extends Partial<Source>> (source: T): T {
    return source.type !== 'asura' ? source : {
        ...source,
        url: normalizeAsuraUrl(source.url),
        mangaId: normalizeAsuraMangaId(source.mangaId)
    }
}

export function addSource ({ title, url, mangaId, type }: Pick<Source, 'title' | 'url' | 'mangaId' | 'type'>): Source {
    const id = nanoid()
    sources[id] = { title, url, imageUrl: '', description: '', id, created: Date.now(), mangaId, type }
    save()
    return sources[id]
}

export async function updateSource (id: string, values: Partial<Source>): Promise<Source> {
    const source = getSource(id)
    if (!source) {
        throw new Error(`Cannot update. Source with ${id} doesn't exist.`)
    }
    const { title, url, mangaId, imageUrl, description } = normalizeSource({ ...source, ...values })
    if (url !== source.url && !isPublicUrl(url)) {
        throw new Error(`Cannot update. The address "${url}" isn't allowed.`)
    }
    const changes = {
        title,
        url,
        mangaId,
        imageUrl: imageUrl || source.imageUrl,
        description: description || source.description
    }
    // otherwise clients would load their account again after each run
    if (Object.keys(changes).every((key) => changes[key] === source[key])) return source

    Object.assign(source, changes)
    markLinksWithSourceChanged(id)
    save()
    return source
}

export function removeSource (id: string) {
    delete sources[id]
    save()
}
