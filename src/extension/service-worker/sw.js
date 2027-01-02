import { API } from '../../common/api'
import { hasOpenPage } from '../../common/lock'
import { createSync } from '../../common/sync'
import { isLocked } from '../../common/utils'
import { API_ADDRESS } from '../constants'
import { db } from '../storage'
import { initMessageHandler } from './message-handler'

const URLS_ALARM = 'urls'
// Firefox still uses manifest v2
const action = chrome.action || chrome.browserAction
const sync = createSync(db, API(API_ADDRESS, db))

// The service worker is started for every message, creating the alarm again would reset its countdown each time.
chrome.alarms.get(URLS_ALARM, (alarm) => {
    if (!alarm) {
        chrome.alarms.create(URLS_ALARM, { delayInMinutes: 0.5, periodInMinutes: 5 })
    }
})

chrome.alarms.onAlarm.addListener(async () => {
    // an open popup might show chapters which aren't part of a refresh
    await sync.refresh({ prune: !await hasOpenPage() }).catch(console.error)
    // the badge also changes without new data, if the lock of a chapter ends
    refreshBadge()
})

async function refreshBadge () {
    const { newUrls } = await db.urls.read()
    const count = newUrls.filter((url) => !isLocked(url)).length

    action.setBadgeBackgroundColor({ color: '#8f000d' })
    action.setBadgeText({ text: count >= 100 ? '99+' : String(count || '') })
    action.setTitle({ title: count ? `${count} chapters available.` : 'No new chapters available.' })
}

db.onChange(() => {
    refreshBadge()
    // the popup might be closed before it was able to send its changes, does nothing if it was faster
    sync.sync().catch(console.error)
})

initMessageHandler(db, sync)
refreshBadge()
