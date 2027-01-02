/*
 * The UI of the popup and the web app, both are the same. Uses only what users see (texts and tooltips), if the UI
 * changes this is the only file that has to be adapted.
 */
const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// "New Chapters" of the feed is a list of these, the details only show the number
const CHAPTER = / - ?Ch\. /
const CHAPTER_IN_DETAILS = /^Ch\. /

/*
 * Runs in the page: scrolls the list that contains the given elements to its end and returns the texts of all elements that
 * were visible on the way. Independent of the number of elements which exist at the same time.
 */
async function scrollToEnd ({ selector, attribute, pattern, fromTop }) {
    const isScrollable = (element) => element.scrollHeight > element.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(element).overflowY)
    const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const getText = (element) => (attribute ? element.getAttribute(attribute) : element.textContent).trim()
    const getElements = () => Array.from(document.querySelectorAll(selector)).filter((element) => new RegExp(pattern).test(getText(element)))

    const texts = new Set()
    let list = getElements()[0]
    while (list && !isScrollable(list)) list = list.parentElement
    list = list || document.scrollingElement
    if (fromTop && list.scrollTop) {
        list.scrollTop = 0
        await nextFrame()
    }
    for (;;) {
        const { top, bottom } = list.getBoundingClientRect()
        getElements().forEach((element) => {
            const rect = element.getBoundingClientRect()
            if (rect.height && rect.bottom > top && rect.top < bottom) texts.add(getText(element))
        })
        if (list.scrollTop + list.clientHeight >= list.scrollHeight - 1) break
        list.scrollBy(0, list.clientHeight * 0.8)
        await nextFrame()
    }
    return Array.from(texts)
}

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

    const scroll = (selector, pattern, options) => page.evaluate(scrollToEnd, { selector, pattern: pattern.source, fromTop: true, ...options })
    const overlayTitle = (title) => page.getByRole('heading', { name: title, exact: true })
    const detailRows = page.locator('aside li').filter({ has: page.locator('a').filter({ hasText: CHAPTER_IN_DETAILS }) })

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

        // Opens the page of the chapter in a new tab and returns it. This page stays in front, others are very slow.
        async openChapter (title, number) {
            const [opened] = await Promise.all([page.context().waitForEvent('page'), app.chapterLink(title, number).click()])
            await opened.waitForURL(/^http/, { waitUntil: 'commit' })
            await page.bringToFront()
            return opened
        },
        // Scrolls down from the current position, returns the names of the chapters that were visible. Older ones are loaded at
        // the end, call it again to see them.
        scrollFeed: () => scroll('li a', CHAPTER, { fromTop: false }),
        // Text with the time until the next refresh, a click refreshes now
        refreshTimer: page.getByText(/^(Next refresh: \d+s|Refreshed)$/),
        // If the user can see the element: animations may leave it in the page with no height or transparent
        isReadable: (locator) => locator.first().evaluate(async (element) => {
            await Promise.all(element.getAnimations().map(({ finished }) => finished))
            return element.getBoundingClientRect().height > 8 && Number(getComputedStyle(element).opacity) > 0.5
        }, null, { timeout: 2000 }),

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
        // as cards, this is the default
        async showCards () {
            await tab('Stories').click()
            const cardButton = page.locator('button').filter({ has: page.locator('svg') }).first()
            if (await cardButton.isEnabled()) await cardButton.click()
        },
        cards: () => page.locator('li h5').allInnerTexts(),
        card: (title) => page.locator('li').filter({ has: page.locator('h5').getByText(title, { exact: true }) }),
        markReadInCard: (title) => action(app.card(title), 'Mark as seen').click(),
        scrollCards: () => scroll('li h5', /./),
        scrollStories: () => scroll('[data-title^="Unfollow "]', /^Unfollow /, { attribute: 'data-title' })
            .then((list) => list.map((text) => text.replace('Unfollow ', ''))),
        search: (text) => page.getByPlaceholder('Search').fill(text),
        // "Title" or "Last Update"
        sortBy: (label) => page.locator('select').selectOption({ label }),

        // --- details of a series ---
        details: page.locator('aside'),
        // the loaded chapters, newest first
        detailChapters: () => detailRows.locator('a').filter({ hasText: CHAPTER_IN_DETAILS }).allInnerTexts(),
        detailRow: (number) => detailRows.filter({ has: page.getByText(`Ch. ${number}`, { exact: true }) }),
        scrollDetails: () => scroll('aside li a', CHAPTER_IN_DETAILS),
        closeDetails: () => page.getByRole('button', { name: 'Close', exact: true }).click(),
        // button in the details
        unfollowInDetails: () => page.getByRole('button', { name: 'Unfollow' }).click(),

        // --- settings ---
        openSettings: () => page.locator('header a').last().dispatchEvent('mousedown'),
        async connect (key) {
            await app.openSettings()
            await app.submitKey(key)
        },
        // the settings have to be open
        async submitKey (key) {
            const inputs = page.locator('div').filter({ hasText: /^Enter an existing link-number/ }).locator('input')
            await inputs.first().fill(key)
            await page.getByRole('button', { name: 'Submit' }).click()
        },

        // "Settings" or "Legal Disclosure and Privacy Policy"
        overlay: overlayTitle,
        closeOverlay: (title) => overlayTitle(title).locator('svg').click(),
        // "54123-45367-89021" or "Unlinked"
        linkNumber: () => page.locator('p').filter({ hasText: /^(Unlinked|\d{5}-\d{5}-\d{5})$/ }).innerText(),
        clickButton: (name) => page.getByRole('button', { name, exact: true }).click(),
        toggleDarkMode: () => page.getByText('Enable Dark Mode', { exact: true }).click(),
        // brightness of background and text from 0 (black) to 255
        colors: () => page.evaluate(() => {
            const { backgroundColor, color } = getComputedStyle(document.body)
            const getBrightness = (color) => Math.round(color.match(/\d+/g).slice(0, 3).reduce((sum, value) => sum + Number(value), 0) / 3)
            return { background: getBrightness(backgroundColor), text: getBrightness(color) }
        }),

        // Skips time in this page including its timers, needs the option fakeClock. Other pages aren't changed.
        advance: (ms) => page.clock.fastForward(ms)
    }
    return app
}

module.exports = { createAppPage }
