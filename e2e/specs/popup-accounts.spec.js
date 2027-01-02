// Create, connect and remove an account in the popup. See web-accounts.spec.js for links with ?link=
const { test, expect, ACCOUNT, WRONG_KEY, HOUR, createAccount, createChapter, createSource } = require('../support')

const sources = ['aaa', 'bbb'].map((id) => createSource(id))
const titles = ['Story AAA', 'Story BBB']
const chapters = sources.flatMap((source) => [1, 2].map((number) => createChapter(source, number, { age: (3 - number) * HOUR })))
const LOCAL_TITLE = 'Story LOCAL'
const local = createSource('local')
const formatKey = (key) => key.replace(/(\d{5})(?=\d)/g, '$1-')

// The account follows aaa and bbb, the series "local" is only known by the server
const startServer = (server) => server.start({
    sources: [...sources, local],
    chapters: [...chapters, createChapter(local, 1, { age: 2 * HOUR }), createChapter(local, 2, { age: HOUR })],
    accounts: [createAccount({ sources, hiddenChapters: { [chapters[0].id]: true }, lastSeen: 0 })]
})

// A browser without account, which follows "local"
const openUnlinked = (openBrowser) => openBrowser({ sync: { hide: Date.now() - 24 * HOUR }, local: { sources: [local] } })

async function getStories (popup) {
    await popup.showStories()
    return popup.stories()
}

test('a new account contains the local data and can be used in another browser', async ({ server, api, openBrowser }) => {
    await startServer(server)
    const browser = await openUnlinked(openBrowser)
    const popup = await browser.openPopup()
    await expect.poll(popup.tabBadge).toBe('2')
    await popup.markRead(LOCAL_TITLE, 1)
    await expect.poll(popup.tabBadge).toBe('1')

    await popup.openSettings()
    expect(await popup.linkNumber()).toBe('Unlinked')
    await popup.clickButton('Generate')
    await expect.poll(popup.linkNumber).toMatch(/^\d{5}-\d{5}-\d{5}$/)
    const key = (await popup.linkNumber()).replace(/-/g, '')
    await expect(popup.page.getByText(`https://manga.fochlac.com?link=${key}`)).toBeVisible()
    await expect(popup.page.getByRole('button', { name: 'Generate' })).toBeHidden()
    expect(await api.account(key)).toMatchObject({ sources: [{ id: 'local' }], hiddenChapters: { 'madara.example--local--1': true } })

    // both use the same account now
    const other = await openBrowser()
    const otherPopup = await other.openPopup()
    await otherPopup.connect(formatKey(key).replace(/-/g, ''))
    await expect.poll(otherPopup.linkNumber).toBe(formatKey(key))
    await otherPopup.closeOverlay('Settings')
    await expect.poll(otherPopup.unreadChapters).toEqual([`${LOCAL_TITLE} - Ch. 2`])
    await otherPopup.markRead(LOCAL_TITLE, 2)
    await expect.poll(other.badge).toBe('')
    await expect.poll(async () => (await api.account(key)).hide).toBeGreaterThan(Date.now() - 2 * HOUR)
    await browser.runAlarms()
    await expect.poll(browser.badge).toBe('')
})

test('a wrong key changes nothing', async ({ server, api, openBrowser }) => {
    await startServer(server)
    const popup = await (await openUnlinked(openBrowser)).openPopup()
    await expect.poll(popup.tabBadge).toBe('2')
    const error = popup.page.getByText('Error while linking')
    await popup.connect(WRONG_KEY)
    await expect(error).toBeVisible()
    expect(await popup.linkNumber()).toBe('Unlinked')
    await popup.submitKey('12345')
    await expect(error).toBeVisible()
    await popup.closeOverlay('Settings')
    expect(await getStories(popup)).toEqual([LOCAL_TITLE])
    await expect.poll(popup.tabBadge).toBe('2')

    await popup.openSettings()
    await popup.submitKey(ACCOUNT.key)
    await expect.poll(popup.linkNumber).toBe(formatKey(ACCOUNT.key))
    await expect(error).toBeHidden()
    await popup.closeOverlay('Settings')
    await expect.poll(popup.stories).toEqual(titles)
    await expect.poll(popup.tabBadge).toBe('3')
    expect(await api.followed()).toEqual(['aaa', 'bbb'])
})

test('a key can be entered in three parts', async ({ server, browser1 }) => {
    await startServer(server)
    const popup = await browser1.openPopup()
    await popup.openSettings()
    // the focus moves to the next field
    await popup.page.getByText('Enter an existing link-number').locator('xpath=../..').locator('input').first().click()
    await popup.page.keyboard.type(ACCOUNT.key)
    await popup.clickButton('Submit')
    await expect.poll(popup.linkNumber).toBe(formatKey(ACCOUNT.key))
})

test('after removing the link everything stays, but nothing is sent', async ({ server, api, browser1 }) => {
    await startServer(server)
    await browser1.connect(ACCOUNT.key)
    const popup = await browser1.openPopup()
    await expect.poll(popup.tabBadge).toBe('3')
    await popup.openSettings()
    await popup.clickButton('Remove Linking')
    await expect.poll(popup.linkNumber).toBe('Unlinked')
    await expect(popup.page.getByRole('button', { name: 'Generate' })).toBeVisible()
    await popup.closeOverlay('Settings')

    expect(await getStories(popup)).toEqual(titles)
    await popup.unfollow(titles[0])
    await expect.poll(popup.stories).toEqual([titles[1]])
    await popup.showFeed()
    await popup.markRead(titles[1], 1)
    await expect.poll(browser1.badge).toBe('1')
    // a refresh doesn't bring anything back
    await popup.reload()
    await expect.poll(popup.unreadChapters).toEqual([`${titles[1]} - Ch. 2`])
    expect(await api.account()).toMatchObject({ sources: [{ id: 'aaa' }, { id: 'bbb' }], hiddenChapters: { [chapters[0].id]: true } })
    expect(Object.keys((await api.account()).hiddenChapters)).toHaveLength(1)
})

test('reset clears the browser, but not the account', async ({ server, api, browser1 }) => {
    await startServer(server)
    await browser1.connect(ACCOUNT.key)
    const popup = await browser1.openPopup()
    await expect.poll(popup.tabBadge).toBe('3')
    await popup.openSettings()
    await popup.clickButton('Reset')
    await expect.poll(popup.linkNumber).toBe('Unlinked')
    await popup.closeOverlay('Settings')
    await expect.poll(popup.chapters).toEqual([])
    await expect.poll(browser1.badge).toBe('')
    expect(await getStories(popup)).toEqual([])
    await popup.reload()
    expect(await getStories(popup)).toEqual([])
    expect(await api.followed()).toEqual(['aaa', 'bbb'])
})

test('deleting the account also removes it from the server and other browsers', async ({ server, api, openBrowser }) => {
    await startServer(server)
    const [browser, other] = [await openBrowser(), await openBrowser()]
    await browser.connect(ACCOUNT.key)
    await other.connect(ACCOUNT.key)
    const [popup, otherPopup] = [await browser.openPopup(), await other.openPopup()]
    await expect.poll(popup.tabBadge).toBe('3')
    await expect.poll(otherPopup.tabBadge).toBe('3')

    // nothing is lost if the server can't be reached
    await server.stop()
    await popup.openSettings()
    await popup.clickButton('Delete')
    await expect(popup.page.getByText('Unable to delete the account, please try again later.')).toBeVisible()
    expect(await popup.linkNumber()).toBe(formatKey(ACCOUNT.key))
    await server.start()
    expect(await api.followed()).toEqual(['aaa', 'bbb'])

    await popup.clickButton('Delete')
    await expect.poll(popup.linkNumber).toBe('Unlinked')
    expect((await api.get(`/links/${ACCOUNT.key}`)).status).toBe(404)
    await popup.closeOverlay('Settings')
    expect(await getStories(popup)).toEqual([])
    await expect.poll(browser.badge).toBe('')

    // the other browser keeps its series without account
    await otherPopup.refreshTimer.click()
    await otherPopup.openSettings()
    await expect.poll(otherPopup.linkNumber).toBe('Unlinked')
    await otherPopup.closeOverlay('Settings')
    expect(await getStories(otherPopup)).toEqual(titles)
    await expect.poll(other.badge).toBe('3')
})

test('B16: a failure while creating an account is shown', async ({ server, traffic, browser1 }) => {
    await startServer(server)
    traffic.fail('POST', '/api/links')
    const popup = await browser1.openPopup()
    await popup.openSettings()
    await popup.clickButton('Generate')
    await expect.poll(() => traffic.sent('POST', '/api/links')).toHaveLength(1)
    expect(await popup.linkNumber()).toBe('Unlinked')
    // B16: LinkingSection.jsx doesn't handle the error
    test.fail()
    await expect(popup.page.getByText(/^(Error|Unable|Failed)|try again/i)).toBeVisible({ timeout: 2000 })
})
