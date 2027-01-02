// Changes in the popup, their sync with the account and other browsers
const { test, expect, ACCOUNT, DAY, HOUR, createAccount, createChapter, createSource } = require('../support')

const sources = ['aaa', 'bbb', 'ccc'].map((id) => createSource(id))
// two unread chapters of each series
const chapters = sources.flatMap((source, index) => [1, 2].map((number) => createChapter(source, number, { age: DAY / number + index * 1000 })))
const readId = (number) => `madara.example--aaa--${number}`
const getReadChapters = async (api) => Object.keys((await api.account()).hiddenChapters).sort()

const startServer = (server) => server.start({ sources, chapters, accounts: [createAccount({ sources, lastSeen: 0 })] })

async function openPopup (browser, unread = '6') {
    await browser.connect(ACCOUNT.key)
    const popup = await browser.openPopup()
    await expect.poll(popup.tabBadge).toBe(unread)
    return popup
}

test('marking chapters as read', async ({ server, api, browser1 }) => {
    await startServer(server)
    const popup = await openPopup(browser1)
    await expect.poll(browser1.badge).toBe('6')
    await popup.markRead('Story AAA', 1)
    await expect.poll(popup.unreadChapters).toEqual(['Story AAA - Ch. 2', 'Story BBB - Ch. 1', 'Story CCC - Ch. 1'])
    await expect.poll(browser1.badge).toBe('5')
    await expect.poll(() => getReadChapters(api)).toEqual([readId(1)])

    // opening a chapter has the same effect
    await popup.chapterLink('Story AAA', 2).click()
    await popup.page.bringToFront()
    await expect.poll(popup.unreadChapters).toEqual(['Story BBB - Ch. 1', 'Story CCC - Ch. 1'])
    await expect.poll(() => getReadChapters(api)).toEqual([readId(1), readId(2)])

    await popup.hideAll()
    await expect.poll(popup.unreadChapters).toEqual([])
    await expect.poll(popup.tabBadge).toBe('')
    await expect.poll(browser1.badge).toBe('')
    await expect.poll(async () => (await api.account()).hide).toBeGreaterThan(Date.now() - 13 * HOUR)
    await popup.reload()
    await expect.poll(popup.chapters).toHaveLength(6)
    expect(await popup.unreadChapters()).toEqual([])
})

test('unfollowing several series and closing the popup at once', async ({ server, api, browser1 }) => {
    await startServer(server)
    const popup = await openPopup(browser1)
    await popup.showStories()
    await popup.unfollow('Story AAA')
    await popup.unfollow('Story BBB')
    await expect.poll(popup.stories).toEqual(['Story CCC'])
    await popup.page.close()
    await expect.poll(api.followed).toEqual(['ccc'])
    await expect.poll(browser1.badge).toBe('2')

    // nothing returns with the next refresh
    const next = await openPopup(browser1, '2')
    expect(await next.chapters()).toEqual(['Story CCC - Ch. 1'])
})

test('a browser with outdated data does not undo the changes of another one', async ({ server, api, openBrowser }) => {
    await startServer(server)
    const [browserA, browserB] = [await openBrowser(), await openBrowser()]
    const [popupA, popupB] = [await openPopup(browserA), await openPopup(browserB)]
    await popupA.markRead('Story CCC', 1)
    await popupA.showStories()
    await popupA.unfollow('Story AAA')
    await expect.poll(api.followed).toEqual(['bbb', 'ccc'])

    // B still shows the old list and sends its own change
    await popupB.showStories()
    expect(await popupB.stories()).toEqual(['Story AAA', 'Story BBB', 'Story CCC'])
    await popupB.unfollow('Story BBB')
    await expect.poll(popupB.stories).toEqual(['Story CCC'])
    expect(await api.followed()).toEqual(['ccc'])

    for (const browser of [browserA, browserB]) {
        await browser.runAlarms()
        await expect.poll(browser.badge).toBe('1')
    }
    await expect.poll(popupA.stories).toEqual(['Story CCC'])
})

test('changes without connection are sent by the next start of the browser', async ({ server, api, openBrowser }) => {
    await startServer(server)
    const browser = await openBrowser()
    const popup = await openPopup(browser)
    await server.stop()
    await popup.markRead('Story AAA', 1)
    await popup.showStories()
    await popup.unfollow('Story BBB')
    await expect.poll(browser.badge).toBe('3')
    await browser.context.close()

    await server.start()
    // the account was changed in the meantime
    await api.sync([{ type: 'read', id: readId(2) }])
    const next = await openBrowser({ profile: browser.profile })
    await next.runAlarms()
    await expect.poll(api.followed).toEqual(['aaa', 'ccc'])
    expect(await getReadChapters(api)).toEqual([readId(1), readId(2)])
    await expect.poll(next.badge).toBe('2')
})

test('an account that got lost on the server is restored', async ({ server, api, browser1 }) => {
    await startServer(server)
    const popup = await openPopup(browser1)
    await popup.markRead('Story AAA', 1)
    await expect.poll(() => getReadChapters(api)).toEqual([readId(1)])
    await server.restart({ sources })
    await browser1.runAlarms()
    await expect.poll(async () => (await api.get(`/links/${ACCOUNT.key}`)).status).toBe(200)
    expect(await api.followed()).toEqual(['aaa', 'bbb', 'ccc'])
    expect(await getReadChapters(api)).toEqual([readId(1)])
})
