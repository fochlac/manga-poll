// List of the followed series and the details of a series
const { test, expect, ACCOUNT, DAY, HOUR, createAccount, createChapter, createSource } = require('../support')

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index)
const alpha = createSource('a', { title: 'Alpha Knight', description: 'The story of a knight.' })
const beta = createSource('b', { title: 'beta Mage' })
const gamma = createSource('c', { title: 'Gamma Knight' })
const sources = [gamma, beta, alpha]
const chapters = [
    createChapter(alpha, 1, { age: 20 * DAY }),
    createChapter(alpha, 2, { age: 10 * HOUR }),
    createChapter(alpha, 3, { age: 9 * HOUR }),
    createChapter(alpha, 4, { age: 8 * HOUR }),
    createChapter(beta, 1, { age: 5 * DAY }),
    createChapter(gamma, 1, { age: 2 * HOUR })
]

// lastSeen: nothing is scraped
const startServer = (server, data = {}) =>
    server.start({ sources, chapters, ...data, accounts: [createAccount({ sources: data.sources || sources, lastSeen: 0 })] })

async function openStories (browser, count = 3, open = browser.openPopup) {
    await browser.connect(ACCOUNT.key)
    const popup = await open()
    await popup.showCards()
    await expect.poll(async () => (await popup.cards()).length).toBe(count)
    return popup
}

test('search, sort and display are possible and kept', async ({ server, browser1 }) => {
    await startServer(server)
    const popup = await openStories(browser1)
    await expect.poll(popup.cards).toEqual(['Alpha Knight', 'beta Mage', 'Gamma Knight'])

    await popup.search('kNight')
    await expect.poll(popup.cards).toEqual(['Alpha Knight', 'Gamma Knight'])
    await popup.search('nothing')
    await expect.poll(popup.cards).toEqual([])
    await popup.page.getByText('x', { exact: true }).click()
    await expect.poll(popup.cards).toHaveLength(3)

    // newest chapter first
    await expect(popup.card('Gamma Knight')).toContainText('Chapter 1')
    await popup.sortBy('Last Update')
    await expect.poll(popup.cards).toEqual(['Gamma Knight', 'Alpha Knight', 'beta Mage'])
    await popup.showStories()
    await expect.poll(popup.stories).toEqual(['Gamma Knight', 'Alpha Knight', 'beta Mage'])
    await popup.search('knight')
    await expect.poll(popup.stories).toEqual(['Gamma Knight', 'Alpha Knight'])
    await popup.close()

    // the search starts again, everything else is kept
    const next = await browser1.openPopup()
    await next.page.locator('nav').getByText('Stories', { exact: true }).click()
    await expect.poll(next.stories).toEqual(['Gamma Knight', 'Alpha Knight', 'beta Mage'])
    await expect(next.page.locator('li h5')).toHaveCount(0)
    await next.sortBy('Title')
    await expect.poll(next.stories).toEqual(['Alpha Knight', 'beta Mage', 'Gamma Knight'])
})

test('cards show where to continue and the latest chapters', async ({ server, traffic, browser1 }) => {
    await startServer(server)
    const popup = await openStories(browser1)
    const card = popup.card('Alpha Knight')
    const getLinks = () => card.getByText(/^Chapter /).allInnerTexts()
    await expect(card).toContainText('Continue where you left off:')
    await expect.poll(getLinks).toEqual(['Chapter 2', 'Chapter 4', 'Chapter 3'])
    await expect(popup.card('beta Mage')).not.toContainText('Continue where you left off:')
    await expect(card.locator('[data-title="Open Manga on madara.example"]')).toHaveAttribute('href', alpha.url)

    // current behaviour: links in cards don't mark the chapter as read, in contrast to those in lists
    const [opened] = await Promise.all([browser1.context.waitForEvent('page'), card.getByText('Chapter 2').click()])
    await expect.poll(() => opened.url()).toBe(`${alpha.url}chapter-2/`)
    await popup.page.bringToFront()
    await expect.poll(getLinks).toEqual(['Chapter 2', 'Chapter 4', 'Chapter 3'])

    await popup.markReadInCard('Alpha Knight')
    await expect.poll(getLinks).toEqual(['Chapter 3', 'Chapter 4', 'Chapter 3'])
    await expect.poll(traffic.operations).toEqual([{ type: 'read', id: 'madara.example--a--2' }])
})

test('the details show all chapters', async ({ server, traffic, browser1 }) => {
    const filler = createSource('filler')
    await startServer(server, {
        sources: [alpha, filler],
        chapters: [
            ...range(1, 60).map((number) => createChapter(alpha, number, { age: (number > 58 ? HOUR : 40 * DAY) - number * 1000 })),
            // those are newer, so the feed doesn't load the chapters above
            ...range(1, 160).map((number) => createChapter(filler, number, { age: 20 * DAY - number * 1000 }))
        ]
    })
    const popup = await openStories(browser1, 2)
    await popup.card('Alpha Knight').click()
    await expect(popup.details).toContainText('Alpha Knight')
    await expect(popup.details).toContainText('The story of a knight.')
    await expect(popup.details.getByText('madara.example', { exact: true })).toHaveAttribute('href', alpha.url)
    const seen = new Set()
    await expect.poll(async () => {
        (await popup.scrollDetails()).forEach((name) => seen.add(name))
        return seen.size
    }).toBe(60)
    expect([...seen]).toEqual(expect.arrayContaining(range(1, 60).map((number) => `Ch. ${number}`)))

    await popup.detailRow(59).scrollIntoViewIfNeeded()
    await popup.detailRow(59).locator('[data-title="Mark as seen"] > *').click()
    await expect.poll(traffic.operations).toEqual([{ type: 'read', id: 'madara.example--a--59' }])
    await expect(popup.detailRow(59).locator('[data-title="Mark as seen"]')).toHaveCount(0)
    await expect(popup.detailRow(60).locator('[data-title="Mark as seen"]')).toHaveCount(1)

    await popup.closeDetails()
    await expect(popup.details).toBeHidden()
    // also with the X
    await popup.card('Alpha Knight').click()
    await popup.details.locator('header svg').click()
    await expect(popup.details).toBeHidden()
})

test('large lists stay filled while scrolling in both directions', async ({ server, browser1 }) => {
    const sources = range(1, 80).map((number) => createSource(`s${number}`, { title: `Large ${String(number).padStart(3, 0)}` }))
    const chapters = sources.flatMap((source, index) => range(1, index ? 1 : 300).map((number) => createChapter(source, number, { age: (index + 2) * DAY - number })))
    await startServer(server, { sources, chapters })
    await browser1.connect(ACCOUNT.key)
    const popup = await browser1.openPopup()
    const { page } = popup
    // scrolls with the mouse wheel down and back, returns the steps in which the middle of the list was empty
    const getGaps = async (selector) => {
        const row = page.locator(selector).first()
        await expect(row).toBeVisible()
        const list = await row.evaluateHandle((element) => element.closest('ul'))
        const box = await list.asElement().boundingBox()
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
        const gaps = []
        // small steps, otherwise it jumps over the critical places
        for (const [direction, distance, count] of [[1, 120, 40], [-1, 120, 45]]) {
            for (let step = 0; step < count; step++) {
                await page.mouse.wheel(0, direction * distance)
                await page.waitForTimeout(70)
                const isFilled = await list.evaluate((element) => {
                    const { top, height } = element.getBoundingClientRect()
                    return [...element.children].some((row) => {
                        const rect = row.getBoundingClientRect()
                        return !row.hasAttribute('aria-hidden') && rect.top < top + height / 2 + 100 && rect.bottom > top + height / 2 - 100
                    })
                })
                if (!isFilled) gaps.push(`${direction > 0 ? 'down' : 'up'} ${step}`)
            }
        }
        return gaps
    }
    await popup.showCards()
    expect.soft(await getGaps('li h5')).toEqual([])
    await popup.showStories()
    expect.soft(await getGaps('li [data-title^="Unfollow "]')).toEqual([])
    await popup.openDetails('Large 001')
    await expect.poll(async () => (await popup.detailChapters()).length).toBeGreaterThan(20)
    expect(await getGaps('aside li a')).toEqual([])
})

test('the keyboard reaches all series of a large list', async ({ server, browser1 }) => {
    const sources = range(1, 150).map((number) => createSource(`s${number}`, { title: `Large ${String(number).padStart(3, 0)}` }))
    await startServer(server, { sources, chapters: sources.map((source, index) => createChapter(source, 1, { age: (index + 1) * HOUR })) })
    await browser1.connect(ACCOUNT.key)
    const { page, showStories } = await browser1.openPopup()
    await showStories()
    await expect(page.getByText('Large 001', { exact: true })).toBeVisible()
    const getFocused = () => page.evaluate(() => document.activeElement.closest('li')?.textContent.match(/Large \d+/)?.[0])
    await page.getByPlaceholder('Search').focus()
    for (let count = 0; count < 10 && await getFocused() !== 'Large 001'; count++) {
        await page.keyboard.press('Tab')
    }
    const focused = new Set()
    for (let name = await getFocused(); name && focused.size < 150; name = await getFocused()) {
        focused.add(name)
        await page.keyboard.press('Tab')
    }
    expect([...focused]).toEqual(sources.map(({ title }) => title))
})

test('all series of a large account can be reached', async ({ server, browser1 }) => {
    const sources = range(1, 200).map((number) => createSource(`s${number}`, { title: `Large ${String(number).padStart(3, 0)}` }))
    const titles = sources.map(({ title }) => title)
    const chapters = sources.flatMap((source, index) => [1, 2].map((number) => createChapter(source, number, { age: (index + 1) * HOUR - number })))
    await startServer(server, { sources, chapters })
    await browser1.connect(ACCOUNT.key)
    const popup = await browser1.openPopup()
    await popup.showCards()
    await expect(popup.card('Large 001')).toContainText('Chapter 2')
    expect(await popup.scrollCards()).toEqual(titles)
    await popup.search('large 15')
    await expect.poll(popup.scrollCards).toEqual(range(150, 159).map((number) => `Large ${number}`))
    await popup.search('')

    await popup.showStories()
    await expect.poll(popup.scrollStories).toEqual(titles)
    // it's still at the end of the list
    await expect(popup.page.getByText('Large 200', { exact: true })).toBeInViewport()
    await popup.openDetails('Large 200')
    await expect.poll(popup.detailChapters).toEqual(['Ch. 2', 'Ch. 1'])
    await popup.closeDetails()
    await expect(popup.page.getByText('Large 200', { exact: true })).toBeInViewport()
})

test('B4: all chapters stay in the details while the extension refreshes', async ({ server, api, sites, browser1 }) => {
    await server.start({ accounts: [createAccount({ hide: Date.now() + DAY })] })
    const filler = sites.madara.addSeries({ slug: 'filler', chapters: range(1, 170).map((number) => ({ number, age: 20 * DAY })) })
    const series = sites.madara.addSeries({ slug: 'my-story', chapters: range(1, 44).map((number) => ({ number, age: (90 - number) * DAY })) })
    await api.follow(filler.source)
    await api.follow(series.source)
    const popup = await openStories(browser1, 2)
    await popup.card('My Story').click()
    await expect.poll(popup.detailChapters).toHaveLength(44)

    series.addChapter(45)
    await server.scrape()
    await browser1.runAlarms()
    await expect.poll(popup.detailChapters).toContain('Ch. 45')
    expect(await popup.detailChapters()).toHaveLength(45)
})

test.describe('covers', () => {
    async function openDetails (server, api, sites, browser, open) {
        await server.start({ accounts: [createAccount()] })
        const series = sites.madara.addSeries({ slug: 'my-story', chapters: [1], image: 'https://madara.example/cover.png', description: 'With a cover.' })
        await api.follow(series.source)
        const app = await openStories(browser, 1, open)
        await app.card('My Story').click()
        await expect(app.details).toContainText('With a cover.')
        return app
    }
    const hasCover = (app) => app.details.locator('img').evaluateAll((images) => images.some(({ naturalWidth }) => naturalWidth > 0))

    test('are shown in the web app', async ({ server, api, sites, browser1 }) => {
        const web = await openDetails(server, api, sites, browser1, async () => {
            const web = await browser1.openWeb()
            await web.connect(ACCOUNT.key)
            await expect.poll(web.linkNumber).not.toBe('Unlinked')
            await web.closeOverlay('Settings')
            return web
        })
        await expect.poll(() => hasCover(web)).toBe(true)
        // a click beside the details closes them, in the popup they fill the whole width
        await web.page.mouse.click(5, 400)
        await expect(web.details).toBeHidden()
    })

    test('B5: are shown in the extension', async ({ server, api, sites, browser1 }) => {
        const popup = await openDetails(server, api, sites, browser1)
        await expect.poll(popup.detailChapters).toEqual(['Ch. 1'])
        await expect.poll(() => hasCover(popup), { timeout: 2000 }).toBe(true)
    })
})

test('B24: "Last Update" also works if a series has no chapters', async ({ server, browser1 }) => {
    await startServer(server, { sources: [alpha, beta, gamma], chapters: chapters.filter(({ sourceId }) => sourceId !== beta.id) })
    const popup = await openStories(browser1)
    await expect(popup.card('Gamma Knight')).toContainText('Chapter 1')
    await expect(popup.card('Alpha Knight')).toContainText('Chapter 4')
    await popup.sortBy('Last Update')
    await popup.search('knight')
    await expect.poll(popup.cards).toHaveLength(2)
    expect(await popup.cards()).toEqual(['Gamma Knight', 'Alpha Knight'])
})
