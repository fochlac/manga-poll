// List of the followed series and the details of a series
const { test, expect, ACCOUNT, DAY, HOUR, createAccount, createChapter, createSource } = require('../support')

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index)
// the web app has this image, scraped covers are served by the same host
const alpha = createSource('a', { title: 'Alpha Knight', description: 'The story of a knight.', imageUrl: '/android-chrome-144x144.png' })

async function openPopup ({ server, browser1 }, sources, chapters) {
    // lastSeen: nothing is scraped
    await server.start({ sources, chapters, accounts: [createAccount({ sources, lastSeen: 0 })] })
    await browser1.connect(ACCOUNT.key)
    const popup = await browser1.openPopup()
    await popup.showCards()
    await expect.poll(popup.cards).toHaveLength(sources.length)
    return popup
}

test('search, sort and display', async ({ server, browser1 }) => {
    // without chapters
    const beta = createSource('b', { title: 'beta Mage' })
    const gamma = createSource('c', { title: 'Gamma Knight' })
    const popup = await openPopup({ server, browser1 }, [gamma, beta, alpha], [createChapter(alpha, 1, { age: DAY }), createChapter(gamma, 1, { age: HOUR })])
    await expect.poll(popup.cards).toEqual(['Alpha Knight', 'beta Mage', 'Gamma Knight'])
    await popup.search('kNight')
    await expect.poll(popup.cards).toEqual(['Alpha Knight', 'Gamma Knight'])
    await popup.search('')
    await expect(popup.card('Gamma Knight')).toContainText('Chapter 1')
    await popup.sortBy('Last Update')
    await expect.poll(popup.cards).toEqual(['Gamma Knight', 'Alpha Knight', 'beta Mage'])
    await popup.showStories()

    // sort and display are kept
    await popup.reload()
    await popup.page.locator('nav').getByText('Stories', { exact: true }).click()
    await expect.poll(popup.stories).toEqual(['Gamma Knight', 'Alpha Knight', 'beta Mage'])
})

test('cards show where to continue and the latest chapters', async ({ server, browser1 }) => {
    const popup = await openPopup({ server, browser1 }, [alpha], [1, 2, 3, 4].map((number) => createChapter(alpha, number, { age: 10 * HOUR - number })))
    const getLinks = () => popup.card('Alpha Knight').getByText(/^Chapter /).allInnerTexts()
    await expect.poll(getLinks).toEqual(['Chapter 1', 'Chapter 4', 'Chapter 3'])
    await popup.markReadInCard('Alpha Knight')
    await expect.poll(getLinks).toEqual(['Chapter 2', 'Chapter 4', 'Chapter 3'])
    await expect.poll(browser1.badge).toBe('3')
})

test('the details show all chapters, also after a refresh', async ({ server, api, browser1 }) => {
    const filler = createSource('filler')
    const popup = await openPopup({ server, browser1 }, [alpha, filler], [
        ...range(1, 60).map((number) => createChapter(alpha, number, { age: (number > 58 ? HOUR : 40 * DAY) - number * 1000 })),
        // those are newer, so the feed doesn't load the chapters above
        ...range(1, 160).map((number) => createChapter(filler, number, { age: 20 * DAY - number * 1000 }))
    ])
    await popup.card('Alpha Knight').click()
    await expect(popup.details).toContainText('The story of a knight.')
    await expect.poll(() => popup.details.locator('img').evaluate(({ naturalWidth }) => naturalWidth)).toBeGreaterThan(0)
    await expect(popup.detailChapters).toHaveCount(60)
    await expect(popup.unreadDetails).toHaveText([/Ch\. 60/, /Ch\. 59/])

    await api.sync([{ type: 'read', id: 'madara.example--a--60' }])
    await browser1.runAlarms()
    await expect(popup.unreadDetails).toHaveText([/Ch\. 59/])
    await expect(popup.detailChapters).toHaveCount(60)
    await popup.unreadDetails.locator('[data-title="Mark as seen"] > *').click()
    await expect(popup.unreadDetails).toHaveCount(0)
    await expect.poll(browser1.badge).toBe('')

    await popup.clickButton('Close')
    await expect(popup.details).toBeHidden()
    await popup.card('Alpha Knight').click()
    await popup.clickButton('Unfollow')
    await expect.poll(popup.cards).toEqual(['Story FILLER'])
    await expect.poll(api.followed).toEqual(['filler'])
})

test('all series of a large account can be reached', async ({ server, browser1 }) => {
    const titles = range(1, 80).map((number) => `Large ${String(number).padStart(3, 0)}`)
    const sources = titles.map((title) => createSource(title.replace(' ', ''), { title }))
    const popup = await openPopup({ server, browser1 }, sources, sources.map((source) => createChapter(source, 1, { age: HOUR })))
    expect(await popup.cards()).toEqual(titles)
    await popup.showStories()
    await expect.poll(popup.stories).toEqual(titles)
    await popup.page.getByText('Large 080').click()
    await expect(popup.details).toContainText('Large 080')
})
