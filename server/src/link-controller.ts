import { checkForDuplicate } from './duplicates'
import {
    applyLinkOperations,
    createLink,
    deleteLink,
    getLink,
    markSeen,
    parseLinkData,
    replaceLinkData
} from './link-storage'
import { getSource } from './source-storage'
import { fromAccountKey, isAccountKey, toAccountKey } from './utils/keys'

const MAX_FAILURES = 3
const FAILURE_PERIOD = 10 * 1000
// ids of sources and chapters
const MAX_ID_LENGTH = 500
const FAILURE_DELAY = Number(process.env.LINK_FAILURE_DELAY ?? 5000)

function createPayload (link: Link) {
    const { hiddenChapters, hide, sources, lastModified } = link
    const sourceIds = Array.from(new Set((sources || []).map(checkForDuplicate)))

    return {
        key: toAccountKey(link),
        hiddenChapters,
        hide,
        sources: sourceIds.map(getSource).filter(Boolean),
        lastModified
    }
}

const failures: Record<string, { count: number; last: number }> = {}

function checkPassword (link: Link, pw: string) {
    const failure = failures[link.id]
    if (failure && Date.now() - failure.last > FAILURE_PERIOD) {
        delete failures[link.id]
    }
    else if (failure?.count >= MAX_FAILURES) {
        failure.last = Date.now()
        throw new Error('Too many tries for this id.')
    }

    if (link.pw !== pw) {
        failures[link.id] = { count: (failures[link.id]?.count || 0) + 1, last: Date.now() }
        throw new Error('Bad id or pw.')
    }
}

function isValidOperation (operation: LinkOperation) {
    if (operation?.type === 'readAll') {
        return Number.isFinite(operation.until)
    }
    return ['follow', 'unfollow', 'read'].includes(operation?.type) &&
        typeof operation.id === 'string' &&
        operation.id.length <= MAX_ID_LENGTH
}

// Responds to requests with a wrong key slowly, to make guessing keys more expensive.
const handleKeyErrors = (handler) => (req, res) => {
    try {
        handler(req, res)
    }
    catch (e) {
        console.log(e.message)
        setTimeout(() => res.status(400).json({ valid: false }), FAILURE_DELAY)
    }
}

// Responds to broken data at once, it would be the same with the right key.
const withLinkData = (handler: (data: Partial<LinkData>, req, res) => void) => (req, res) => {
    const data = parseLinkData(req.body)
    if (!data) {
        return res.status(400).json({ valid: false })
    }
    handler(data, req, res)
}

const withLink = (handler: (link: Link, req, res) => void) => handleKeyErrors((req, res) => {
    const { id, pw } = fromAccountKey(req.params.key)
    const link = getLink(id)
    if (!link) {
        throw new Error('Bad id or pw.')
    }
    checkPassword(link, pw)
    if (link.deleted) {
        return res.status(404).json({ valid: false, reason: 'deleted', message: 'Not found' })
    }
    handler(link, req, res)
})

export function linksController (app) {
    app.post('/api/links', withLinkData((data, _req, res) => {
        res.status(200).json({ valid: true, payload: createPayload(createLink(data)) })
    }))

    /*
     * Applies the changes of a client and tells it what else has changed since its last sync. The payload is null, if
     * the client is up to date after applying its own changes.
     */
    app.post('/api/links/:key/sync', (req, res, next) => {
        const { key } = req.params
        if (isAccountKey(key) && !getLink(fromAccountKey(key).id)) {
            return res.status(404).json({ valid: false, reason: 'unknown' })
        }
        next()
    }, withLink((link, req, res) => {
        const { lastModified, operations } = req.body
        if (!Array.isArray(operations) || !operations.every(isValidOperation)) {
            return res.status(400).json({ valid: false, reason: 'invalid' })
        }
        const isUpToDate = lastModified === link.lastModified
        applyLinkOperations(link, operations)
        markSeen(link)

        res.status(200).json({
            valid: true,
            lastModified: link.lastModified,
            payload: isUpToDate ? null : createPayload(link)
        })
    }))

    app.put('/api/links/:key', withLinkData((data, req, res) => handleKeyErrors(() => {
        const { id, pw } = fromAccountKey(req.params.key)
        if (!getLink(id)) {
            // restores accounts which got lost on the server
            return res.status(200).json({ valid: true, payload: createPayload(createLink(data, id, pw)) })
        }
        withLink((link) => {
            replaceLinkData(link, data)
            markSeen(link)
            res.status(200).json({ valid: true, payload: createPayload(link) })
        })(req, res)
    })(req, res)))

    app.get('/api/links/:key', withLink((link, req, res) => {
        const { changedSince } = req.query
        markSeen(link)
        if (changedSince && Number(changedSince) >= link.lastModified) {
            return res.status(304).send()
        }
        res.status(200).json({ valid: true, payload: createPayload(link) })
    }))

    app.delete('/api/links/:key', withLink((link, _req, res) => {
        deleteLink(link)
        res.status(204).send()
    }))
}
