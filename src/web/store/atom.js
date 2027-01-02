import makeAtom from 'tiny-atom'
import { API } from '../../common/api'
import { reuseEntries, reuseList, reuseObject } from '../../common/chapters'
import { hasOpenPage, registerPage } from '../../common/lock'
import { createSchedule } from '../../common/schedule'
import { getLinkQuery } from '../../common/settings'
import { createSync } from '../../common/sync'
import { routeList, URL_LIST, routes, IMPRESSUM } from '../constants/routes'

const REFRESH_INTERVAL = 60 * 1000
const DEFAULT_MAX_OLD = 150

export const createAtom = (db, baseUrl = 'https://manga.fochlac.com') => {
    const api = API(baseUrl, db)
    const sync = createSync(db, api)
    // failed changes stay queued and are sent with the next refresh
    const pushChanges = () => sync.sync().catch(console.error)
    const createSourceMap = (sources) => Object.fromEntries(sources.map((source) => [source.id, source]))
    // false until this page knows that there are no older chapters
    let hasMore = true
    const refresh = async (options) => {
        ({ hasMore } = await sync.refresh(options))
    }

    const getCurrentLocation = () => {
        const match = routeList.find(([url]) => String(location.pathname).toLowerCase() === url)
        if (match) {
            return match[1]
        }
        return URL_LIST
    }
    const overlay = location.search.includes('impressum') ? IMPRESSUM : null
    const initialKey = getCurrentLocation()
    const externalKey = getLinkQuery()
    history.replaceState(null, '', routes[initialKey])

    let loadingMore = null
    const atom = makeAtom(
        {
            isLoading: true,
            externalKey,
            route: { key: initialKey, params: null, overlay }
        },
        {
            async initStore ({ set }) {
                const { hide, sources, urls, settings, link, ...stored } = await db.getInitialState()
                // other tabs still show the chapters they have loaded
                const maxOld = await isOnlyPage ? DEFAULT_MAX_OLD : stored.maxOld
                set({ isLoading: false, maxOld, hide, sources: createSourceMap(sources), urls, link, settings })
                if (maxOld !== stored.maxOld) {
                    await db.urls.setMaxOld(maxOld)
                }
            },
            navigate ({ set }, key, params, query) {
                routes[key] && history.pushState(null, '', routes[key])
                set({
                    route: { key, params, query, overlay: null }
                })
            },
            overlay ({ set, get }, overlay) {
                set({
                    route: { ...get().route, overlay }
                })
            },
            triggerFetch () {
                schedule.trigger()
            },
            async connectToLink (_atom, key) {
                await pushChanges()
                await sync.connect(key)
                schedule.trigger()
            },
            async createNewLink () {
                await sync.create()
            },
            async fetchHosts ({set}) {
                const hosts = await api.Hosts.read()
                set({
                    hosts: hosts.payload
                })
            },
            async unlinkAccount () {
                await pushChanges()
                await db.link.remove()
            },
            async reset () {
                await pushChanges()
                await db.reset()
            },
            async resetAndDeleteAccount () {
                const link = await db.link.read()
                if (link?.key) {
                    const { valid, reason } = await api.Link.delete(link.key)
                    if (!valid && reason !== 'deleted') {
                        throw new Error('Unable to delete the account.')
                    }
                }
                await db.reset()
            },
            async fetchSourceChapters (_atom, sourceId) {
                const urls = await api.Urls.read([sourceId], undefined, undefined, 10000)
                await db.urls.import(urls, { requestedIds: [sourceId] })
            },
            async setTheme (_atom, dark) {
                const settings = await db.settings.local.read()

                db.settings.local.set({ ...settings, dark })
            },
            async followSource (_atom, source) {
                await sync.follow(source)
            },
            async deleteSource (_atom, id) {
                await db.sources.delete(id)
                pushChanges()
            },
            async hideChapter (_atom, id) {
                await db.urls.hide(id)
                pushChanges()
            },
            async hideAll () {
                await db.urls.hideAll()
                pushChanges()
            },
            async incrementMaxOld ({ get }) {
                // called for every scroll event at the end of the list
                if (!loadingMore && hasMore) {
                    const maxOld = get().maxOld + 100
                    loadingMore = refresh({ limit: maxOld })
                        .then(() => db.urls.setMaxOld(maxOld))
                        // it's repeated with the next scroll event
                        .catch(console.error)
                        .finally(() => {
                            loadingMore = null
                        })
                }
                return loadingMore
            }
        }
    )

    function handleLocationUpdate () {
        atom.set({
            route: { key: getCurrentLocation(), overlay: null }
        })
    }
    addEventListener('popstate', handleLocationUpdate)
    addEventListener('hashchange', handleLocationUpdate)

    const isOnlyPage = hasOpenPage().then((isOpen) => !isOpen)
    isOnlyPage.then(registerPage)

    const initialized = atom.dispatch('initStore')

    // only the first refresh drops old chapters, later they might be visible in the detail view
    let isFirstRefresh = true
    const schedule = createSchedule({
        callback: async () => {
            const canPrune = isFirstRefresh ? () => isOnlyPage : undefined
            isFirstRefresh = false
            try {
                await initialized
                await refresh({ canPrune })
            }
            catch (e) {
                console.error(e)
            }
        },
        interval: REFRESH_INTERVAL,
        updater: (lastPing, nextPing) => atom.set({ fetchTime: { lastPing, nextPing } })
    })

    async function start () {
        await initialized
        const { lastRefresh } = await db.getInitialState()
        const age = Date.now() - lastRefresh?.time
        if (!(age >= 0 && age < REFRESH_INTERVAL)) {
            return schedule.trigger()
        }
        // The service worker or the last popup has just loaded the chapters. Changes of the account are only a small request.
        isFirstRefresh = false
        hasMore = lastRefresh.hasMore
        schedule.start(lastRefresh.time)
        await sync.loadMissing({ force: true })
    }
    start().catch(console.error)

    const changedKeys = new Set()
    let updating = null

    async function readChanges () {
        while (changedKeys.size) {
            const hasChanged = (...names) => names.some((name) => keys.has(name))
            const keys = new Set(changedKeys)
            changedKeys.clear()
            const values = {}
            if (hasChanged('hide', 'hidden', 'urls')) {
                values.urls = await db.urls.read()
            }
            if (hasChanged('sources')) {
                const current = Object.values(atom.get().sources)
                const sources = reuseList(current, reuseEntries(current, await db.sources.read()))
                values.sources = sources === current ? atom.get().sources : createSourceMap(sources)
            }
            if (hasChanged('maxOld')) {
                values.maxOld = await db.urls.getMaxOld()
            }
            if (hasChanged('localSettings')) {
                values.settings = reuseObject(atom.get().settings, await db.settings.local.read())
            }
            if (hasChanged('link')) {
                values.link = reuseObject(atom.get().link, await db.link.read())
            }
            const changes = Object.entries(values).filter(([name, value]) => atom.get()[name] !== value)
            if (changes.length) {
                atom.set(Object.fromEntries(changes))
            }
        }
    }

    // one after another, otherwise older values might replace newer ones
    db.onChange((keys) => {
        keys.forEach((key) => changedKeys.add(key))
        updating = updating || initialized.then(readChanges).catch(console.error).finally(() => {
            updating = null
        })
    })

    return atom
}
