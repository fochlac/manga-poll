import { normalizeHidden, normalizeSource, normalizeUrl, sortUrls } from './chapters'
import { withLock } from './lock'
import { applyOperations, follow, markAllRead, markRead, unfollow } from './operations'
import { randomId } from './utils'

const SYNC = 'sync'
const LOCAL = 'local'

const createAnonymousId = () => `anon_${randomId()}`

/*
 * Storage layout
 * sync:  link { key }, uid, hide (chapters created before this timestamp are read)
 * local: sources, urls (JSON, much faster than an array), hidden { [chapterId]: true }, localSettings (JSON),
 *        syncState { key, lastModified, operations } - what this client knows about the linked account and which local
 *        changes the server hasn't confirmed yet. Must stay local: the sync area is shared between browsers, the
 *        sources are not.
 */
export function createDB (storage) {
    const { write, remove } = storage

    // Version 2.1 and older split the read chapters into several keys
    async function migrate (hidden, hiddenRegistry) {
        const registry = JSON.parse(hiddenRegistry)
        const names = registry?.list || registry || ['hiddenChapters']
        const { sources, urls: text, ...stores } = await storage.read(LOCAL, {
            sources: [], urls: '[]', ...Object.fromEntries(names.map((name) => [name, '{}']))
        })
        // some of them are incomplete in real profiles
        const urls = Object.values(JSON.parse(text)).filter((url) => url?.url && url.chapter)
        await write(LOCAL, {
            hidden: normalizeHidden(Object.assign({}, hidden, ...Object.values(stores).map(JSON.parse)), urls),
            sources: Object.values(sources).filter((source) => source?.id).map(normalizeSource),
            urls: JSON.stringify(sortUrls(urls.map(normalizeUrl)))
        })
        await remove(LOCAL, [...names, 'hiddenRegistry'])
    }

    async function init () {
        const [{ hidden, hiddenRegistry }, { hide, uid, link }] = await Promise.all([
            storage.read(LOCAL, { hidden: null, hiddenRegistry: null }),
            storage.read(SYNC, { hide: 0, uid: '', link: null })
        ])
        if (!hide) await write(SYNC, { hide: new Date().setHours(0, 0, 0, 0) })
        if (!uid || uid === 'anon_') await write(SYNC, { uid: link?.key || createAnonymousId() })
        if (!hidden || hiddenRegistry) await migrate(hidden, hiddenRegistry)
    }

    const ready = withLock('db', init).catch((e) => console.error('Error initializing storage.', e))

    async function read (...args) {
        await ready
        return storage.read(...args)
    }

    // every read-modify-write has to go through here, otherwise contexts overwrite each other's changes
    const change = (fn) => ready.then(() => withLock('db', fn))

    const get = async (namespace, key, fallback) => (await read(namespace, { [key]: fallback }))[key]
    const getSources = () => get(LOCAL, 'sources', [])
    const getHide = async () => Number(await get(SYNC, 'hide', 0))
    const getLink = () => get(SYNC, 'link', null)

    // As long as the stored text is the same the chapters stay the same objects, so the rows of the lists aren't rendered again.
    let parsed = { text: '[]', urls: [] }

    async function getUrls () {
        const [{ urls: text, hidden }, hide] = await Promise.all([read(LOCAL, { urls: '[]', hidden: {} }), getHide()])
        if (text !== parsed.text) {
            parsed = { text, urls: JSON.parse(text) }
        }
        const isRead = (url) => url.created < hide || hidden[url.id]
        return { oldUrls: parsed.urls.filter(isRead), newUrls: parsed.urls.filter((url) => !isRead(url)) }
    }

    async function getSyncState () {
        const [link, syncState] = await Promise.all([getLink(), get(LOCAL, 'syncState', null)])
        if (!link?.key) return null

        return syncState?.key === link.key ? syncState : { key: link.key, lastModified: 0, operations: [] }
    }

    async function writeWithOperation (values, operation) {
        const syncState = await getSyncState()
        if (syncState) {
            values.syncState = { ...syncState, operations: [...syncState.operations, operation] }
        }
        await write(LOCAL, values)
    }

    const addSource = (source) => change(async () => {
        const sources = await getSources()
        if (!sources.some(({ id }) => id === source.id)) {
            await writeWithOperation({ sources: [...sources, source] }, follow(source.id))
        }
    })

    const deleteSource = (sourceId) => change(async () => {
        const { sources, urls } = await read(LOCAL, { sources: [], urls: '[]' })
        await writeWithOperation({
            sources: sources.filter(({ id }) => id !== sourceId),
            urls: JSON.stringify(JSON.parse(urls).filter((url) => url.sourceId !== sourceId))
        }, unfollow(sourceId))
    })

    async function hideUntilLatest ({ oldUrls, newUrls }) {
        const until = Math.max(0, ...[...oldUrls, ...newUrls].map(({ created }) => created)) + 1
        if (until <= await getHide()) return

        // one after the other: the browser can reject the first one (limit for synced data), and then "hidden" is still needed
        await write(SYNC, { hide: until })
        await writeWithOperation({ hidden: {} }, markAllRead(until))
    }

    const hideAllUrls = () => change(async () => hideUntilLatest(await getUrls()))

    const hideUrl = (id) => change(async () => {
        const urls = await getUrls()
        if (urls.newUrls.every((url) => url.id === id)) {
            return hideUntilLatest(urls)
        }
        await writeWithOperation({ hidden: { ...await get(LOCAL, 'hidden', {}), [id]: true } }, markRead(id))
    })

    // requestedIds: sources that were used to fetch the urls, prune: drops their chapters that weren't fetched again
    const importUrls = (freshUrls, { requestedIds, prune }) => change(async () => {
        const { sources, urls: current } = await read(LOCAL, { sources: [], urls: '[]' })
        const followed = new Set(sources.map(({ id }) => id))
        const requested = new Set(requestedIds)
        // the server answers with the id of the original, if a source was detected as duplicate
        const fresh = freshUrls.filter(({ sourceId }) => followed.has(sourceId) || !requested.has(sourceId))
        const stored = JSON.parse(current).filter(({ sourceId }) => followed.has(sourceId) && !(prune && requested.has(sourceId)))
        const urls = JSON.stringify(sortUrls([...fresh, ...stored]))
        if (urls !== current) {
            await write(LOCAL, { urls })
        }
    })

    const getAccountData = async () => ({
        sources: (await getSources()).map(({ id }) => id),
        hiddenChapters: await get(LOCAL, 'hidden', {}),
        hide: await getHide()
    })

    const connect = ({ key, lastModified, sources, hiddenChapters, hide }) => change(async () => {
        await write(LOCAL, {
            sources,
            hidden: normalizeHidden(hiddenChapters),
            urls: '[]',
            syncState: { key, lastModified, operations: [] }
        })
        await write(SYNC, { link: { key }, uid: key, hide })
    })

    // Blocks local changes until the account exists, so none of them gets lost.
    const createLink = (insert) => change(async () => {
        // double click
        if (await getLink()) return
        const { key, lastModified } = await insert(await getAccountData())
        await write(LOCAL, { syncState: { key, lastModified, operations: [] } })
        await write(SYNC, { link: { key }, uid: key })
    })

    async function removeLink () {
        await write(SYNC, { link: null, uid: createAnonymousId() })
        await remove(LOCAL, ['syncState'])
    }

    // Stores the server state on top of which all operations are applied, that were added while waiting for the server.
    const confirmSync = ({ key, confirmed, lastModified, account }) => change(async () => {
        const syncState = await getSyncState()
        if (syncState?.key !== key) return

        const operations = syncState.operations.slice(confirmed)
        const values = { syncState: { key, lastModified, operations } }
        if (account) {
            const localSources = await getSources()
            if (!syncState.lastModified && !account.sources.length) {
                // first contact with an empty account: keep the only existing copy
                operations.push(...localSources.map(({ id }) => follow(id)))
            }
            const sourceMap = new Map([...localSources, ...account.sources].map((source) => [source.id, source]))
            const merged = applyOperations({ ...account, sources: account.sources.map(({ id }) => id) }, operations)
            values.sources = merged.sources.map((id) => sourceMap.get(id)).filter(Boolean)
            // older clients still send old ids to the account
            values.hidden = normalizeHidden(merged.hiddenChapters)
            if (merged.hide) {
                await write(SYNC, { hide: merged.hide })
            }
        }
        await write(LOCAL, values)
    })

    return {
        onChange: storage.addListener,
        sources: { read: getSources, add: addSource, delete: deleteSource },
        urls: { read: getUrls, import: importUrls, hide: hideUrl, hideAll: hideAllUrls, getHide },
        settings: {
            read: async () => JSON.parse(await get(LOCAL, 'localSettings', '{}')),
            set: (settings) => write(LOCAL, { localSettings: JSON.stringify(settings) })
        },
        getUserId: () => get(SYNC, 'uid', ''),
        link: { read: getLink, connect, create: createLink, remove: () => change(removeLink) },
        sync: { read: getSyncState, confirm: confirmSync, getAccountData },
        reset: () => change(async () => {
            await removeLink()
            await write(LOCAL, { sources: [], urls: '[]', hidden: {}, localSettings: '{}' })
        })
    }
}
