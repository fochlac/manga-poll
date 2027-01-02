// Lists of new and old chapters. Marking as read is tested in extension-sync.spec.js.
const { test, expect, ACCOUNT, DAY, HOUR, createAccount, createChapter, createSource } = require('../support')

const [aaa, bbb] = ['aaa', 'bbb'].map((id) => createSource(id))

// lastSeen: nothing is scraped
async function openPopup ({ server, browser1 }, chapters, options) {
    await server.start({ sources: [aaa, bbb], chapters, accounts: [createAccount({ sources: [aaa, bbb], lastSeen: 0 })] })
    await browser1.connect(ACCOUNT.key)
    return browser1.openPopup(options)
}

test('new chapters are grouped, old ones are sorted by date', async ({ server, browser1 }) => {
    const oldDate = new Date(Date.now() - 10 * DAY)
    const popup = await openPopup({ server, browser1 }, [
        createChapter(aaa, 1, { created: oldDate.getTime() }),
        createChapter(aaa, 2, { age: 30 * HOUR }),
        createChapter(aaa, 3, { age: 2 * HOUR }),
        createChapter(aaa, 4, { age: HOUR }),
        createChapter(bbb, 7, { age: 11 * DAY }),
        createChapter(bbb, 8, { age: 9 * DAY }),
        createChapter(bbb, 9, { age: 3 * HOUR })
    ])
    // oldest new chapter of each series first, then everything that was read
    const old = ['Story BBB - Ch. 8', 'Story AAA - Ch. 1', 'Story BBB - Ch. 7']
    await expect.poll(popup.chapters).toEqual(['Story AAA - Ch. 2', 'Story BBB - Ch. 9', ...old])
    await expect(popup.chapter('Story AAA', 1)).toContainText(`${oldDate.getDate()}.${String(oldDate.getMonth() + 1).padStart(2, 0)}`)

    await popup.expand('Story AAA')
    await expect.poll(popup.chapters).toEqual(['Story AAA - Ch. 4', 'Story AAA - Ch. 3', 'Story AAA - Ch. 2', 'Story BBB - Ch. 9', ...old])
    const [opened] = await Promise.all([browser1.context.waitForEvent('page'), popup.chapterLink('Story AAA', 3).click()])
    await expect.poll(() => opened.url()).toBe('https://madara.example/manga/aaa/chapter-3/')
    await popup.page.bringToFront()
    await expect.poll(popup.chapters).toEqual(['Story AAA - Ch. 4', 'Story AAA - Ch. 2', 'Story BBB - Ch. 9', 'Story AAA - Ch. 3', ...old])
})

test('scrolling loads all old chapters', async ({ server, browser1 }) => {
    const popup = await openPopup({ server, browser1 }, Array.from({ length: 500 }, (_, index) =>
        createChapter(aaa, index + 1, { age: (index < 400 ? 10 * DAY : DAY) - index * 1000 })))
    await expect.poll(popup.tabBadge).toBe('100')
    await expect.poll(browser1.badge).toBe('99+')
    await expect.poll(async () => {
        await popup.page.locator('ul').evaluate((list) => list.scrollTo(0, list.scrollHeight))
        return popup.chapters()
    }).toHaveLength(401)
    await expect(popup.chapterLink('Story AAA', 1)).toBeInViewport()

    await popup.page.getByText(/^Top/).click()
    await expect(popup.chapterLink('Story AAA', 401)).toBeInViewport()
})

test('a chapter that has to be bought shows a coin and doesn\'t count', async ({ server, browser1 }) => {
    const popup = await openPopup({ server, browser1 }, [
        // the first one became free later than the second one was released
        createChapter(aaa, 1, { age: HOUR }), createChapter(aaa, 2, { age: 2 * HOUR, lockedUntil: 8.64e15 }),
        createChapter(bbb, 1, { age: 2 * HOUR, lockedUntil: 8.64e15 })
    ])
    await expect(popup.page.getByTitle('Has to be bought until it becomes free')).toHaveCount(1)
    await expect(popup.chapterLink('Story AAA', 1)).toBeVisible()
    await expect.poll(popup.tabBadge).toBe('1')
})

test('a locked chapter shows the remaining time and counts when the lock ends', async ({ server, browser1 }) => {
    const popup = await openPopup({ server, browser1 }, [
        createChapter(aaa, 1, { age: HOUR }), createChapter(bbb, 1, { age: HOUR, lockedUntil: Date.now() + 5 * HOUR })
    ], { fakeClock: true })
    await expect(popup.lock('Story BBB', 1)).toHaveText(/^(4h 59m|5h 00m)$/)
    await expect.poll(popup.tabBadge).toBe('1')
    await expect.poll(browser1.badge).toBe('1')
    // opening it doesn't mark it as read
    await popup.chapterLink('Story BBB', 1).click()
    await popup.page.bringToFront()
    await popup.markRead('Story AAA', 1)
    await expect.poll(popup.unreadChapters).toEqual(['Story BBB - Ch. 1'])
    await expect.poll(browser1.badge).toBe('')

    // no request is necessary to unlock it
    await server.stop()
    await popup.advance(6 * HOUR)
    await expect(popup.lock('Story BBB', 1)).toHaveCount(0)
    await expect.poll(popup.tabBadge).toBe('1')
    await browser1.advance(6 * HOUR)
    await browser1.runAlarms()
    await expect.poll(browser1.badge).toBe('1')
})

test('new chapters are loaded on click, every minute and by the alarm of the extension', async ({ server, api, sites, browser1 }) => {
    await server.start({ accounts: [createAccount()] })
    const series = sites.madara.addSeries({ slug: 'my-story', chapters: [1] })
    await api.follow(series.source)
    await browser1.connect(ACCOUNT.key)
    const popup = await browser1.openPopup({ fakeClock: true })
    await expect.poll(popup.tabBadge).toBe('1')

    series.addChapter(2)
    await server.scrape()
    await popup.refreshTimer.click()
    await expect.poll(popup.tabBadge).toBe('2')

    series.addChapter(3)
    await server.scrape()
    await popup.advance(61 * 1000)
    await expect.poll(popup.tabBadge).toBe('3')

    await popup.page.close()
    series.addChapter(4)
    await server.scrape()
    await browser1.runAlarms()
    await expect.poll(browser1.badge).toBe('4')
})
