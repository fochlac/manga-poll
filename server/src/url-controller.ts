import { checkForDuplicate } from './duplicates'
import { getSource } from './source-storage'
import { getSortedUrlKeysForSource, getUrls, getUrlsSince } from './url-storage'

const DEFAULT_LIMIT = 25

export function urlController (app) {
    app.post('/api/urls/fetch', (req, res) => {
        const { sources, date, limit, requiredPerSource } = req.body || {}
        let sourceIds: string[] | undefined

        if (Array.isArray(sources)) {
            sourceIds = Array.from(new Set(sources.map(checkForDuplicate))).filter(getSource)
            // without this filter the chapters of all sources would be returned
            if (!sourceIds.length) {
                return res.status(200).json({ valid: true, payload: [] })
            }
        }

        const payload = Number(date) > 0 ? getUrlsSince(Number(date), Number(limit) || DEFAULT_LIMIT, sourceIds) : []
        if (sourceIds && Number(requiredPerSource) > 0) {
            const urls = getUrls()
            const included = new Set(payload)
            sourceIds.forEach((sourceId) => {
                getSortedUrlKeysForSource(sourceId).slice(0, Number(requiredPerSource)).forEach((key) => {
                    if (!included.has(urls[key])) {
                        payload.push(urls[key])
                    }
                })
            })
        }

        res.status(200).json({ valid: true, payload })
    })
}
