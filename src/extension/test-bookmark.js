// Injected into the active tab by the popup
import { extractSource } from './page-scripts/extract-source'

const page = extractSource()
if (page) {
    chrome.runtime.sendMessage({ action: 'ACTIVE_TAB', source: page.source })
}
