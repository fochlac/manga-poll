import { withLock } from './lock'
import { applyOperations } from './operations'

export function createSync (db, api) {
    // Fallback for servers without the sync endpoint: apply the operations to the current state of the account.
    async function syncLegacy ({ key, lastModified, operations }) {
        const result = await api.Link.read(key, operations.length ? undefined : lastModified)
        if (!result.valid || !operations.length || !result.payload) {
            return { ...result, lastModified: result.payload?.lastModified ?? lastModified }
        }

        const { sources, hiddenChapters, hide } = result.payload
        const account = applyOperations({ sources: sources.map(({ id }) => id), hiddenChapters, hide }, operations)
        const update = {}
        if (operations.some(({ type }) => ['follow', 'unfollow'].includes(type))) update.sources = account.sources
        if (operations.some(({ type }) => ['read', 'readAll'].includes(type))) {
            update.hiddenChapters = account.hiddenChapters
            update.hide = account.hide
        }
        const updated = await api.Link.update(key, update)
        return { ...updated, lastModified: updated.payload?.lastModified }
    }

    async function exchange (syncState) {
        const { key, lastModified, operations } = syncState
        const result = await api.Link.sync(key, { lastModified, operations })
        if (result.reason === 'unsupported') {
            return syncLegacy(syncState)
        }
        if (result.reason === 'unknown') {
            // the server lost the account, restore it from the local data
            const restored = await api.Link.update(key, await db.sync.getAccountData())
            return { ...restored, lastModified: restored.payload?.lastModified }
        }
        return result
    }

    /*
     * Sends all pending operations and stores what changed on the server. Without `force` the server is only contacted
     * if there are pending operations. Failed operations stay in the queue and are sent with the next sync.
     */
    function sync ({ force = false } = {}) {
        return withLock('sync', async () => {
            let syncState = await db.sync.read()
            while (syncState && (force || syncState.operations.length)) {
                force = false
                const { key, operations } = syncState
                const result = await exchange(syncState)

                if (result.reason === 'deleted') {
                    await db.link.remove()
                    return false
                }
                if (!result.valid) {
                    return false
                }
                await db.sync.confirm({
                    key,
                    confirmed: operations.length,
                    lastModified: result.lastModified,
                    account: result.payload
                })
                syncState = await db.sync.read()
            }
            return true
        })
    }

    async function loadChapters ({ canPrune, limit } = {}) {
        const time = Date.now()
        const { sourceIds, maxOld, hide } = await db.urls.getRefreshState()
        const urls = sourceIds.length ? await api.Urls.read(sourceIds, limit || maxOld, hide, 2) : []
        const oldIds = new Set(urls.filter(({ created }) => created < hide).map(({ id }) => id))
        const refresh = { time, sourceIds, hasMore: oldIds.size >= (limit || maxOld) }
        const prune = Boolean(await canPrune?.())
        await db.urls.import(urls, { requestedIds: sourceIds, prune, refresh })
        return refresh
    }

    /*
     * Loads the changes of the account and all chapters. Only one context does this at the same time.
     * canPrune: async function, if it returns true chapters that weren't loaded again are dropped
     * limit: number of old chapters, maxOld by default
     * hasMore: false if the server has no older chapters
     */
    function refresh (options) {
        return withLock('refresh', async () => {
            await sync({ force: true })
            return loadChapters(options)
        })
    }

    // Loads the chapters only if there are series which weren't part of the last refresh. Does nothing if popup or service
    // worker were faster.
    function loadMissing ({ force = false } = {}) {
        return withLock('refresh', async () => {
            await sync({ force })
            const { isComplete } = await db.urls.getRefreshState()
            if (!isComplete) {
                await loadChapters()
            }
        })
    }

    async function follow (rawSource) {
        const source = await api.Source.insert(rawSource)
        await db.sources.add(source)
        // the story is stored, missing chapters or a failed sync are repaired with the next refresh
        loadMissing().catch(console.error)
        return source
    }

    return {
        sync,
        refresh,
        loadMissing,
        follow,
        connect: (key) => withLock('sync', async () => {
            const { valid, payload } = await api.Link.read(key)
            if (!valid || !payload) {
                throw new Error('Invalid link-id.')
            }
            await db.link.connect(payload)
        }),
        create: () => withLock('sync', () => db.link.create(async (account) => {
            const { valid, payload } = await api.Link.insert(account)
            if (!valid) {
                throw new Error('Unable to create link.')
            }
            return payload
        }))
    }
}
