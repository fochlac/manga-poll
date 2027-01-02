// Chapters are marked as read while the user reads them on the page of the site.
const { test, expect, ACCOUNT, DAY, HOUR, createAccount, createChapter } = require('../support')
const { mangaSites, openPages, waitForDetection } = require('../support/pages')

const sources = Object.entries(mangaSites).map(([id, { source }]) => ({ id, created: 1, ...source }))
const [fanfox, webtoon, genkan, , , asura, madara] = sources
const createChapters = (source, numbers) => numbers.map((number) => createChapter(source, number, { age: HOUR }))

// lastSeen: nothing is scraped
async function start ({ server, browser1 }, { account, badge, ...data }) {
    await server.start({ ...data, accounts: [createAccount({ sources: data.sources, lastSeen: 0, ...account })] })
    await browser1.connect(ACCOUNT.key)
    await browser1.runAlarms()
    await expect.poll(browser1.badge).toBe(badge)
}
const getReadChapters = async (api) => Object.keys((await api.account()).hiddenChapters).sort()

test('reading marks the right chapter on each site', async ({ server, api, browser1 }) => {
    await start({ server, browser1 }, { sources, chapters: sources.flatMap((source) => createChapters(source, [10, 10.5, 11])), badge: '21' })
    const readers = await openPages(browser1, Object.values(mangaSites).map(({ chapter }) => chapter(10.5)))
    await expect.poll(async () => {
        for (const { read } of readers) await read()
        return browser1.badge()
    }, { timeout: 15000 }).toBe('14')
    await expect.poll(() => getReadChapters(api)).toEqual(sources.map((source) => createChapter(source, 10.5).id).sort())
})

test('chapters of fanfox have leading zeros and volumes', async ({ server, api, browser1 }) => {
    // the number 8 is ambiguous
    const chapters = createChapters(fanfox, ['007 (Vol. 1)', '008 (Vol. 1)', '008 (Vol. 2)', '112'])
    await start({ server, browser1 }, { sources: [fanfox], chapters, badge: '4' })
    const readers = await openPages(browser1, [8, 7, 112].map(mangaSites.fanfox.chapter))
    await expect.poll(async () => {
        for (const { read } of readers) await read()
        return browser1.badge()
    }).toBe('2')
    await expect.poll(() => getReadChapters(api)).toEqual([chapters[0].id, chapters[3].id])
})

test('only new and unlocked chapters of followed series are marked', async ({ server, api, browser1 }) => {
    // everybody can create series on the server
    const source = { ...madara, title: 'Solo <i id="injected">Hero</i>' }
    const isRead = createChapter(genkan, 4, { age: HOUR })
    const isOld = createChapter(genkan, 5, { age: 10 * DAY })
    const isLocked = createChapter(asura, 4, { age: HOUR, lockedUntil: Date.now() + HOUR })
    const chapters = createChapters(source, [3, 4, 5])
    await start({ server, browser1 }, {
        sources: [source, genkan, asura, webtoon],
        chapters: [...chapters, isRead, isOld, isLocked],
        account: { sources: ['madara', 'genkan', 'asura'], hiddenChapters: { [isRead.id]: true } },
        badge: '3'
    })
    const { chapter } = mangaSites.madara
    const ignored = await openPages(browser1, [
        mangaSites.genkan.chapter(4), mangaSites.genkan.chapter(5), mangaSites.asura.chapter(4), mangaSites.webtoon.chapter(4), chapter(99)
    ])
    const [skimmed, { page, read, message }] = await openPages(browser1, [chapter(5), chapter(4)])
    await waitForDetection(browser1)
    await expect.poll(async () => {
        for (const { read } of ignored) await read()
        // less than half of the page
        await skimmed.read(45)
        await read()
        return message.allInnerTexts()
    }).toEqual([`Marked ${source.title} - Ch. 4 as read.`])
    await expect(page.locator('#injected')).toHaveCount(0)
    await expect.poll(() => getReadChapters(api)).toEqual([isRead.id, chapters[1].id].sort())
    expect(await browser1.badge()).toBe('2')
})

test('a short chapter is read after some clicks or visits', async ({ server, browser1 }) => {
    await start({ server, browser1 }, { sources: [madara, genkan], chapters: [madara, genkan].flatMap((source) => createChapters(source, [4, 5])), badge: '4' })
    const [clicked, visited] = await openPages(browser1, [mangaSites.madara, mangaSites.genkan].map(({ chapter }) => {
        const { url, html } = chapter(4)
        return { url, html: html.replace('6000px', '500px') }
    }))
    // the extension counts the visits in the storage of the tab
    const waitForVisit = ({ page }, count) => page.waitForFunction((count) => Object.values(sessionStorage).includes(String(count)), count)

    await waitForVisit(clicked, 1)
    for (let count = 1; count <= 12; count++) {
        await expect(clicked.message).toHaveCount(0)
        await clicked.page.mouse.click(50, 300)
    }
    await expect(clicked.message).toBeAttached()

    await waitForVisit(visited, 1)
    for (let count = 2; count <= 11; count++) {
        await expect(visited.message).toHaveCount(0)
        await visited.page.reload()
        await waitForVisit(visited, count)
    }
    await expect(visited.message).toBeAttached()
    await expect.poll(browser1.badge).toBe('2')
})
