// Work of the service worker while the popup is closed, and the banner of the popup
const { test, expect, ACCOUNT, HOUR, createAccount, createChapter, createSource } = require('../support')
const { mangaSites, ordinaryPages, openReaderPage, openReaderPages } = require('../support/pages')

const MINUTE = 60 * 1000
const aaa = createSource('aaa')
const bbb = createSource('bbb')

async function connect (browser, badge) {
    await browser.connect(ACCOUNT.key)
    await browser.runAlarms()
    await expect.poll(browser.badge).toBe(badge)
}

test('the badge is updated by the alarm', async ({ server, api, sites, browser1 }) => {
    await server.start({ accounts: [createAccount()] })
    const series = sites.madara.addSeries({ slug: 'my-story', chapters: [{ number: 1, age: HOUR }] })
    const { id } = await api.follow(series.source)
    await connect(browser1, '1')
    expect(await browser1.tooltip()).toBe('1 chapters available.')

    series.addChapter(2)
    await server.scrape()
    await browser1.runAlarms()
    await expect.poll(browser1.badge).toBe('2')

    // changes of other clients
    await api.sync([{ type: 'read', id: `madara.example--${id}--1` }])
    await browser1.runAlarms()
    await expect.poll(browser1.badge).toBe('1')
    await api.sync([{ type: 'unfollow', id }])
    await browser1.runAlarms()
    await expect.poll(browser1.badge).toBe('')
    expect(await browser1.tooltip()).toBe('No new chapters available.')
})

test('the badge counts up to 99 chapters', async ({ server, browser1 }) => {
    const chapters = Array.from({ length: 100 }, (_, index) => createChapter(aaa, index + 1, { age: (200 - index) * MINUTE }))
    await server.start({ sources: [aaa], chapters, accounts: [createAccount({ sources: [aaa], lastSeen: 0 })] })
    await connect(browser1, '99+')
    expect(await browser1.tooltip()).toBe('100 chapters available.')
    const popup = await browser1.openPopup()
    await expect.poll(popup.tabBadge).toBe('100')
    await popup.markRead('Story AAA', 1)
    await expect.poll(browser1.badge).toBe('99')
})

test('a locked chapter is counted after the lock has ended', async ({ server, browser1 }) => {
    await server.start({
        sources: [aaa],
        chapters: [createChapter(aaa, 1, { age: HOUR }), createChapter(aaa, 2, { lockedUntil: Date.now() + HOUR })],
        accounts: [createAccount({ sources: [aaa], lastSeen: 0 })]
    })
    await connect(browser1, '1')
    // nothing has to be loaded for it
    await server.stop()
    await browser1.advance(HOUR + MINUTE)
    await browser1.runAlarms()
    await expect.poll(browser1.badge).toBe('2')
})

test('changes are sent by the next start of the browser', async ({ server, api, openBrowser }) => {
    await server.start({
        sources: [aaa, bbb],
        chapters: [1, 2].flatMap((number) => [aaa, bbb].map((source) => createChapter(source, number, { age: (3 - number) * HOUR }))),
        accounts: [createAccount({ sources: [aaa, bbb], lastSeen: 0 })]
    })
    const browser = await openBrowser()
    await connect(browser, '4')
    const popup = await browser.openPopup()
    await expect.poll(popup.tabBadge).toBe('4')
    await server.stop()
    await popup.markRead('Story AAA', 1)
    await expect.poll(browser.badge).toBe('3')
    await popup.showStories()
    await popup.unfollow('Story BBB')
    await expect.poll(browser.badge).toBe('1')
    await browser.close()

    await server.start()
    // the account was changed in the meantime
    await api.sync([{ type: 'read', id: 'madara.example--aaa--2' }])
    const next = await openBrowser({ profile: browser.profile })
    expect(await api.followed()).toEqual(['aaa', 'bbb'])
    await next.runAlarms()
    await expect.poll(api.followed).toEqual(['aaa'])
    expect(Object.keys((await api.account()).hiddenChapters).sort()).toEqual(['madara.example--aaa--1', 'madara.example--aaa--2'])
    await expect.poll(next.badge).toBe('')
})

test('the popup offers to follow the series of the current page', async ({ server, api, traffic, browser1 }) => {
    const madara = { id: 'madara', created: 1, ...mangaSites.madara.source }
    await server.start({ sources: [madara, aaa], chapters: [createChapter(madara, 1, { age: HOUR })], accounts: [createAccount({ sources: [aaa], lastSeen: 0 })] })
    await connect(browser1, '')
    const { page } = await openReaderPage(browser1, mangaSites.madara.series)
    const popup = await browser1.openPopupOver(page)
    const question = popup.page.getByText('Do you want to start tracking "Solo Hero"?')
    await expect(question).toBeVisible()
    await popup.page.bringToFront()

    traffic.fail('POST', '/api/sources')
    await popup.page.getByText('Follow', { exact: true }).click()
    await expect(popup.page.getByText('Unable to track "Solo Hero".')).toBeVisible()
    traffic.restore()
    await popup.page.getByText('Retry', { exact: true }).click()
    await expect(popup.page.getByText('"Solo Hero"')).toBeHidden()
    expect(traffic.sent('POST', '/api/sources').pop()).toEqual(mangaSites.madara.source)
    await expect.poll(api.followed).toEqual(['aaa', 'madara'])
    await expect.poll(popup.unreadChapters).toEqual(['Solo Hero - Ch. 1'])
    await expect.poll(browser1.badge).toBe('1')
    await popup.close()

    // neither for a followed series nor for other pages
    const pages = await openReaderPages(browser1, [mangaSites.madara.series, ordinaryPages['only the words']])
    for (const { page } of pages) {
        const popup = await browser1.openPopupOver(page)
        await expect.poll(popup.unreadChapters).toEqual(['Solo Hero - Ch. 1'])
        await popup.page.bringToFront()
        // opening the details takes longer than checking the page
        await popup.showStories()
        await popup.openDetails('Solo Hero')
        await expect.poll(popup.detailChapters).toEqual(['Ch. 1'])
        await expect(popup.page.getByText('Do you want to start tracking')).toHaveCount(0)
        await popup.close()
    }
})
