import { normalizeHidden, normalizeSources, normalizeUrls, reuseEntries, reuseList, sortUrls } from './chapters'
import { withLock } from './lock'
import { applyOperations, follow, markAllRead, markRead, unfollow } from './operations'
import { normalizeSource, parse, randomId } from './utils'

const SYNC = 'sync'
const LOCAL = 'local'
const DEFAULT_MAX_OLD = 150
// raise it if the stored data has to be migrated again
const SCHEMA_VERSION = 1
const isCurrentSchema = (urlsVersion) => String(urlsVersion).startsWith(`${SCHEMA_VERSION}.`)

/*
 * Storage layout
 * sync:  link { key }, uid, hide (chapters created before this timestamp are read)
 * local: sources, urls (JSON, much faster than an array), hidden { [chapterId]: true }, localSettings (JSON), maxOld,
 *        urlsVersion "<schema>.<random>" - changed with every change of urls. Without it, or with another schema, the
 *        migrations run at each start. It's added by the first refresh,
 *        lastRefresh { time, sourceIds, hasMore } - the last time the chapters of all these sources were loaded, and if
 *        the server has older ones,
 *        syncState { key, lastModified, operations } - what this client knows about the linked account and which local
 *        changes the server hasn't confirmed yet. Must stay local: the sync area is shared between browsers, the
 *        sources are not.
 */
export function createDB (storage) {
    const { read, write, remove } = storage

    // The parsed chapters. They are only valid for the version they were read with.
    let cache = { text: '[]', version: '', urls: [], oldUrls: [], newUrls: [] }

    // also covers changes without a new version, e.g. by an older release of the web app in another tab
    storage.addListener((keys) => {
        if (keys.includes('urls')) cache.version = ''
    })

    function setCache (text, version, urls) {
        if (text !== cache.text) {
            cache = { ...cache, text, urls: reuseEntries(cache.urls, urls || sortUrls(Object.values(parse(text, [])))) }
        }
        cache.version = version
    }

    // has to be part of the same write as all other changes
    function createUrlValues (urls, text = JSON.stringify(urls)) {
        const values = { urls: text, urlsVersion: `${SCHEMA_VERSION}.${randomId()}` }
        setCache(values.urls, values.urlsVersion, urls)
        return values
    }

    // Returns what has to be written. Also repairs data of an older version which was used after this one.
    async function migrate ({ urlsVersion, hidden, hiddenRegistry, sources, urls: text }) {
        if (isCurrentSchema(urlsVersion) && hidden && !hiddenRegistry) return null

        const registry = parse(hiddenRegistry, null)
        const names = Array.isArray(registry) ? registry : registry?.list || ['hiddenChapters']
        const stores = await read(LOCAL, Object.fromEntries(names.map((name) => [name, '{}'])))
        const urls = parse(text, [])
        const values = {
            hidden: normalizeHidden(Object.assign({}, hidden, ...Object.values(stores).map((store) => parse(store, {}))), urls),
            sources: normalizeSources(sources),
            urls: JSON.stringify(normalizeUrls(urls))
        }
        await write(LOCAL, values)
        // the next refresh creates a new version
        await remove(LOCAL, [...names, 'hiddenRegistry', 'urlsVersion'])
        return { ...values, urlsVersion: '' }
    }

    // Reads everything at once and returns it, so a page doesn't have to read it again.
    async function init () {
        const [local, synced] = await Promise.all([
            read(LOCAL, {
                hidden: null, hiddenRegistry: null, sources: [], urls: '[]', urlsVersion: '',
                localSettings: '{}', maxOld: DEFAULT_MAX_OLD, lastRefresh: null
            }),
            read(SYNC, { hide: 0, uid: '', link: null })
        ])
        // not part of the schema: these values also arrive from other browsers
        const changes = {}
        if (!synced.hide) changes.hide = new Date().setHours(0, 0, 0, 0)
        if (!synced.uid || synced.uid === 'anon_') changes.uid = synced.link?.key || createAnonymousId()
        if (Object.keys(changes).length) {
            await write(SYNC, changes)
        }

        const { hidden, sources, urls, urlsVersion, maxOld, lastRefresh, localSettings } = { ...local, ...await migrate(local) }
        setCache(urls, isCurrentSchema(urlsVersion) ? urlsVersion : '')
        const hide = Number(changes.hide || synced.hide) || 0
        return { hide, sources, urls: splitUrls(hide, hidden), settings: parse(localSettings, {}), link: synced.link, maxOld, lastRefresh }
    }

    const createAnonymousId = () => `anon_${randomId()}`

    const ready = withLock('db', init).catch((e) => console.error('Error initializing storage.', e))

    // every read-modify-write has to go through here, otherwise contexts overwrite each other's changes
    const change = (fn) => ready.then(() => withLock('db', fn))

    async function get (namespace, key, fallback) {
        await ready
        return getRaw(namespace, key, fallback)
    }

    // for use inside of change()
    const getRaw = async (namespace, key, fallback) => (await read(namespace, { [key]: fallback }))[key] ?? fallback
    const getSources = () => getRaw(LOCAL, 'sources', [])
    const getHidden = () => getRaw(LOCAL, 'hidden', {})
    const getHide = async () => Number(await getRaw(SYNC, 'hide', 0)) || 0
    const getLink = () => getRaw(SYNC, 'link', null)

    const createSyncState = (link, syncState) => {
        if (!link?.key) return null

        return syncState?.key === link.key ? syncState : { key: link.key, lastModified: 0, operations: [] }
    }

    async function getSyncState () {
        const [link, syncState] = await Promise.all([getLink(), getRaw(LOCAL, 'syncState', null)])
        return createSyncState(link, syncState)
    }

    // Splits the cached chapters, unchanged lists and chapters stay the same objects.
    function splitUrls (hide, hidden) {
        const isRead = (url) => url.created < hide || Boolean(hidden[url.id])
        cache.oldUrls = reuseList(cache.oldUrls, cache.urls.filter(isRead))
        cache.newUrls = reuseList(cache.newUrls, cache.urls.filter((url) => !isRead(url)))
        if (cache.split?.oldUrls !== cache.oldUrls || cache.split.newUrls !== cache.newUrls) {
            cache.split = { oldUrls: cache.oldUrls, newUrls: cache.newUrls }
        }
        return cache.split
    }

    // Everything that describes the chapters. The list itself is big, so it's only read if it has changed.
    async function readChapters () {
        const defaults = { hidden: {}, syncState: null, urlsVersion: '' }
        const readLocal = async () => {
            const local = cache.version && await read(LOCAL, defaults)
            return local && local.urlsVersion === cache.version ? local : read(LOCAL, { ...defaults, urls: '[]' })
        }
        const [local, synced] = await Promise.all([readLocal(), read(SYNC, { hide: 0, link: null })])
        if (local.urls !== undefined) {
            setCache(local.urls, local.urlsVersion)
        }
        const hide = Number(synced.hide) || 0
        return { hide, hidden: local.hidden, syncState: createSyncState(synced.link, local.syncState), ...splitUrls(hide, local.hidden) }
    }

    async function readUrls () {
        await readChapters()
        return cache.split
    }

    // Everything the store needs for its start. Only for the start, init has already read it.
    async function getInitialState () {
        const state = await ready
        if (state) return state

        const [{ sources, localSettings, maxOld, lastRefresh }, { hide, link }, urls] = await Promise.all([
            read(LOCAL, { sources: [], localSettings: '{}', maxOld: DEFAULT_MAX_OLD, lastRefresh: null }),
            read(SYNC, { hide: 0, link: null }),
            readUrls()
        ])
        return { hide, sources, urls, settings: parse(localSettings, {}), link, maxOld, lastRefresh }
    }

    async function writeWithOperation (values, operation, syncState) {
        if (syncState) {
            values.syncState = { ...syncState, operations: [...syncState.operations, operation] }
        }
        await write(LOCAL, values)
    }

    function addSource (rawSource) {
        return change(async () => {
            const source = normalizeSource(rawSource)
            const [sources, syncState] = await Promise.all([getSources(), getSyncState()])
            if (sources.some(({ id, url, mangaId }) => id === source.id || url === source.url && mangaId === source.mangaId)) {
                return
            }
            await writeWithOperation({ sources: [...sources, source] }, follow(source.id), syncState)
        })
    }

    function deleteSource (sourceId) {
        return change(async () => {
            const [{ sources, urls, lastRefresh }, syncState] = await Promise.all([
                read(LOCAL, { sources: [], urls: '[]', lastRefresh: null }),
                getSyncState()
            ])
            await writeWithOperation({
                sources: sources.filter(({ id }) => id !== sourceId),
                ...createUrlValues(normalizeUrls(parse(urls, [])).filter((url) => url.sourceId !== sourceId)),
                // its chapters have to be loaded again if it's followed again
                lastRefresh: lastRefresh && { ...lastRefresh, sourceIds: lastRefresh.sourceIds.filter((id) => id !== sourceId) }
            }, unfollow(sourceId), syncState)
        })
    }

    async function hideUntilLatest ({ hide, oldUrls, newUrls, syncState }) {
        const until = [...oldUrls, ...newUrls].reduce((latest, { created }) => Math.max(latest, created || 0), 0) + 1
        if (until <= hide) return

        // one after the other: the browser can reject the first one (limit for synced data), and then "hidden" is still needed
        await write(SYNC, { hide: until })
        await writeWithOperation({ hidden: {} }, markAllRead(until), syncState)
    }

    function hideUrl (id) {
        return change(async () => {
            const chapters = await readChapters()
            const { hidden, newUrls, oldUrls, syncState } = chapters
            if (oldUrls.some((url) => url.id === id)) return

            if (newUrls.length === 1 && newUrls[0].id === id) {
                return hideUntilLatest(chapters)
            }
            await writeWithOperation({ hidden: { ...hidden, [id]: true } }, markRead(id), syncState)
        })
    }

    const hideAllUrls = () => change(async () => hideUntilLatest(await readChapters()))

    /*
     * requestedIds: sources that were used to fetch the urls
     * prune: drops everything that wasn't fetched again
     * refresh: new value of lastRefresh, if all sources were requested
     */
    function importUrls (freshUrls, { requestedIds, prune = false, refresh }) {
        return change(async () => {
            const { sources, urls: current, urlsVersion } = await read(LOCAL, { sources: [], urls: '[]', urlsVersion: '' })
            const tracked = new Set(sources.map(({ id }) => id))
            const requested = new Set(requestedIds)
            // the server answers with the id of the original, if a source was detected as duplicate
            const replaced = new Set(freshUrls.map(({ sourceId }) => sourceId).filter((id) => !requested.has(id)))
            const urls = normalizeUrls([...(prune ? [] : parse(current, [])), ...freshUrls])
                .filter(({ sourceId }) => tracked.has(sourceId) || replaced.has(sourceId))
            // without the series that were unfollowed in the meantime, they have to be loaded again if they are followed again
            const values = refresh ? { lastRefresh: { ...refresh, sourceIds: refresh.sourceIds.filter((id) => tracked.has(id)) } } : {}
            const text = JSON.stringify(urls)
            if (text !== current || !isCurrentSchema(urlsVersion)) {
                Object.assign(values, createUrlValues(urls, text))
            }
            if (Object.keys(values).length) {
                await write(LOCAL, values)
            }
        })
    }

    // What is needed to refresh the chapters. isComplete: all sources were already part of the last refresh
    async function getRefreshState () {
        await ready
        const [{ sources, maxOld, lastRefresh }, hide] = await Promise.all([
            read(LOCAL, { sources: [], maxOld: DEFAULT_MAX_OLD, lastRefresh: null }),
            getHide()
        ])
        const sourceIds = sources.map(({ id }) => id)
        const refreshed = new Set(lastRefresh?.sourceIds)
        return { sourceIds, maxOld, hide, isComplete: sourceIds.every((id) => refreshed.has(id)) }
    }

    const getAccountData = async () => ({
        sources: (await getSources()).map(({ id }) => id),
        hiddenChapters: await getHidden(),
        hide: await getHide()
    })

    async function connect ({ key, lastModified, sources, hiddenChapters, hide }) {
        await write(LOCAL, {
            sources: normalizeSources(sources),
            hidden: normalizeHidden(hiddenChapters),
            ...createUrlValues([]),
            lastRefresh: null,
            syncState: { key, lastModified, operations: [] }
        })
        await write(SYNC, { link: { key }, uid: key, hide: Number(hide) || 0 })
    }

    // Stores the server state on top of which all operations are applied, that were added while waiting for the server.
    function confirmSync ({ key, confirmed, lastModified, account }) {
        return change(async () => {
            const syncState = await getSyncState()
            if (syncState?.key !== key) return

            const operations = syncState.operations.slice(confirmed)
            const values = { syncState: { key, lastModified, operations } }
            if (account) {
                const localSources = await getSources()
                const remoteSources = normalizeSources(account.sources)
                if (!syncState.lastModified && !remoteSources.length && localSources.length) {
                    // first contact with an empty account: keep the only existing copy
                    operations.push(...localSources.map(({ id }) => follow(id)))
                }
                const sourceMap = new Map([...localSources, ...remoteSources].map((source) => [source.id, source]))
                const merged = applyOperations({ ...account, sources: remoteSources.map(({ id }) => id) }, operations)
                values.sources = merged.sources.map((id) => sourceMap.get(id)).filter(Boolean)
                values.hidden = normalizeHidden(merged.hiddenChapters)
                const hide = await getHide()
                if (merged.hide && merged.hide !== hide) {
                    await write(SYNC, { hide: merged.hide })
                }
                if (merged.hide < hide) {
                    // chapters which were old before might not have been loaded
                    values.lastRefresh = null
                }
            }
            await write(LOCAL, values)
        })
    }

    return {
        onChange: storage.addListener,
        getInitialState,
        sources: {
            read: () => get(LOCAL, 'sources', []),
            add: addSource,
            delete: deleteSource
        },
        urls: {
            read: () => ready.then(readUrls),
            import: importUrls,
            hide: hideUrl,
            hideAll: hideAllUrls,
            getRefreshState,
            getHide: () => ready.then(getHide),
            getMaxOld: () => get(LOCAL, 'maxOld', DEFAULT_MAX_OLD),
            setMaxOld: (maxOld = DEFAULT_MAX_OLD) => write(LOCAL, { maxOld })
        },
        settings: {
            local: {
                read: async () => parse(await get(LOCAL, 'localSettings', '{}'), {}),
                set: (settings) => write(LOCAL, { localSettings: JSON.stringify(settings) })
            },
            uid: {
                read: () => get(SYNC, 'uid', '')
            }
        },
        link: {
            read: () => get(SYNC, 'link', null),
            connect: (account) => change(() => connect(account)),
            // blocks local changes until the account exists, so none of them gets lost
            create: (insert) => change(async () => {
                if ((await getLink())?.key) return
                const { key, lastModified } = await insert(await getAccountData())
                await write(LOCAL, { syncState: { key, lastModified, operations: [] } })
                await write(SYNC, { link: { key }, uid: key })
            }),
            remove: () => change(async () => {
                await write(SYNC, { link: null, uid: createAnonymousId() })
                await remove(LOCAL, ['syncState'])
            })
        },
        sync: {
            read: () => ready.then(getSyncState),
            confirm: confirmSync,
            getAccountData: () => ready.then(getAccountData)
        },
        reset: () => change(async () => {
            await write(SYNC, { link: null, uid: createAnonymousId() })
            await remove(LOCAL, ['syncState'])
            await write(LOCAL, { sources: [], ...createUrlValues([]), hidden: {}, lastRefresh: null, localSettings: '{}' })
        })
    }
}
