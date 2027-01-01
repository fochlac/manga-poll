const { test, expect, ACCOUNT, DAY, HOUR, createAccount, createChapter, createSource } = require('../support')

const ids = ['aaa', 'bbb', 'ccc', 'ddd', 'eee']
const sources = ids.map((id) => createSource(id))
const titles = (...ids) => ids.map((id) => `Story ${id.toUpperCase()}`)

// Two unread chapters for each of the five followed series
const startServer = (server, account) => server.start({
    sources,
    chapters: sources.flatMap((source, index) => [
        createChapter(source, 1, { age: 2 * DAY + index * 1000 }),
        createChapter(source, 2, { age: HOUR + index * 1000 })
    ]),
    accounts: [createAccount({ sources, ...account })]
})

// Opens the popup of a browser that is connected to the account and waits for its content
async function openConnectedPopup (browser, unread = '10') {
    await browser.connect(ACCOUNT.key)
    const popup = await browser.openPopup()
    await expect.poll(popup.tabBadge).toBe(unread)
    return popup
}

test('a new browser shows the account of the synced storage', async ({ server, browser1 }) => {
    await startServer(server, { hiddenChapters: { 'madara.example--aaa--1': true } })
    const popup = await openConnectedPopup(browser1, '9')

    await expect.poll(browser1.badge).toBe('9')
    // the oldest unread chapter of each series
    expect(await popup.unreadChapters()).toEqual([
        'Story AAA - Ch. 2', 'Story BBB - Ch. 1', 'Story CCC - Ch. 1', 'Story DDD - Ch. 1', 'Story EEE - Ch. 1'
    ])
    await popup.showStories()
    await expect.poll(popup.stories).toEqual(titles(...ids))
})

test('connecting with the key replaces the local data', async ({ server, api, sites, browser1 }) => {
    await startServer(server)
    const series = sites.madara.addSeries({ slug: 'local-story', chapters: [1] })
    const page = await browser1.openPage(series.url)
    await page.getByText('Track Updates').dispatchEvent('click')
    const popup = await browser1.openPopup()
    await popup.showStories()
    await expect.poll(popup.stories).toEqual(['Local Story'])

    await popup.connect(ACCOUNT.key)
    await expect.poll(popup.stories).toEqual(titles(...ids))
    await expect.poll(popup.tabBadge).toBe('10')
    expect(await api.followed()).toEqual(ids)
})

test('following a series on its page', async ({ server, api, sites, browser1 }) => {
    await startServer(server)
    const popup = await openConnectedPopup(browser1)
    const series = sites.madara.addSeries({ slug: 'my-story', chapters: [{ number: 1, age: 2 * HOUR }, { number: 2, age: HOUR }] })

    const page = await browser1.openPage(series.url)
    await page.getByText('Track Updates').dispatchEvent('click')
    await expect(page.getByText('Track Updates')).toBeHidden()

    await expect.poll(async () => (await api.account()).sources.map(({ title }) => title)).toEqual([...titles(...ids), 'My Story'])
    await expect.poll(popup.tabBadge).toBe('12')
    await expect.poll(popup.unreadChapters).toContain('My Story - Ch. 1')
    await expect.poll(browser1.badge).toBe('12')
})

test('a series is not added if the server is unavailable', async ({ server, sites, browser1 }) => {
    await startServer(server)
    const popup = await openConnectedPopup(browser1)
    const series = sites.madara.addSeries({ slug: 'my-story', chapters: [1] })
    const page = await browser1.openPage(series.url)
    await page.getByText('Track Updates').waitFor({ state: 'attached' })

    await server.stop()
    await page.getByText('Track Updates').dispatchEvent('click')
    // The button offers a retry. The explanation is missing: bookmark-banner.js calls div.getElementById(), which doesn't exist.
    await expect(page.getByText('Retry')).toBeAttached()
    await popup.showStories()
    expect(await popup.stories()).toEqual(titles(...ids))

    await server.start()
    await page.getByText('Retry').dispatchEvent('click')
    await expect.poll(popup.stories).toEqual(['My Story', ...titles(...ids)])
})

test('unfollowing several series quickly', async ({ server, api, browser1 }) => {
    await startServer(server)
    const popup = await openConnectedPopup(browser1)
    await popup.showStories()
    for (const title of titles('aaa', 'bbb', 'ccc')) {
        await popup.unfollow(title)
    }
    await expect.poll(popup.stories).toEqual(titles('ddd', 'eee'))
    await expect.poll(api.followed).toEqual(['ddd', 'eee'])

    // the chapters are gone as well
    await popup.showFeed()
    await expect.poll(popup.unreadChapters).toEqual(['Story DDD - Ch. 1', 'Story EEE - Ch. 1'])
    await expect.poll(browser1.badge).toBe('4')

    // and they don't return with the next refresh
    await popup.reload()
    await expect.poll(popup.unreadChapters).toEqual(['Story DDD - Ch. 1', 'Story EEE - Ch. 1'])
    expect(await api.followed()).toEqual(['ddd', 'eee'])
})

test('the change is sent if the popup is closed right after unfollowing', async ({ server, api, browser1 }) => {
    await startServer(server)
    const popup = await openConnectedPopup(browser1)
    await popup.showStories()
    await popup.unfollow('Story AAA')
    await expect.poll(popup.stories).not.toContain('Story AAA')
    await popup.close()

    await expect.poll(api.followed).toEqual(['bbb', 'ccc', 'ddd', 'eee'])
    const next = await browser1.openPopup()
    await next.showStories()
    await expect.poll(next.stories).toEqual(titles('bbb', 'ccc', 'ddd', 'eee'))
})

test('unfollowing in the details', async ({ server, api, browser1 }) => {
    await startServer(server)
    const popup = await openConnectedPopup(browser1)
    await popup.showStories()
    await popup.openDetails('Story CCC')
    await popup.unfollowInDetails()
    await expect.poll(popup.stories).toEqual(titles('aaa', 'bbb', 'ddd', 'eee'))
    await expect.poll(api.followed).toEqual(['aaa', 'bbb', 'ddd', 'eee'])
})

test('marking chapters as read', async ({ server, api, browser1 }) => {
    await startServer(server, { sources: ['aaa', 'bbb'] })
    const { hide } = await api.account()
    const popup = await openConnectedPopup(browser1, '4')

    await popup.markRead('Story AAA', 1)
    await expect.poll(popup.unreadChapters).toEqual(['Story AAA - Ch. 2', 'Story BBB - Ch. 1'])
    await expect.poll(async () => (await api.account()).hiddenChapters).toEqual({ 'madara.example--aaa--1': true })
    await expect.poll(browser1.badge).toBe('3')

    // opening a chapter has the same effect
    await popup.chapterLink('Story AAA', 2).click()
    await popup.page.bringToFront()
    await expect.poll(popup.unreadChapters).toEqual(['Story BBB - Ch. 1'])
    await popup.markRead('Story BBB', 1)
    await expect.poll(popup.unreadChapters).toEqual(['Story BBB - Ch. 2'])
    await expect.poll(async () => Object.keys((await api.account()).hiddenChapters)).toHaveLength(3)
    expect((await api.account()).hide).toBe(hide)

    // the last one moves the timestamp instead
    await popup.markRead('Story BBB', 2)
    await expect.poll(popup.unreadChapters).toEqual([])
    await expect.poll(async () => (await api.account()).hiddenChapters).toEqual({})
    expect((await api.account()).hide).toBeGreaterThan(hide)
    await expect.poll(browser1.badge).toBe('')
    expect(await popup.chapters()).toHaveLength(4)
})

test('hide all', async ({ server, api, browser1 }) => {
    await startServer(server, { hiddenChapters: { 'madara.example--aaa--1': true } })
    const popup = await openConnectedPopup(browser1, '9')
    await popup.hideAll()

    await expect.poll(popup.unreadChapters).toEqual([])
    expect(await popup.chapters()).toHaveLength(10)
    await expect.poll(popup.tabBadge).toBe('')
    await expect.poll(browser1.badge).toBe('')
    const latest = Math.max(...(await api.chapters('aaa')).map(({ created }) => created))
    await expect.poll(async () => (await api.account()).hide).toBe(latest + 1)
    expect((await api.account()).hiddenChapters).toEqual({})
})

test('a browser with outdated data does not undo the changes of another one', async ({ server, api, openBrowser }) => {
    await startServer(server)
    const [browserA, browserB] = [await openBrowser(), await openBrowser()]
    const [popupA, popupB] = [await openConnectedPopup(browserA), await openConnectedPopup(browserB)]

    await popupA.showStories()
    await popupA.unfollow('Story AAA')
    await popupA.unfollow('Story BBB')
    await expect.poll(api.followed).toEqual(['ccc', 'ddd', 'eee'])

    // B still shows the old list and sends its own changes
    await popupB.showStories()
    expect(await popupB.stories()).toEqual(titles(...ids))
    await popupB.unfollow('Story CCC')
    await expect.poll(popupB.stories).toEqual(titles('ddd', 'eee'))
    await expect.poll(api.followed).toEqual(['ddd', 'eee'])

    await popupA.reload()
    await popupA.showStories()
    await expect.poll(popupA.stories).toEqual(titles('ddd', 'eee'))
    expect(await api.followed()).toEqual(['ddd', 'eee'])
})

test('changes are kept while the server is down and sent later', async ({ server, api, browser1 }) => {
    await startServer(server)
    const popup = await openConnectedPopup(browser1)
    await server.stop()

    await popup.markRead('Story BBB', 1)
    await popup.showStories()
    await popup.unfollow('Story AAA')
    await expect.poll(popup.stories).toEqual(titles('bbb', 'ccc', 'ddd', 'eee'))
    // neither lost by closing the popup nor by a failed refresh
    await popup.close()
    await browser1.runAlarms()
    const next = await browser1.openPopup()
    await next.showStories()
    await expect.poll(next.stories).toEqual(titles('bbb', 'ccc', 'ddd', 'eee'))
    await next.close()

    await server.start()
    expect(await api.followed()).toEqual(ids)
    await browser1.runAlarms()
    await expect.poll(api.followed).toEqual(['bbb', 'ccc', 'ddd', 'eee'])
    expect((await api.account()).hiddenChapters).toEqual({ 'madara.example--bbb--1': true })
    await expect.poll(browser1.badge).toBe('7')
})

test('a deleted account disconnects the browser, but keeps the series', async ({ server, api, browser1 }) => {
    await startServer(server)
    const popup = await openConnectedPopup(browser1)
    await api.delete(`/links/${ACCOUNT.key}`)
    await browser1.runAlarms()

    await expect.poll(async () => (await browser1.readStorage('sync')).link).toBeNull()
    await popup.showStories()
    expect(await popup.stories()).toEqual(titles(...ids))
    await popup.openSettings()
    await expect(popup.page.getByText('Unlinked')).toBeVisible()
})

test('an account that got lost on the server is restored', async ({ server, api, browser1 }) => {
    await startServer(server, { hiddenChapters: { 'madara.example--aaa--1': true } })
    await openConnectedPopup(browser1, '9')
    await server.restart({ sources })
    await browser1.runAlarms()

    await expect.poll(async () => (await api.sync([])).status).toBe(200)
    expect(await api.account()).toMatchObject({ key: ACCOUNT.key, hiddenChapters: { 'madara.example--aaa--1': true } })
    expect(await api.followed()).toEqual(ids)
})
