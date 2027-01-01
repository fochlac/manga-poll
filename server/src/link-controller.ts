import { checkForDuplicate } from './duplicates'
import {
    applyLinkOperations,
    createLink,
    deleteLink,
    getLink,
    markSeen,
    replaceLinkData
} from './link-storage'
import { getSources } from './source-storage'

const MAX_FAILURES = 3
const FAILURE_PERIOD = 10 * 1000
const FAILURE_DELAY = Number(process.env.LINK_FAILURE_DELAY ?? 5000)

function toKey ({ id, pw }: Link) {
    return `${pw.slice(0, 2)}${id.slice(0, 5)}${pw[2]}${id.slice(5)}${pw.slice(3)}`
}

function fromKey (key: string) {
    if (!/^\d{15}$/.test(key)) {
        throw new Error('Invalid key.')
    }
    return {
        id: `${key.slice(2, 7)}${key.slice(8, 13)}`,
        pw: `${key.slice(0, 2)}${key[7]}${key.slice(13)}`
    }
}

function createPayload (link: Link) {
    const { hiddenChapters, hide, sources, lastModified } = link
    const sourceMap = getSources()
    const sourceIds = Array.from(new Set((sources || []).map(checkForDuplicate)))

    return {
        key: toKey(link),
        hiddenChapters,
        hide,
        sources: sourceIds.map((id) => sourceMap[id]).filter((source) => !!source),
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
    return ['follow', 'unfollow', 'read'].includes(operation?.type) && typeof operation.id === 'string'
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

const withLink = (handler: (link: Link, req, res) => void) => handleKeyErrors((req, res) => {
    const { id, pw } = fromKey(req.params.key)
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
    app.post('/api/links', (req, res) => {
        res.status(200).json({ valid: true, payload: createPayload(createLink(req.body)) })
    })

    /*
     * Applies the changes of a client and tells it what else has changed since its last sync. The payload is null, if
     * the client is up to date after applying its own changes.
     */
    app.post('/api/links/:key/sync', (req, res, next) => {
        const { id } = /^\d{15}$/.test(req.params.key) ? fromKey(req.params.key) : { id: null }
        if (id && !getLink(id)) {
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

    app.put('/api/links/:key', handleKeyErrors((req, res) => {
        const { id, pw } = fromKey(req.params.key)
        if (!getLink(id)) {
            // restores accounts which got lost on the server
            return res.status(200).json({ valid: true, payload: createPayload(createLink(req.body, id, pw)) })
        }
        withLink((link) => {
            replaceLinkData(link, req.body)
            markSeen(link)
            res.status(200).json({ valid: true, payload: createPayload(link) })
        })(req, res)
    }))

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
