// Create, connect and remove an account in the popup. See web-accounts.spec.js for links with ?link=
const { test, expect, ACCOUNT, WRONG_KEY, HOUR, createAccount, createChapter, createSource } = require('../support')

const [aaa, bbb, local] = ['aaa', 'bbb', 'local'].map((id) => createSource(id))
const titles = ['Story AAA', 'Story BBB']
const chapters = [aaa, bbb, local].flatMap((source) => [createChapter(source, 1, { age: 2 * HOUR }), createChapter(source, 2, { age: HOUR })])
const KEY = '54123-45367-89021'

// The account follows aaa and bbb, the series "local" is only known by the server
const startServer = (server) => server.start({
    sources: [aaa, bbb, local], chapters, accounts: [createAccount({ sources: [aaa, bbb], lastSeen: 0 })]
})

async function openConnected (browser) {
    await browser.connect(ACCOUNT.key)
    const popup = await browser.openPopup()
    await expect.poll(popup.tabBadge).toBe('4')
    return popup
}

// A popup without account, which follows "local"
async function openUnlinked (browser) {
    await browser.worker.evaluate((source) => Promise.all([
        chrome.storage.sync.set({ hide: 1 }), chrome.storage.local.set({ sources: [source] })
    ]), local)
    const popup = await browser.openPopup()
    await expect.poll(popup.tabBadge).toBe('2')
    return popup
}

test('a new account contains the local data and can be used in another browser', async ({ server, api, gateway, openBrowser }) => {
    await startServer(server)
    const browser = await openBrowser()
    const popup = await openUnlinked(browser)
    await popup.markRead('Story LOCAL', 1)
    await expect.poll(popup.tabBadge).toBe('1')
    await popup.openSettings()
    gateway.answer('POST', '/api/links', { status: 500 })
    await popup.clickButton('Generate')
    await expect(popup.page.getByText(/^Unable to generate/)).toBeVisible()
    gateway.restore()
    await popup.clickButton('Generate')
    await expect.poll(popup.linkNumber).toMatch(/^\d{5}-\d{5}-\d{5}$/)
    const key = (await popup.linkNumber()).replace(/-/g, '')
    expect(await api.account(key)).toMatchObject({ sources: [{ id: 'local' }], hiddenChapters: { 'madara.example--local--1': true } })

    const other = await openBrowser()
    const otherPopup = await other.openPopup()
    await otherPopup.connect(key)
    await otherPopup.closeOverlay('Settings')
    await expect.poll(otherPopup.unreadChapters).toEqual(['Story LOCAL - Ch. 2'])
    await otherPopup.markRead('Story LOCAL', 2)
    await expect.poll(async () => (await api.account(key)).hide).toBeGreaterThan(Date.now() - 2 * HOUR)
    await browser.runAlarms()
    await expect.poll(browser.badge).toBe('')
})

test('a wrong key changes nothing, the right one replaces the local data', async ({ server, browser1 }) => {
    await startServer(server)
    const popup = await openUnlinked(browser1)
    await popup.connect(WRONG_KEY)
    await expect(popup.page.getByText('Error while linking')).toBeVisible()
    expect(await popup.linkNumber()).toBe('Unlinked')
    await popup.closeOverlay('Settings')
    await popup.showStories()
    await expect.poll(popup.stories).toEqual(['Story LOCAL'])

    // typed, the focus moves to the next field
    await popup.openSettings()
    await popup.keyInput.click()
    await popup.page.keyboard.press('Control+A')
    await popup.page.keyboard.type(ACCOUNT.key)
    await popup.clickButton('Submit')
    await expect.poll(popup.linkNumber).toBe(KEY)
    await popup.closeOverlay('Settings')
    await expect.poll(popup.stories).toEqual(titles)
    await expect.poll(popup.tabBadge).toBe('4')
})

test('after removing the link everything stays, but nothing is sent', async ({ server, api, browser1 }) => {
    await startServer(server)
    const popup = await openConnected(browser1)
    await popup.openSettings()
    await popup.clickButton('Remove Linking')
    await expect.poll(popup.linkNumber).toBe('Unlinked')
    await popup.closeOverlay('Settings')
    await popup.showStories()
    expect(await popup.stories()).toEqual(titles)
    await popup.unfollow('Story AAA')
    await expect.poll(popup.stories).toEqual(['Story BBB'])
    // a refresh doesn't bring it back
    await popup.reload()
    await expect.poll(popup.unreadChapters).toEqual(['Story BBB - Ch. 1'])
    expect(await api.followed()).toEqual(['aaa', 'bbb'])
})

test('reset clears the browser, delete also removes the account', async ({ server, api, openBrowser }) => {
    await startServer(server)
    const [browser, other] = [await openBrowser(), await openBrowser()]
    const [popup, otherPopup] = [await openConnected(browser), await openConnected(other)]
    const expectEmpty = async () => {
        await expect.poll(popup.linkNumber).toBe('Unlinked')
        await expect.poll(popup.chapters).toEqual([])
        await expect.poll(browser.badge).toBe('')
    }
    await popup.openSettings()
    await popup.clickButton('Reset')
    await expectEmpty()
    expect(await api.followed()).toEqual(['aaa', 'bbb'])

    // nothing is lost if the server can't be reached
    await popup.submitKey(ACCOUNT.key)
    await expect.poll(popup.linkNumber).toBe(KEY)
    await server.stop()
    await popup.clickButton('Delete')
    await expect(popup.page.getByText(/^Unable to delete the account/)).toBeVisible()
    expect(await popup.linkNumber()).toBe(KEY)
    await server.start()
    await popup.clickButton('Delete')
    await expectEmpty()
    expect((await api.get(`/links/${ACCOUNT.key}`)).status).toBe(404)

    // the other browser keeps its series without account
    await other.runAlarms()
    await otherPopup.openSettings()
    await expect.poll(otherPopup.linkNumber).toBe('Unlinked')
    await otherPopup.closeOverlay('Settings')
    await otherPopup.showStories()
    expect(await otherPopup.stories()).toEqual(titles)
})
