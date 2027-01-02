import { renderBookmark } from './page-scripts/bookmark-banner'
import { extractSource } from './page-scripts/extract-source'
import { trackProgress } from './page-scripts/track-reading-progress'

const controller = chrome || browser

// Some sites create their content after the page was loaded
const RETRY_DELAY = 1500
// Only these get the key of the account. Never search the address for a host name, it can be part of any address.
const WEB_APP_ORIGINS = ['https://manga.fochlac.com', 'http://localhost:43214']

// This runs on every page the user visits: the page comes first, and nothing is changed or sent without a detected series.
const whenIdle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 1000 }) : setTimeout(fn, 1))

function detect () {
    const source = extractSource()
    if (!source) return false

    controller.runtime.sendMessage({ action: 'PAGE_MATCH', source }, (response) => {
        if (response?.action === 'SHOW_BOOKMARK' && localStorage.getItem(source.url) !== 'hidden') {
            renderBookmark(source)
        }
        else if (response?.action === 'TRACK_PROGRESS') {
            trackProgress(response.url, response.source)
        }
    })
    return true
}

if (WEB_APP_ORIGINS.includes(location.origin)) {
    controller.storage.sync.get('link', ({ link }) => {
        sessionStorage.setItem('MangaScoutLinkKey', link?.key || 'unlinked')
    })
}
else {
    whenIdle(() => detect() || setTimeout(() => whenIdle(detect), RETRY_DELAY))
}

// the popup asks for the series of the active tab
controller.runtime.onMessage.addListener((request, _sender, sendResponse) => {
    if (request?.action === 'GET_SOURCE') {
        sendResponse(extractSource())
    }
})
