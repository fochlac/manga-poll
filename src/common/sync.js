import { withLock } from './lock'

const MAX_OLD = 150

export function createSync (db, api) {
    /*
     * Sends all pending operations and stores what changed on the server. Without `force` the server is only contacted
     * if there are pending operations. Failed operations stay in the queue and are sent with the next sync.
     */
    const sync = ({ force } = {}) => withLock('sync', async () => {
        const syncState = await db.sync.read()
        if (!syncState || !force && !syncState.operations.length) return

        const { key, operations } = syncState
        const result = await api.Link.sync(key, { lastModified: syncState.lastModified, operations })
        if (result.reason === 'deleted') {
            return db.link.remove()
        }
        let { payload: account, lastModified } = result
        if (result.reason === 'unknown') {
            // the server lost the account, restore it from the local data
            account = await api.Link.update(key, await db.sync.getAccountData())
            lastModified = account.lastModified
        }
        else if (!result.valid) {
            throw new Error('The server has rejected the changes of the account.')
        }
        await db.sync.confirm({ key, confirmed: operations.length, lastModified, account })
    })

    /*
     * Loads the changes of the account and all chapters.
     * prune: drops chapters that weren't loaded again, limit: number of old chapters
     * Returns false if the server has no older chapters.
     */
    async function refresh ({ prune = false, limit = MAX_OLD } = {}) {
        await sync({ force: true }).catch(console.error)
        const sourceIds = (await db.sources.read()).map(({ id }) => id)
        const hide = await db.urls.getHide()
        const urls = await api.Urls.read(sourceIds, limit, hide, 2)
        await db.urls.import(urls, { requestedIds: sourceIds, prune })
        return urls.filter(({ created }) => created < hide).length >= limit
    }

    async function follow (source) {
        await db.sources.add(await api.Source.insert(source))
        // the story is stored, missing chapters or a failed sync are repaired with the next refresh
        refresh().catch(console.error)
    }

    return { sync, refresh, follow }
}
