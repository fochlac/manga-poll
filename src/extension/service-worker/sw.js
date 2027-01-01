import 'regenerator-runtime/runtime.js'
import { API } from '../../common/api'
import { createSync } from '../../common/sync'
import { isLocked } from '../../common/utils'
import { API_ADDRESS } from '../constants'
import { db } from '../storage'
import { initMessageHandler } from './message-handler'

const URLS_ALARM = 'urls'
const controller = chrome || browser
const { alarms } = controller
const action = controller.action || controller.browserAction
const sync = createSync(db, API(API_ADDRESS, db))

// The service worker is started for every message, creating the alarm again would reset its countdown each time.
alarms.get(URLS_ALARM, (alarm) => {
    if (!alarm) {
        alarms.create(URLS_ALARM, { delayInMinutes: 0.5, periodInMinutes: 5 })
    }
})

alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === URLS_ALARM) {
        // the badge also changes without new data, if the lock of a chapter ends
        sync.refresh({ prune: true }).catch(console.error).then(refreshBadge)
    }
})

async function refreshBadge () {
    const { newUrls } = await db.urls.read()
    const count = newUrls.filter((url) => !isLocked(url)).length

    action.setBadgeBackgroundColor({ color: '#8f000d' })
    action.setBadgeText({ text: count >= 100 ? '99+' : String(count || '') })
    action.setTitle({ title: count ? `${count} chapters available.` : 'No new chapters available.' })
}

// a story was added here, in the popup or by another client
async function fetchMissingChapters () {
    const [sources, { newUrls, oldUrls }] = await Promise.all([db.sources.read(), db.urls.read()])
    const available = new Set([...newUrls, ...oldUrls].map(({ sourceId }) => sourceId))

    if (sources.some(({ id }) => !available.has(id))) {
        await sync.refresh()
    }
}

db.onChange((keys) => {
    if (['hide', 'hidden', 'urls'].some((key) => keys.includes(key))) {
        refreshBadge()
    }
    if (keys.includes('sources')) {
        fetchMissingChapters().catch(console.error)
    }
    if (keys.includes('syncState')) {
        // the popup might be closed before it was able to send its changes, does nothing if it was faster
        sync.sync().catch(console.error)
    }
})

initMessageHandler(db, sync)
refreshBadge()
