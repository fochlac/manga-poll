/*
 * The UI of the popup and the web app, both are the same. Uses only what users see (texts and tooltips), if the UI
 * changes this is the only file that has to be adapted.
 */
// url: address without the changes the app makes to it, the popup can't be reloaded with those
function createAppPage (page, url) {
    const tab = (name) => page.locator('nav').getByText(name, { exact: true })
    const action = (parent, title) => parent.locator(`[data-title="${title}"] > *`).first()
    const overlay = (title) => page.getByRole('heading', { name: title, exact: true })
    const getTexts = async (locator) => (await locator.allTextContents()).map((text) => text.trim())
    const details = page.locator('aside')

    const links = page.locator('a').filter({ hasText: / - Ch\. / })
    const unread = page.locator('li').filter({ has: page.locator('[data-title="Mark as seen"]') })
    // cards to choose between cards and list
    const displayButton = (index) => page.locator('button').filter({ has: page.locator('svg') }).nth(index)
    async function showStoriesAs (index) {
        await tab('Stories').click()
        if (await displayButton(index).isEnabled()) await displayButton(index).click()
    }

    const app = {
        page,
        reload: () => page.goto(url),
        // Skips time in this page including its timers, needs the option fakeClock. Other pages aren't changed.
        advance: (ms) => page.clock.fastForward(ms),

        // --- feed ---
        showFeed: () => tab('Feed').click(),
        // link to the page of the chapter, opens a new tab and marks the chapter as read
        chapterLink: (title, number) => page.locator('li').getByText(`${title} - Ch. ${number}`, { exact: true }),
        // row of the feed, e.g. app.chapter('My Story', 2)
        chapter: (title, number) => page.locator('li').filter({ has: page.getByText(`${title} - Ch. ${number}`, { exact: true }) }),
        // ['My Story - Ch. 2'], only the oldest unread chapter of a series is visible until expand() is used
        unreadChapters: () => getTexts(unread.locator(links)),
        // also contains the read chapters
        chapters: () => getTexts(links),
        // remaining early access of a chapter, e.g. "4h 59m"
        lock: (title, number) => app.chapter(title, number).locator('[title^="Early access"]'),
        // shows all unread chapters of a series
        expand: (title) => unread.filter({ hasText: title }).getByText(/^\s*\+\d+\s*$/).click(),
        markRead: (title, number) => action(app.chapter(title, number), 'Mark as seen').click(),
        hideAll: () => page.getByText('Hide all', { exact: true }).click(),
        // number at the tab "Feed" as text, empty without unread chapters
        tabBadge: () => tab('Feed').evaluate((element) => getComputedStyle(element, '::before').content.replace(/^(none|normal)$|"/g, '')),
        // text with the time until the next refresh, a click refreshes now
        refreshTimer: page.getByText(/^(Next refresh: \d+s|Refreshed)$/),

        // --- stories ---
        showCards: () => showStoriesAs(0),
        cards: () => getTexts(page.locator('li h5')),
        card: (title) => page.locator('li').filter({ has: page.locator('h5').getByText(title, { exact: true }) }),
        markReadInCard: (title) => action(app.card(title), 'Mark as seen').click(),
        // as list, only this has buttons to unfollow
        showStories: () => showStoriesAs(1),
        stories: () => page.locator('[data-title^="Unfollow "]').evaluateAll((list) => list.map((element) => element.dataset.title.replace('Unfollow ', ''))),
        unfollow: (title) => action(page, `Unfollow ${title}`).click(),
        search: (text) => page.getByPlaceholder('Search').fill(text),
        // "Title" or "Last Update"
        sortBy: (label) => page.locator('select').selectOption({ label }),

        // --- details of a series ---
        details,
        detailChapters: details.locator('li'),
        unreadDetails: details.locator(unread),

        // --- settings ---
        openSettings: () => page.locator('header a').last().dispatchEvent('mousedown'),
        // the first of three inputs
        keyInput: page.locator('div').filter({ hasText: /^Enter an existing link-number/ }).locator('input').first(),
        async connect (key) {
            await app.openSettings()
            await app.submitKey(key)
        },
        // the settings have to be open
        async submitKey (key) {
            await app.keyInput.fill(key)
            await app.clickButton('Submit')
        },
        // "Settings" or "Legal Disclosure and Privacy Policy"
        overlay,
        closeOverlay: (title) => overlay(title).locator('svg').click(),
        // "54123-45367-89021" or "Unlinked"
        linkNumber: () => page.locator('p').filter({ hasText: /^(Unlinked|\d{5}-\d{5}-\d{5})$/ }).innerText(),
        clickButton: (name) => page.getByRole('button', { name, exact: true }).click(),
        toggleDarkMode: () => page.getByText('Enable Dark Mode', { exact: true }).click(),
        // of the background, from 0 (black) to 255
        brightness: () => page.evaluate(() => Math.max(...getComputedStyle(document.body).backgroundColor.match(/\d+/g).slice(0, 3)))
    }
    return app
}

module.exports = { createAppPage }
