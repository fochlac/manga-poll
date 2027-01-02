import { gzipSync } from 'zlib'
import { checkSourceType } from './parser/types'
import { fetchSource } from './scheduler'
import { getHosts, updateHosts } from './stats'
import {
    addSource,
    findSource,
    getSource,
    getSources,
    registerSourceChangeCallback,
    removeSource,
    updateSource
} from './source-storage'
import { deleteUrlBySource } from './url-storage'
import { deleteSourcesFromLinks, markLinksWithSourceChanged } from './link-storage'
import { adminUrl } from './utils/authentication'
import { checkForDuplicate } from './duplicates'
import { isPublicUrl } from './utils/network'
import { normalizeAsuraMangaId, normalizeAsuraUrl } from './utils/parse'

const MAX_TEXT_LENGTH = 1000

function normalizeIncomingSource<T extends Partial<Source>> (rawSource: T): T {
    if (rawSource?.type !== 'asura') {
        return rawSource
    }

    return {
        ...rawSource,
        url: normalizeAsuraUrl(rawSource.url),
        mangaId: normalizeAsuraMangaId(rawSource.mangaId)
    }
}

const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= MAX_TEXT_LENGTH

function checkSourceData ({ title, url, mangaId }: Partial<Source>) {
    if (!isText(title) || !isText(typeof mangaId === 'number' ? String(mangaId) : mangaId)) {
        throw new Error('Title or id of the series are missing or too long.')
    }
    if (!isPublicUrl(url)) {
        throw new Error('The address of the series is missing or not allowed.')
    }
}

async function createSourceIfNeeded (rawSource) {
    const source = normalizeIncomingSource(rawSource)
    const { title, url, mangaId, type } = source
    checkSourceData(source)
    if (!checkSourceType(type)) {
        throw new Error(`Source type "${type}" is not supported.`)
    }
    const existing = findSource(url, mangaId)
    if (existing) {
        return existing
    }
    const entry = await addSource(title, url, mangaId, type)
    try {
        await fetchSource(entry, true)
    }
    catch (e) {
        // it might have been deleted in the meantime
        if (getSource(entry.id)) {
            removeSource(entry.id)
        }
        throw new Error(`Error fetching urls for new source ${title}: ${e?.message}`)
    }
    updateHosts()
    return entry
}

const shorten = (value: unknown) => JSON.stringify(value)?.slice(0, 1000)

export function sourceController (app) {
    app.post(['/api/sources', '/api/sources/:id/upload'], async (req, res) => {
        try {
            res.status(200).json({ valid: true, payload: await createSourceIfNeeded(req.body) })
        }
        catch (err) {
            console.log('Unexpected Error while creating source:', err?.message, shorten(req.body))
            res.status(500).json({ valid: false })
        }
    })

    app.post('/api/sources/bulkMatch', (req, res) => {
        try {
            if (!Array.isArray(req.body?.sources)) {
                return res.status(400).json({ valid: false })
            }
            const sources: Source[] = []
            let hasChanges = false
            req.body.sources.map(normalizeIncomingSource).forEach(({ id, url, mangaId }: Source) => {
                const currentId = checkForDuplicate(id)
                const source = getSource(currentId) || url && mangaId && findSource(url, mangaId)
                hasChanges = hasChanges || !source || source.id !== id
                if (source) {
                    sources.push(source)
                }
                else {
                    console.log('Error matching source entry:', shorten({ id, url, mangaId }))
                }
            })

            res.status(200).json({ valid: true, payload: { sources, hasChanges } })
        }
        catch (err) {
            console.log('Unexpected Error while matching sources:', err?.message, shorten(req.body))
            res.status(500).json({ valid: false })
        }
    })

    app.put('/api/sources/:id', adminUrl, async (req, res) => {
        const { id } = req.params
        try {
            const source = getSource(id)
            if (!source) {
                return res.status(400).send({ valid: false, payload: 'Bad Request' })
            }
            console.log(`Editing source with id "${id}": ${JSON.stringify(source)}`)
            const { title, url } = req.body || {}
            checkSourceData({ title, url, mangaId: source.mangaId })
            const changedSource = await updateSource(id, { title, url, mangaId: source.mangaId })
            await fetchSource(changedSource, true)
            markLinksWithSourceChanged(id)

            res.status(200).json({ valid: true, payload: changedSource })
        }
        catch (e) {
            console.log('Unexpected Error while updating source:', e)
            res.status(500).send({ valid: false, payload: 'Internal Server Error' })
        }
    })

    app.delete('/api/sources/:id', adminUrl, (req, res) => {
        const { id } = req.params
        try {
            const source = getSource(id)
            if (!source) {
                console.log(`Cannot delete source with id "${id}": Doesn't exist.`)
                return res.status(400).send({ valid: false, payload: 'Bad Request' })
            }
            console.log(`Deleting source with id "${id}": ${JSON.stringify(source)}`)
            const success = removeSource(id)
            deleteUrlBySource(id)
            deleteSourcesFromLinks([id])
            updateHosts()
            res.status(200).json({ valid: success, payload: id })
        }
        catch (e) {
            console.log('Unexpected Error while deleting source:', e)
            res.status(500).send({ valid: false, payload: 'Internal Server Error' })
        }
    })

    // the list is large but rarely changes
    let compressedSources: Buffer | null = null
    registerSourceChangeCallback(() => {
        compressedSources = null
    })
    app.get('/api/sources', (req, res) => {
        res.vary('Accept-Encoding')
        if (!req.acceptsEncodings('gzip')) {
            return res.status(200).json({ valid: true, payload: Object.values(getSources()) })
        }
        compressedSources = compressedSources || gzipSync(JSON.stringify({ valid: true, payload: Object.values(getSources()) }))
        res.set({ 'Content-Encoding': 'gzip', 'Content-Type': 'application/json; charset=utf-8' })
        res.status(200).send(compressedSources)
    })

    app.get('/api/sources/hosts', (_req, res) => {
        res.status(200).json({ valid: true, payload: getHosts() })
    })
}
