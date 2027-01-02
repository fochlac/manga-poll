import { isLocked, isSameSource } from '../../common/utils'

// fanfox has leading zeros and volumes: "001" or "12 (Vol. 2)"
const simplify = (chapter) => chapter.replace(/\s*\(Vol\..*\)$/, '').replace(/^0+(?=\d)/, '')

export function initMessageHandler (db, sync) {
    const handlers = {
        async PAGE_MATCH ({ source: page, chapter }) {
            const source = (await db.sources.read()).find((source) => isSameSource(source, page))
            if (!source) return { isFollowed: false }
            if (!chapter) return {}

            const { newUrls } = await db.urls.read()
            const urls = newUrls.filter((url) => url.sourceId === source.id && simplify(url.chapter) === simplify(chapter))
            // The same number in several volumes is ambiguous, and the page of a locked chapter only shows a paywall.
            return urls.length === 1 && !isLocked(urls[0]) ? { url: urls[0] } : {}
        },
        async SAVE_BOOKMARK ({ source }) {
            await sync.follow(source)
            return true
        },
        async MARK_READ ({ id }) {
            await db.urls.hide(id)
            return true
        }
    }

    chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
        const handler = handlers[request.action]
        if (!handler) return

        handler(request).catch(console.error).then(sendResponse)
        // keeps the message channel open for the asynchronous response
        return true
    })
}
