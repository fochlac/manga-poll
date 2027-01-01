import makeAtom from 'tiny-atom'
import { API } from '../../common/api'
import { createSchedule } from '../../common/schedule'
import { getLinkQuery } from '../../common/settings'
import { createSync } from '../../common/sync'
import { getMessagingToken } from '../utils/sw'
import { routeList, URL_LIST, routes, IMPRESSUM } from '../constants/routes'

export const createAtom = (db, baseUrl = 'https://manga.fochlac.com') => {
    const api = API(baseUrl, db)
    const sync = createSync(db, api)
    // failed changes stay queued and are sent with the next refresh
    const pushChanges = () => sync.sync().catch(console.error)
    const createSourceMap = (sources) => Object.fromEntries(sources.map((source) => [source.id, source]))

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
                await db.urls.setMaxOld()
                const [hide, sources, urls, settings, link, maxOld] = await Promise.all([
                    db.urls.getHide(),
                    db.sources.read(),
                    db.urls.read(),
                    db.settings.local.read(),
                    db.link.read(),
                    db.urls.getMaxOld()
                ])

                set({ isLoading: false, maxOld, hide, sources: createSourceMap(sources), urls, link, settings })
            },
            navigate ({ set }, key, params, query) {
                routes[key] && history.pushState(null, '', routes[key])
                set({
                    route: { key, params, query }
                })
            },
            overlay ({ set, get }, overlay) {
                set({
                    route: { ...get().route, overlay }
                })
            },
            triggerFetch () {
                interval.triggerInstantly()
            },
            async connectToLink (_atom, key) {
                await pushChanges()
                await sync.connect(key)
                interval.triggerInstantly()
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
            async subscribeNotifications ({ get }, messagingToken) {
                const settings = await db.settings.local.read()
                const sourceKeyList = Object.keys(get().sources)

                db.settings.local.set({
                    ...settings,
                    notifications: true
                })
                await api.Subscription.subscribe(
                    sourceKeyList,
                    messagingToken
                )
            },
            async unsubscribeNotifications ({ get }, messagingToken) {
                const settings = await db.settings.local.read()
                const sourceKeyList = Object.keys(get().sources)

                db.settings.local.set({
                    ...settings,
                    notifications: false
                })
                await api.Subscription.unsubscribe(
                    sourceKeyList,
                    messagingToken
                )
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
            incrementMaxOld () {
                // called for every scroll event at the end of the list
                if (!loadingMore) {
                    loadingMore = db.urls.getMaxOld()
                        .then((maxOld) => db.urls.setMaxOld(maxOld + 100))
                        .then(() => sync.refresh())
                        .finally(() => {
                            loadingMore = null
                        })
                }
                return loadingMore
            }
        }
    )

    const eventPopstate = 'popstate'
    const eventPushState = 'pushState'
    const eventReplaceState = 'replaceState'
    const eventHashchange = 'hashchange'
    const events = [
        eventPopstate,
        eventPushState,
        eventReplaceState,
        eventHashchange
    ]

    function handleLocationUpdate () {
        atom.set({
            route: { key: getCurrentLocation() }
        })
    }
    for (const event of events) {
        addEventListener(event, handleLocationUpdate)
    }

    const initialized = atom.dispatch('initStore')

    let prune = true
    const interval = createSchedule({
        callback: async () => {
            await initialized
            // only the first refresh drops old chapters, later they might be visible in the detail view
            const options = { prune }
            prune = false
            await sync.refresh(options).catch(console.error)
        },
        interval: 60 * 1000,
        isActive: true,
        updater: (lastPing, nextPing) => {
            const { fetchTime } = atom.get()
            if (!fetchTime?.lastPing || fetchTime?.lastPing !== lastPing || fetchTime?.nextPing !== nextPing) {
                atom.set({
                    fetchTime: { lastPing, nextPing }
                })
            }
        }
    })

    db.onChange(async (keys) => {
        const hasChanged = (...names) => names.some((name) => keys.includes(name))

        if (hasChanged('hide', 'hidden')) {
            navigator.serviceWorker?.controller?.postMessage('CLEAR_MESSAGES')
        }
        if (hasChanged('hide', 'hidden', 'urls')) {
            atom.set({ urls: await db.urls.read() })
        }
        if (hasChanged('sources')) {
            const sources = await db.sources.read()
            atom.set({ sources: createSourceMap(sources) })

            const settings = await db.settings.local.read()
            if (settings.notifications) {
                await api.Subscription.subscribe(sources.map(({ id }) => id), await getMessagingToken())
            }
        }
        if (hasChanged('maxOld')) {
            atom.set({ maxOld: await db.urls.getMaxOld() })
        }
        if (hasChanged('localSettings')) {
            atom.set({ settings: await db.settings.local.read() })
        }
        if (hasChanged('link')) {
            atom.set({ link: await db.link.read() })
        }
    })

    return atom
}
