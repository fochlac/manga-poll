// Pages of other websites, only for browsers: the server can't read them. See support/sites for those.
const { html, ...pages } = require('./manga-sites')

// What the content script of the extension adds to a page
function createReaderPage (page) {
    const banner = page.getByText('Track Updates', { exact: true })
    const retry = page.getByText('Retry', { exact: true })
    // The banner slides into the page while the mouse is over its logo. Clicks of scripts are ignored by the extension.
    const clickInBanner = async (button) => {
        await page.bringToFront()
        await page.locator('img[src$="/android-chrome-144x144.png"]').hover()
        await button.click()
    }
    let position = 60
    return {
        page,
        banner,
        retry,
        follow: () => clickInBanner(banner),
        repeat: () => clickInBanner(retry),
        // "Marked Solo Hero - Ch. 4 as read."
        message: page.getByText(/^Marked .* as read\.$/),
        // Scrolls to about this part of the page in percent. Call it repeatedly, the extension doesn't notice each event.
        read: (percent = 60) => {
            position = position === percent ? percent - 5 : percent
            return page.evaluate((position) => window.scrollTo(0, document.documentElement.scrollHeight * position / 100), position)
        }
    }
}

// Opens pages { url, html }, one after the other: many new tabs at once block a busy computer
async function openPages (browser, pages) {
    const readers = []
    for (const { url, html } of pages) {
        const page = await browser.context.newPage()
        await page.route(url, (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: html }))
        await page.goto(url)
        readers.push(createReaderPage(page))
    }
    return readers
}

/*
 * Waits until the extension has checked all pages that were opened before. It shows nothing on most pages, so this opens
 * another series and waits for its banner.
 */
async function waitForDetection (browser) {
    const [{ page, banner }] = await openPages(browser, [{
        url: 'https://later.example/manga/opened-later/',
        html: html('<div class="post-title"><h1>Opened Later</h1></div><input type="hidden" class="rating-post-id" value="1">')
    }])
    await banner.waitFor({ state: 'attached' })
    await page.close()
}

module.exports = { html, ...pages, createReaderPage, openPages, waitForDetection }
