import { checkForDuplicate } from './duplicates'
import { getChapters, getUrlsSince } from './url-storage'

const DEFAULT_LIMIT = 25

export function urlController (app) {
    app.post('/api/urls/fetch', (req, res) => {
        const { sources, date, limit, requiredPerSource } = req.body
        const sourceIds: string[] = Array.from(new Set((sources || []).map(checkForDuplicate)))
        const chapters = Number(date) > 0 ? getUrlsSince(Number(date), Number(limit) || DEFAULT_LIMIT, sourceIds) : []
        const required = sourceIds.flatMap((id) => getChapters(id).slice(0, Number(requiredPerSource) || 0))

        res.status(200).json({ valid: true, payload: Array.from(new Set(chapters.concat(required))) })
    })
}
