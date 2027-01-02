import { API_ADDRESS } from './constants'
import { renderBookmark } from './page-scripts/bookmark-banner'
import { extractSource } from './page-scripts/extract-source'
import { trackProgress } from './page-scripts/track-reading-progress'

// Some sites create their content after the page was loaded
const RETRY_DELAY = 1500

function detect () {
    const page = extractSource()
    if (!page) return false

    chrome.runtime.sendMessage({ action: 'PAGE_MATCH', ...page }, (response) => {
        if (response?.isFollowed === false) {
            renderBookmark(page.source)
        }
        else if (response?.url) {
            trackProgress(response.url)
        }
    })
    return true
}

// Only the web app gets the key of the account. Never search the address for a host name, it can be part of any address.
if (location.origin === API_ADDRESS) {
    chrome.storage.sync.get('link', ({ link }) => {
        sessionStorage.setItem('MangaScoutLinkKey', link?.key || 'unlinked')
    })
}
else {
    // This runs on every page the user visits: the page comes first, and nothing is changed or sent without a detected series.
    requestIdleCallback(() => detect() || setTimeout(detect, RETRY_DELAY), { timeout: 1000 })
}
