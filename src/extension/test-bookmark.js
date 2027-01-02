// Injected by the popup if the tab has no content script
import { extractSource } from './page-scripts/extract-source'

const controller = chrome || browser
const source = extractSource()

if (source) {
    controller.runtime.sendMessage(source)
}
