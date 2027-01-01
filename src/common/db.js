import { withLock } from './lock'
import { applyOperations, follow, markAllRead, markRead, unfollow } from './operations'
import { normalizeSource, normalizeUrl, parse, randomId } from './utils'

const SYNC = 'sync'
const LOCAL = 'local'
const DEFAULT_MAX_OLD = 150

/*
 * Storage layout
 * sync:  link { key }, uid, hide (chapters created before this timestamp are read)
 * local: sources, urls (JSON), hidden { [chapterId]: true }, localSettings (JSON), maxOld,
 *        syncState { key, lastModified, operations } - what this client knows about the linked account and which local
 *        changes the server hasn't confirmed yet. Must stay local: the sync area is shared between browsers, the
 *        sources are not.
 */
export function createDB (storage) {
    const { read, write, remove } = storage

    const normalizeSources = (sources) => Object.values(sources || {}).filter((source) => source?.id).map(normalizeSource)

    function normalizeUrls (urls) {
        const map = new Map()
        Object.values(urls || {}).forEach((rawUrl) => {
            const url = normalizeUrl(rawUrl)
            if (url?.id && (url.created || 0) >= (map.get(url.id)?.created || 0)) {
                map.set(url.id, url)
            }
        })
        return Array.from(map.values())
    }

    async function migrateHiddenChapters () {
        const { hidden, hiddenRegistry } = await read(LOCAL, { hidden: null, hiddenRegistry: null })
        if (hidden) return

        const registry = parse(hiddenRegistry, null)
        const names = Array.isArray(registry) ? registry : registry?.list || ['hiddenChapters']
        const stores = await read(LOCAL, Object.fromEntries(names.map((name) => [name, '{}'])))
        await write(LOCAL, { hidden: Object.assign({}, ...Object.values(stores).map((store) => parse(store, {}))) })
        await remove(LOCAL, [...names, 'hiddenRegistry'])
    }

    async function init () {
        await migrateHiddenChapters()

        const { hide, uid, link } = await read(SYNC, { hide: 0, uid: '', link: null })
        if (!hide) {
            await write(SYNC, { hide: new Date().setHours(0, 0, 0, 0) })
        }
        if (!uid || uid === 'anon_') {
            await write(SYNC, { uid: link?.key || createAnonymousId() })
        }

        const { sources, urls } = await read(LOCAL, { sources: [], urls: '[]' })
        const normalizedSources = normalizeSources(sources)
        if (JSON.stringify(sources) !== JSON.stringify(normalizedSources)) {
            await write(LOCAL, { sources: normalizedSources })
        }
        const normalizedUrls = JSON.stringify(normalizeUrls(parse(urls, [])))
        if (urls !== normalizedUrls) {
            await write(LOCAL, { urls: normalizedUrls })
        }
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
    const getUrls = async () => parse(await getRaw(LOCAL, 'urls', '[]'), [])
    const getHidden = () => getRaw(LOCAL, 'hidden', {})
    const getHide = async () => Number(await getRaw(SYNC, 'hide', 0)) || 0
    const getLink = () => getRaw(SYNC, 'link', null)

    async function getSyncState () {
        const link = await getLink()
        if (!link?.key) return null

        const syncState = await getRaw(LOCAL, 'syncState', null)
        return syncState?.key === link.key ? syncState : { key: link.key, lastModified: 0, operations: [] }
    }

    async function writeWithOperation (values, operation) {
        const syncState = await getSyncState()
        if (syncState) {
            values.syncState = { ...syncState, operations: [...syncState.operations, operation] }
        }
        await write(LOCAL, values)
    }

    function addSource (rawSource) {
        return change(async () => {
            const source = normalizeSource(rawSource)
            const sources = await getSources()
            if (sources.some(({ id, url, mangaId }) => id === source.id || url === source.url && mangaId === source.mangaId)) {
                return
            }
            await writeWithOperation({ sources: [...sources, source] }, follow(source.id))
        })
    }

    function deleteSource (sourceId) {
        return change(async () => {
            const sources = await getSources()
            const urls = await getUrls()
            await writeWithOperation({
                sources: sources.filter(({ id }) => id !== sourceId),
                urls: JSON.stringify(urls.filter((url) => url.sourceId !== sourceId))
            }, unfollow(sourceId))
        })
    }

    async function splitUrls () {
        const [hide, hidden, urls] = await Promise.all([getHide(), getHidden(), getUrls()])
        const oldUrls = []
        const newUrls = []
        urls.sort((url1, url2) => {
            const diff = url2.created - url1.created
            if (Math.abs(diff) < 500) {
                return String(url2.chapter).localeCompare(url1.chapter) || String(url2.title).localeCompare(url1.title)
            }
            return diff
        }).forEach((url) => (url.created < hide || hidden[url.id] ? oldUrls : newUrls).push(url))

        return { oldUrls, newUrls }
    }

    async function hideUntilLatest ({ oldUrls, newUrls }) {
        const until = Math.max(0, ...[...oldUrls, ...newUrls].map(({ created }) => created || 0)) + 1
        if (until <= await getHide()) return

        await write(SYNC, { hide: until })
        await writeWithOperation({ hidden: {} }, markAllRead(until))
    }

    function hideUrl (id) {
        return change(async () => {
            const urls = await splitUrls()
            if (urls.oldUrls.some((url) => url.id === id)) return

            if (urls.newUrls.length === 1 && urls.newUrls[0].id === id) {
                return hideUntilLatest(urls)
            }
            await writeWithOperation({ hidden: { ...await getHidden(), [id]: true } }, markRead(id))
        })
    }

    const hideAllUrls = () => change(async () => hideUntilLatest(await splitUrls()))

    // requestedIds are the sources that were used to fetch the urls, prune drops everything that wasn't fetched again
    function importUrls (freshUrls, { requestedIds, prune = false }) {
        return change(async () => {
            const tracked = new Set((await getSources()).map(({ id }) => id))
            const requested = new Set(requestedIds)
            // the server answers with the id of the original, if a source was detected as duplicate
            const replaced = new Set(freshUrls.map(({ sourceId }) => sourceId).filter((id) => !requested.has(id)))
            const current = await getRaw(LOCAL, 'urls', '[]')
            const urls = JSON.stringify(
                normalizeUrls([...(prune ? [] : parse(current, [])), ...freshUrls])
                    .filter(({ sourceId }) => tracked.has(sourceId) || replaced.has(sourceId))
            )
            if (urls !== current) {
                await write(LOCAL, { urls })
            }
        })
    }

    const getAccountData = async () => ({
        sources: (await getSources()).map(({ id }) => id),
        hiddenChapters: await getHidden(),
        hide: await getHide()
    })

    async function connect ({ key, lastModified, sources, hiddenChapters, hide }) {
        await write(LOCAL, {
            sources: normalizeSources(sources),
            hidden: hiddenChapters || {},
            urls: '[]',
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
                values.hidden = merged.hiddenChapters
                if (merged.hide && merged.hide !== await getHide()) {
                    await write(SYNC, { hide: merged.hide })
                }
            }
            await write(LOCAL, values)
        })
    }

    return {
        onChange: storage.addListener,
        sources: {
            read: () => get(LOCAL, 'sources', []),
            add: addSource,
            delete: deleteSource
        },
        urls: {
            read: () => ready.then(splitUrls),
            import: importUrls,
            hide: hideUrl,
            hideAll: hideAllUrls,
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
            await write(LOCAL, { sources: [], urls: '[]', hidden: {}, localSettings: '{}' })
        })
    }
}
