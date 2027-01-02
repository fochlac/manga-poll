// Web app: links with ?link= and the key of the extension
const { test, expect, ACCOUNT, HOUR, createAccount, createChapter, createSource } = require('../support')

const sources = ['aaa', 'bbb'].map((id) => createSource(id))
const chapters = sources.map((source) => createChapter(source, 1, { age: HOUR }))
const startServer = (server) => server.start({ sources, chapters, accounts: [createAccount({ sources, lastSeen: 0 })] })

test('?link= offers to connect, also with another account', async ({ server, api, browser1 }) => {
    await startServer(server)
    const web = await browser1.openWeb('/?link=54123-45367-89021')
    await expect(web.page.getByText('Link-Number detected.')).toBeVisible()
    // the key doesn't stay in the address
    expect(web.page.url()).toBe('https://manga.fochlac.com/feed')
    expect(await web.chapters()).toEqual([])
    await web.page.getByText('Click to connect').click()
    await expect.poll(web.tabBadge).toBe('2')
    await expect(web.page.getByText('Link-Number detected.')).toBeHidden()
    await web.markRead('Story AAA', 1)
    await expect.poll(async () => Object.keys((await api.account()).hiddenChapters)).toEqual([chapters[0].id])
    await web.page.close()

    const other = (await api.post('/links', { sources: ['bbb'], hiddenChapters: {}, hide: 1 })).payload
    const next = await browser1.openWeb(`/?link=${other.key}`)
    await expect.poll(next.tabBadge).toBe('1')
    await next.openSettings()
    await expect(next.page.getByText('You are already linked to "54123-45367-89021".')).toBeVisible()
    await next.clickButton('Change Link-Number')
    await expect.poll(async () => (await next.linkNumber()).replace(/-/g, '')).toBe(other.key)
    await next.closeOverlay('Settings')
    await next.showStories()
    await expect.poll(next.stories).toEqual(['Story BBB'])
    expect(await api.followed()).toEqual(['aaa', 'bbb'])
})

test('the web app offers to use the account of the extension', async ({ server, browser1 }) => {
    await startServer(server)
    await browser1.connect(ACCOUNT.key)
    const web = await browser1.openWeb()
    await expect(web.page.getByText('Manga-Scout extension detected.')).toBeVisible()
    await web.page.getByText('Click to connect').click()
    await expect.poll(web.tabBadge).toBe('2')
    await expect(web.page.getByText('Manga-Scout extension detected.')).toBeHidden()
})
