import { checkSourceType } from './parser/types'
import { fetchSource } from './scheduler'
import { getHosts } from './stats'
import { addSource, findSource, getSource, getSources, normalizeSource, removeSource, updateSource } from './source-storage'
import { deleteUrlBySource } from './url-storage'
import { deleteSourceFromLinks } from './link-storage'
import { adminUrl } from './utils/authentication'
import { checkForDuplicate } from './duplicates'
import { isPublicUrl } from './utils/network'

// the title is copied to each chapter
const MAX_TEXT_LENGTH = 1000

const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= MAX_TEXT_LENGTH

function checkSourceData ({ title, url, mangaId }: Partial<Source>) {
    if (!isText(title) || !isText(typeof mangaId === 'number' ? String(mangaId) : mangaId)) {
        throw new Error('Title or id of the series are missing or too long.')
    }
    if (!isPublicUrl(url)) {
        throw new Error('The address of the series is missing or not allowed.')
    }
}

async function createSourceIfNeeded (rawSource): Promise<Source> {
    const source = normalizeSource(rawSource)
    checkSourceData(source)
    if (!checkSourceType(source.type)) {
        throw new Error(`Source type "${source.type}" is not supported.`)
    }
    const existing = findSource(source.url, source.mangaId)
    if (existing) {
        return existing
    }
    const entry = addSource(source)
    try {
        await fetchSource(entry, true)
    }
    catch (e) {
        removeSource(entry.id)
        throw e
    }
    return entry
}

export function sourceController (app) {
    app.post(['/api/sources', '/api/sources/:id/upload'], async (req, res) => {
        try {
            res.status(200).json({ valid: true, payload: await createSourceIfNeeded(req.body) })
        }
        catch (err) {
            console.log('Unexpected Error while creating source:', err?.message, req.body)
            res.status(500).json({ valid: false })
        }
    })

    // used by released versions of the extension
    app.post('/api/sources/bulkMatch', (req, res) => {
        if (!Array.isArray(req.body.sources)) {
            return res.status(400).json({ valid: false })
        }
        const matches: (Source | undefined)[] = req.body.sources.map(normalizeSource).map(({ id, url, mangaId }: Source) =>
            getSource(checkForDuplicate(id)) || findSource(url, mangaId)
        )
        const hasChanges = matches.some((source, index) => source?.id !== req.body.sources[index].id)
        res.status(200).json({ valid: true, payload: { sources: matches.filter(Boolean), hasChanges } })
    })

    app.put('/api/sources/:id', adminUrl, async (req, res) => {
        const source = getSource(req.params.id)
        if (!source) {
            return res.status(400).send({ valid: false, payload: 'Bad Request' })
        }
        try {
            console.log('Editing source:', source)
            const { title, url } = req.body
            checkSourceData({ title, url, mangaId: source.mangaId })
            await updateSource(source.id, { title, url })
            await fetchSource(source, true)
            res.status(200).json({ valid: true, payload: source })
        }
        catch (e) {
            console.log('Unexpected Error while updating source:', e)
            res.status(500).send({ valid: false, payload: 'Internal Server Error' })
        }
    })

    app.delete('/api/sources/:id', adminUrl, (req, res) => {
        const { id } = req.params
        if (!getSource(id)) {
            return res.status(400).send({ valid: false, payload: 'Bad Request' })
        }
        console.log('Deleting source:', getSource(id))
        removeSource(id)
        deleteUrlBySource(id)
        deleteSourceFromLinks(id)
        res.status(200).json({ valid: true, payload: id })
    })

    app.get('/api/sources', (_req, res) => {
        res.status(200).json({ valid: true, payload: Object.values(getSources()) })
    })

    app.get('/api/sources/hosts', (_req, res) => {
        res.status(200).json({ valid: true, payload: getHosts() })
    })
}
