import { getHost, isLocked } from '../../common/utils'

const controller = chrome || browser

// fanfox has leading zeros and volumes: "001" or "12 (Vol. 2)"
const simplify = (chapter) => String(chapter).replace(/\s*\(Vol\..*\)$/, '').replace(/^0+(?=\d)/, '')

function findChapter (urls, chapter) {
    const exact = urls.find((url) => url.chapter === chapter)
    const similar = urls.filter((url) => simplify(url.chapter) === simplify(chapter))
    // the same number in several volumes is ambiguous
    return exact || (similar.length === 1 ? similar[0] : undefined)
}

export function initMessageHandler (db, sync) {
    const handlers = {
        async PAGE_MATCH ({ source: page }) {
            if (!page?.id || !page.title || !page.url) return {}

            const sources = await db.sources.read()
            const source = sources.find(({ url, mangaId }) => getHost(url) === getHost(page.url) && String(mangaId) === String(page.id))
            if (!source) {
                return { action: 'SHOW_BOOKMARK' }
            }
            if (page.chapter) {
                const { newUrls } = await db.urls.read()
                const url = findChapter(newUrls.filter(({ sourceId }) => sourceId === source.id), page.chapter)
                // the page of a locked chapter only shows a paywall
                if (url && !isLocked(url)) {
                    return { action: 'TRACK_PROGRESS', url, source }
                }
            }
            return {}
        },
        async SAVE_BOOKMARK ({ source }) {
            try {
                await sync.follow(source)
                return { action: 'SAVE_BOOKMARK_SUCCESS' }
            }
            catch (e) {
                console.error(e)
                return { action: 'SAVE_BOOKMARK_ERROR' }
            }
        },
        async MARK_READ ({ url }) {
            if (!url?.id) {
                return { action: 'MARK_READ_ERROR' }
            }
            await db.urls.hide(url.id)
            return { action: 'MARK_READ_SUCCESS' }
        },
        async REQUEST_LINK () {
            return { action: 'LINK_RESPONSE', link: await db.link.read() }
        }
    }

    controller.runtime.onMessage.addListener((request, _sender, sendResponse) => {
        const handler = handlers[request?.action]
        if (!handler) return

        handler(request).then(sendResponse, (e) => {
            console.error(e)
            sendResponse({})
        })
        // keeps the message channel open for the asynchronous response
        return true
    })
}
