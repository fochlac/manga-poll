/*
 * The UI of the popup and the web app, both are the same. Uses only what users see (texts and tooltips), if the UI
 * changes this is the only file that has to be adapted.
 */
const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// url: address without the changes the app makes to it, the popup can't be reloaded with those
function createAppPage (page, url) {
    const tab = (name) => page.locator('nav').getByText(name, { exact: true })
    const action = (parent, title) => parent.locator(`[data-title="${title}"] > *`).first()
    const link = (title, number) => page.locator('a').filter({
        hasText: title === undefined ? / - Ch\. / : new RegExp(`^${escapeRegex(title)} - ?Ch\\. ${escapeRegex(number)}$`)
    })
    const rows = page.locator('li').filter({ has: link() })
    const unreadRows = rows.filter({ has: page.locator('[data-title="Mark as seen"]') })
    const getNames = (rows) => rows.locator(link()).evaluateAll((list) => list.map(({ textContent }) => textContent.trim()))

    const app = {
        page,
        close: () => page.close(),
        reload: () => page.goto(url),

        // --- feed ---
        showFeed: () => tab('Feed').click(),
        // row of the feed, e.g. app.chapter('My Story', 2)
        chapter: (title, number) => rows.filter({ has: link(title, number) }),
        // link to the page of the chapter, opens a new tab and marks the chapter as read
        chapterLink: (title, number) => rows.locator(link(title, number)),
        // ['My Story - Ch. 2'], only the oldest unread chapter of a series is visible until expand() is used
        unreadChapters: () => getNames(unreadRows),
        // also contains the read chapters
        chapters: () => getNames(rows),
        // remaining early access of a chapter, e.g. "4h 59m"
        lock: (title, number) => app.chapter(title, number).locator('[title^="Early access"]'),
        // shows all unread chapters of a series
        expand: (title) => unreadRows.filter({ hasText: title }).getByText(/^\s*\+\d+\s*$/).click(),
        markRead: (title, number) => action(app.chapter(title, number), 'Mark as seen').click(),
        hideAll: () => page.getByText('Hide all', { exact: true }).click(),
        // number at the tab "Feed" as text, empty without unread chapters
        tabBadge: () => tab('Feed').evaluate((element) => getComputedStyle(element, '::before').content.replace(/^(none|normal)$|"/g, '')),

        // --- stories ---
        // as list, the cards have no button to unfollow
        async showStories () {
            await tab('Stories').click()
            const listButton = page.locator('button').filter({ has: page.locator('svg') }).last()
            if (await listButton.isEnabled()) await listButton.click()
        },
        // titles of all followed series, needs showStories()
        stories: () => page.locator('[data-title^="Unfollow "]').evaluateAll((list) => list.map((element) => element.dataset.title.replace('Unfollow ', ''))),
        unfollow: (title) => action(page, `Unfollow ${title}`).click(),
        openDetails: (title) => page.locator('li').filter({ has: page.locator(`[data-title="Unfollow ${title}"]`) }).getByText(title, { exact: true }).click(),
        // button in the details
        unfollowInDetails: () => page.getByRole('button', { name: 'Unfollow' }).click(),

        // --- settings ---
        openSettings: () => page.locator('header a').last().dispatchEvent('mousedown'),
        async connect (key) {
            await app.openSettings()
            const inputs = page.locator('div').filter({ hasText: /^Enter an existing link-number/ }).locator('input')
            await inputs.first().fill(key)
            await page.getByRole('button', { name: 'Submit' }).click()
        },

        // Skips time in this page including its timers, needs the option fakeClock. Other pages aren't changed.
        advance: (ms) => page.clock.fastForward(ms)
    }
    return app
}

module.exports = { createAppPage }
