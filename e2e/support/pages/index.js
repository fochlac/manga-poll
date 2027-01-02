// Pages of other websites, only for browsers: the server can't read them. See support/sites for those.
const { TITLE, sites, variants } = require('./manga-sites')
const { html, images } = require('./html')
const ordinaryPages = require('./ordinary-pages')

const BANNER = 'Track Updates'

// What the content script of the extension adds to a page
function createReaderPage (page) {
    // position in percent of the page
    const scrollTo = (percent) => page.evaluate((percent) => window.scrollTo(0, document.documentElement.scrollHeight * percent / 100), percent)
    let position = 55

    return {
        page,
        banner: page.getByText(BANNER, { exact: true }),
        retry: page.getByText('Retry', { exact: true }),
        // The banner is outside of the visible area until the mouse is over it
        follow: () => page.getByText(BANNER, { exact: true }).dispatchEvent('click'),
        // "Solo Hero - Ch. 4", empty if nothing was marked as read
        async marked () {
            const [text] = await page.getByText(/^Marked .* as read\.$/).allInnerTexts()
            return text ? text.replace(/^Marked | as read\.$/g, '') : ''
        },
        scrollTo,
        // Scrolls in the second half of the page. Call it repeatedly, not every event is noticed by the extension.
        read: () => {
            position = position === 55 ? 60 : 55
            return scrollTo(position)
        }
    }
}

// Opens pages { url, html } in the browser of support/browser.js
async function openReaderPages (browser, pages) {
    const opened = []
    // not at the same time, many new tabs at once block a busy computer
    for (const { url, html } of pages) {
        const page = await browser.context.newPage()
        // everything else of this host doesn't exist
        await page.route((address) => address.origin === new URL(url).origin, (route) => (route.request().url() === url
            ? route.fulfill({ contentType: 'text/html; charset=utf-8', body: html })
            : route.fulfill({ status: 404, body: '' })))
        await page.goto(url)
        opened.push(createReaderPage(page))
    }
    return opened
}

const openReaderPage = async (browser, page) => (await openReaderPages(browser, [page]))[0]

/*
 * Waits until the extension has checked all pages that were opened before. It shows nothing on most pages, so this opens
 * another series and waits for its banner.
 */
async function waitForDetection (browser) {
    const { page, banner } = await openReaderPage(browser, {
        url: 'https://later.example/manga/opened-later/',
        html: html('<div class="post-title"><h1>Opened Later</h1></div><input type="hidden" class="rating-post-id" value="1">')
    })
    await banner.waitFor({ state: 'attached' })
    await page.close()
}

module.exports = { TITLE, mangaSites: sites, variants, ordinaryPages, html, images, createReaderPage, openReaderPage, openReaderPages, waitForDetection }
