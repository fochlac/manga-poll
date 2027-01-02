// Web app: links with ?link=, the key of the extension, accounts that were deleted elsewhere
const { test, expect, ACCOUNT, HOUR, createAccount, createChapter, createSource } = require('../support')

const sources = ['aaa', 'bbb'].map((id) => createSource(id))
const titles = ['Story AAA', 'Story BBB']
const chapters = sources.map((source) => createChapter(source, 1, { age: HOUR }))
const formatKey = (key) => key.replace(/(\d{5})(?=\d)/g, '$1-')

const startServer = (server) => server.start({ sources, chapters, accounts: [createAccount({ sources, lastSeen: 0 })] })
const connectBar = (web, text) => web.page.locator('div').filter({ hasText: new RegExp(`^${text}Click to connect\\.`) }).first()

test('?link= offers to connect', async ({ server, api, browser1 }) => {
    await startServer(server)
    const web = await browser1.openWeb(`/?link=${formatKey(ACCOUNT.key)}`)
    const { page } = web
    const bar = connectBar(web, 'Link-Number detected.')
    await expect(bar).toBeVisible()
    // the key doesn't stay in the address
    expect(page.url()).toBe('https://manga.fochlac.com/feed')
    expect(await web.chapters()).toEqual([])
    await page.getByText('Click to connect').click()
    await expect.poll(web.tabBadge).toBe('2')
    await expect(bar).toBeHidden()

    await web.openSettings()
    expect(await web.linkNumber()).toBe(formatKey(ACCOUNT.key))
    await web.closeOverlay('Settings')
    await web.showStories()
    await expect.poll(web.stories).toEqual(titles)
    await web.unfollow(titles[0])
    await expect.poll(api.followed).toEqual(['bbb'])
    await web.showFeed()
    await web.markRead(titles[1], 1)
    await expect.poll(async () => (await api.account()).hide).toBeGreaterThan(chapters[1].created)
    await web.close()

    // everything is stored
    const next = await browser1.openWeb()
    await expect.poll(next.chapters).toEqual(['Story BBB - Ch. 1'])
    expect(await next.unreadChapters()).toEqual([])
    await expect(next.page.getByText('Click to connect')).toHaveCount(0)
})

test('?link= with another key than the connected one', async ({ server, api, browser1 }) => {
    await startServer(server)
    const other = (await api.post('/links', { sources: ['bbb'], hiddenChapters: {}, hide: 1 })).payload
    const web = await browser1.openWeb()
    await web.connect(ACCOUNT.key)
    await expect.poll(web.linkNumber).toBe(formatKey(ACCOUNT.key))
    await web.close()

    const next = await browser1.openWeb(`/?link=${other.key}`)
    await expect.poll(next.tabBadge).toBe('2')
    await expect(next.page.getByText('Click to connect')).toHaveCount(0)
    await next.openSettings()
    await expect(next.page.getByText(`You are already linked to "${formatKey(ACCOUNT.key)}".`)).toContainText(formatKey(other.key))
    await next.clickButton('Change Link-Number')
    await expect.poll(next.linkNumber).toBe(formatKey(other.key))
    await expect(next.page.getByText('You are already linked to')).toBeHidden()
    await next.closeOverlay('Settings')
    await next.showStories()
    await expect.poll(next.stories).toEqual([titles[1]])
    await expect.poll(next.tabBadge).toBe('1')
    expect(await api.followed()).toEqual(['aaa', 'bbb'])
})

test('the web app offers to use the account of the extension', async ({ server, browser1 }) => {
    await startServer(server)
    await browser1.connect(ACCOUNT.key)
    const web = await browser1.openWeb()
    const bar = connectBar(web, 'Manga-Scout extension detected.')
    // B23: if the extension is slower than the app, it's only noticed when something else changes or by the next load
    await expect.poll(async () => {
        if (!await bar.isVisible()) await web.reload()
        return bar.isVisible()
    }).toBe(true)
    // it can be closed
    await bar.locator('svg').click()
    await expect(bar).toBeHidden()

    await web.reload()
    await expect(bar).toBeVisible()
    await web.page.getByText('Click to connect').click()
    await expect.poll(web.tabBadge).toBe('2')
    await expect(bar).toBeHidden()
})

test('an account that was deleted elsewhere', async ({ server, api, browser1 }) => {
    await startServer(server)
    const web = await browser1.openWeb(`/?link=${ACCOUNT.key}`)
    await web.page.getByText('Click to connect').click()
    await expect.poll(web.tabBadge).toBe('2')
    await api.delete(`/links/${ACCOUNT.key}`)
    await web.refreshTimer.click()

    await web.openSettings()
    await expect.poll(web.linkNumber).toBe('Unlinked')
    await web.closeOverlay('Settings')
    await web.showStories()
    expect(await web.stories()).toEqual(titles)
    // the key isn't accepted anymore
    await web.connect(ACCOUNT.key)
    await expect(web.page.getByText('Error while linking')).toBeVisible()
})
