// Lists of new and old chapters. Marking as read and its sync are tested in extension-sync.spec.js.
const { test, expect, ACCOUNT, DAY, HOUR, createAccount, createChapter, createSource } = require('../support')

const MINUTE = 60 * 1000
const [aaa, bbb] = ['aaa', 'bbb'].map((id) => createSource(id))
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index)

// lastSeen: nothing is scraped
const startServer = (server, { chapters = [], sources = [aaa, bbb], ...account }) =>
    server.start({ sources, chapters, accounts: [createAccount({ sources, lastSeen: 0, ...account })] })

async function openPopup (browser, chapterCount, options) {
    await browser.connect(ACCOUNT.key)
    const popup = await browser.openPopup(options)
    await expect.poll(async () => (await popup.chapters()).length).toBe(chapterCount)
    return popup
}

test('new chapters are grouped, old ones are sorted by date', async ({ server, api, browser1 }) => {
    await startServer(server, {
        chapters: [
            createChapter(aaa, 1, { age: 10 * DAY }),
            createChapter(aaa, 2, { age: 30 * HOUR }),
            createChapter(aaa, 3, { age: 2 * HOUR }),
            createChapter(aaa, 4, { age: HOUR }),
            createChapter(bbb, 7, { age: 11 * DAY }),
            createChapter(bbb, 8, { age: 20 * HOUR }),
            createChapter(bbb, 9, { age: 3 * HOUR })
        ],
        hiddenChapters: { 'madara.example--bbb--8': true }
    })
    const popup = await openPopup(browser1, 5)
    const { page } = popup
    await expect(page.getByText('New Chapters', { exact: true })).toBeVisible()
    await expect(page.getByText('Old Chapters', { exact: true })).toBeVisible()
    // oldest new chapter of each series first, then everything that was read
    const old = ['Story BBB - Ch. 8', 'Story AAA - Ch. 1', 'Story BBB - Ch. 7']
    expect(await popup.chapters()).toEqual(['Story AAA - Ch. 2', 'Story BBB - Ch. 9', ...old])
    await expect(popup.chapter('Story AAA', 2)).toContainText('+3')
    await expect(popup.chapter('Story BBB', 9)).not.toContainText('+')

    await popup.expand('Story AAA')
    await expect.poll(popup.chapters).toEqual(['Story AAA - Ch. 4', 'Story AAA - Ch. 3', 'Story AAA - Ch. 2', 'Story BBB - Ch. 9', ...old])
    await popup.markRead('Story AAA', 3)
    await expect.poll(popup.chapters).toEqual(['Story AAA - Ch. 4', 'Story AAA - Ch. 2', 'Story BBB - Ch. 9', 'Story AAA - Ch. 3', ...old])

    // a click opens the page of the chapter in a new tab and moves it to the old ones
    const opened = await popup.openChapter('Story AAA', 2)
    expect(opened.url()).toBe('https://madara.example/manga/aaa/chapter-2/')
    await expect.poll(popup.chapters).toEqual(['Story AAA - Ch. 4', 'Story BBB - Ch. 9', 'Story AAA - Ch. 3', 'Story BBB - Ch. 8', 'Story AAA - Ch. 2', ...old.slice(1)])
    await expect.poll(async () => Object.keys((await api.account()).hiddenChapters)).toHaveLength(3)

    await popup.hideAll()
    await expect(page.getByText('New Chapters', { exact: true })).toBeHidden()
    await expect(page.getByText('Hide all', { exact: true })).toBeHidden()
})

test('release dates: time for today, otherwise the day', async ({ server, browser1 }) => {
    const pad = (number) => String(number).padStart(2, '0')
    const today = new Date()
    const old = new Date(Date.now() - 20 * DAY)
    await startServer(server, { chapters: [createChapter(aaa, 1, { created: old.getTime() }), createChapter(aaa, 2, { created: today.getTime() })] })
    const popup = await openPopup(browser1, 2)
    await expect(popup.chapter('Story AAA', 1)).toContainText(`${pad(old.getDate())}.${pad(old.getMonth() + 1)}`)
    await expect(popup.chapter('Story AAA', 2)).toContainText(`${today.getHours()}:${pad(today.getMinutes())}`)
})

test('opening a locked chapter does not mark it as read, the eye does', async ({ server, traffic, browser1 }) => {
    await startServer(server, {
        chapters: [
            createChapter(aaa, 1, { age: HOUR }),
            createChapter(bbb, 5, { age: 10 * MINUTE, lockedUntil: Date.now() + 5 * HOUR }),
            createChapter(bbb, 6, { age: MINUTE, lockedUntil: Date.now() + 6 * HOUR })
        ]
    })
    const popup = await openPopup(browser1, 2)
    await expect(popup.lock('Story BBB', 5)).toHaveText(/^(4h 59m|5h 00m)$/)
    await expect.poll(popup.tabBadge).toBe('1')
    await expect.poll(browser1.badge).toBe('1')

    await popup.openChapter('Story BBB', 5)
    await popup.markRead('Story AAA', 1)
    await expect.poll(popup.unreadChapters).toEqual(['Story BBB - Ch. 5'])
    await expect.poll(popup.tabBadge).toBe('')
    await popup.markRead('Story BBB', 5)
    await expect.poll(popup.unreadChapters).toEqual(['Story BBB - Ch. 6'])
    await expect.poll(traffic.operations).toEqual(['aaa--1', 'bbb--5'].map((id) => ({ type: 'read', id: `madara.example--${id}` })))
})

test('scrolling loads all old chapters', async ({ server, browser1 }) => {
    const sources = [aaa]
    const chapters = range(1, 400).map((number) => createChapter(aaa, number, { age: (500 - number) * HOUR }))
    await startServer(server, { sources, chapters: [...chapters, createChapter(aaa, 401, { age: HOUR })] })
    await browser1.connect(ACCOUNT.key)
    const popup = await browser1.openPopup()
    await expect(popup.chapter('Story AAA', 401)).toBeVisible()
    await expect(popup.chapter('Story AAA', 400)).toBeVisible()
    const { page } = popup
    const topLink = page.getByText(/^Top/)
    await expect(topLink).toBeHidden()

    const seen = new Set()
    await expect.poll(async () => {
        (await popup.scrollFeed()).forEach((name) => seen.add(name))
        return seen.size
    }, { timeout: 20000 }).toBe(401)
    expect([...seen].sort()).toEqual(range(1, 401).map((number) => `Story AAA - Ch. ${number}`).sort())

    await expect(popup.chapterLink('Story AAA', 401)).not.toBeInViewport()
    await topLink.click()
    await expect(popup.chapterLink('Story AAA', 401)).toBeInViewport()
    await expect(topLink).toBeHidden()
})

test('the feed is refreshed on click and every minute', async ({ server, api, sites, browser1 }) => {
    await server.start({ accounts: [createAccount()] })
    const series = sites.madara.addSeries({ slug: 'my-story', chapters: [{ number: 1, age: HOUR }] })
    await api.follow(series.source)
    const popup = await openPopup(browser1, 1, { fakeClock: true })
    await expect(popup.refreshTimer).toBeVisible()

    series.addChapter(2)
    await server.scrape()
    await popup.refreshTimer.click()
    await expect.poll(popup.tabBadge).toBe('2')

    series.addChapter(3)
    await server.scrape()
    await popup.advance(61 * 1000)
    await expect.poll(popup.tabBadge).toBe('3')
})

test('a large account: everything can be reached and the position is kept', async ({ server, browser1 }) => {
    test.setTimeout(60 * 1000)
    const sources = range(1, 200).map((number) => createSource(`s${number}`, { title: `Large ${String(number).padStart(3, 0)}` }))
    // 1 new chapter of each series, 1300 old ones
    const chapters = range(1, 1500).map((index) => {
        const source = sources[index % 200]
        const isNew = index > 1300
        return createChapter(source, Math.floor(index / 200) + 1, { age: (isNew ? 0 : 4 * DAY) + (1500 - index) * 10 * MINUTE })
    })
    await startServer(server, { sources, chapters })
    await browser1.connect(ACCOUNT.key)
    const popup = await browser1.openPopup()
    await expect.poll(popup.tabBadge).toBe('200')
    await expect.poll(browser1.badge).toBe('99+')

    const expected = chapters.map(({ title, chapter }) => `${title} - Ch. ${chapter}`).sort()
    const seen = new Set()
    await expect.poll(async () => {
        // the server slows down after 50 requests within 30 seconds
        await server.advance(30 * 1000)
        ;(await popup.scrollFeed()).forEach((name) => seen.add(name))
        return seen.size
    }, { timeout: 45000, intervals: [50] }).toBe(1500)
    expect([...seen].sort()).toEqual(expected)

    // marking a chapter in the middle as read doesn't move the list
    await popup.page.getByText(/^Top/).click()
    const names = await popup.unreadChapters()
    const [title, number] = names[100].split(' - Ch. ')
    const neighbor = popup.chapterLink(...names[103].split(' - Ch. '))
    await popup.chapterLink(title, number).scrollIntoViewIfNeeded()
    await popup.markRead(title, number)
    await expect.poll(popup.tabBadge).toBe('199')
    await expect(neighbor).toBeInViewport()
})

test('B3: an old chapter stays visible after it was opened', async ({ server, browser1 }) => {
    await startServer(server, { chapters: [createChapter(aaa, 1, { age: 10 * DAY }), createChapter(aaa, 2, { age: 9 * DAY })] })
    const popup = await openPopup(browser1, 2)
    expect(await popup.isReadable(popup.chapter('Story AAA', 1))).toBe(true)
    await popup.openChapter('Story AAA', 1)
    expect(await popup.isReadable(popup.chapter('Story AAA', 2))).toBe(true)
    expect(await popup.isReadable(popup.chapter('Story AAA', 1))).toBe(true)
})

test('B20: chapters with the same date are sorted by their number', async ({ server, browser1 }) => {
    const created = Date.now() - HOUR
    await startServer(server, { sources: [aaa], chapters: [8, 9, 10, 11].map((number) => createChapter(aaa, number, { created })) })
    const popup = await openPopup(browser1, 1)
    await popup.page.getByText('+4', { exact: true }).click()
    await expect.poll(async () => (await popup.chapters()).length).toBe(4)
    // B20: db.js compares the numbers as text, so chapter 10 is the "oldest" one
    test.fail()
    expect(await popup.chapters()).toEqual([11, 10, 9, 8].map((number) => `Story AAA - Ch. ${number}`))
})

test('B21: nothing is requested at the end of a complete list', async ({ server, traffic, browser1 }) => {
    await startServer(server, { chapters: range(1, 40).map((number) => createChapter(aaa, number, { age: (500 - number) * HOUR })) })
    await browser1.connect(ACCOUNT.key)
    const popup = await browser1.openPopup()
    await expect(popup.chapter('Story AAA', 40)).toBeVisible()
    const list = popup.page.locator('ul')
    for (let count = 0; count < 5; count++) {
        await list.evaluate((element) => {
            element.scrollTop = 0
        })
        expect(await popup.scrollFeed()).toContain('Story AAA - Ch. 1')
        await expect.poll(() => traffic.requests.every(({ status }) => status)).toBe(true)
    }
    const limits = traffic.sent('POST', '/api/urls/fetch').map(({ limit }) => limit)
    // B21: each scroll event at the end asks for 100 more chapters
    test.fail()
    expect(Math.max(...limits)).toBeLessThanOrEqual(250)
})
