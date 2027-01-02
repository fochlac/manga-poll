const { test, expect, APP_HOST, HOUR, createChapter, createSource } = require('../support')

test.describe('stats page', () => {
    const openStats = async (openBrowser) => (await openBrowser()).openPage(`https://${APP_HOST}/stats.html`)

    test('shows titles, addresses and warnings as text', async ({ server, openBrowser }) => {
        const attack = (id) => `<img src=x onerror="window.attack='${id}'">"'><script>window.attack='${id}'</script>`
        const hour = `${new Date().toISOString().slice(0, 14)}00`
        const src = createSource('attack1111', { title: attack('title'), url: 'https://madara.example/manga/a/"\'><img src=x onerror="window.attack=\'url\'">' })
        const scriptUrl = createSource('attack2222', { title: 'Script Address', url: 'javascript:window.attack=\'link\'//.madara.example/' })
        await server.start({
            sources: [src, scriptUrl],
            warnings: { 'madara.example': { warnings: { [hour]: { count: 2, warnings: [attack('warning')] } }, chapterWarnings: {} } }
        })
        const page = await openStats(openBrowser)
        const host = page.locator('.host[data-id="madara.example"]')
        await expect(host.locator('.chtitle a')).toContainText(src.title)
        await expect(host.locator('.chtitle')).toHaveAttribute('title', src.title)
        await expect(host.locator('.chtitle a')).toHaveAttribute('href', src.url)
        await expect(page.locator('a[href^="javascript"]')).toHaveCount(0)

        await host.locator('.title .titletext').click()
        await host.locator('svg.edit').click()
        await expect(page.locator('#edit-manga-title')).toHaveText(src.title)
        await expect(page.locator('#edit-url')).toHaveText(src.url)
        await page.locator('#edit-dialog .closebutton').click()
        await host.locator('svg.delete').click()
        await expect(page.locator('#delete-title')).toHaveText(src.title)
        await page.locator('#delete-dialog .closebutton').click()
        await host.locator('.title .warning').click()
        await expect(page.locator('#warnings .message')).toContainText(attack('warning'))

        await expect(page.locator('#stats img, #warnings img, .dialog img, #stats script')).toHaveCount(0)
        expect(await page.evaluate(() => window.attack)).toBeUndefined()
    })

    test('lists each host once, also after a refresh, and hides warnings', async ({ server, api, openBrowser }) => {
        const src = createSource('page111111')
        const other = createSource('page222222', { type: 'genkan', url: 'https://genkan.example/comics/one' })
        const hour = `${new Date().toISOString().slice(0, 14)}00`
        const message = 'Invalid url found for Story "A" & \'B\': {"url":"https://madara.example/<x>"}'
        await server.start({
            sources: [src, other],
            chapters: [createChapter(src, 1, { age: HOUR })],
            warnings: { 'madara.example': { warnings: { [hour]: { count: 2, warnings: [message] } }, chapterWarnings: {} } }
        })
        const page = await openStats(openBrowser)
        const hosts = page.locator('.host .titletext')
        await expect(hosts).toHaveText(['genkan.example\u00a0(1)', 'madara.example\u00a0(1)'])
        await expect(page.locator('#stats')).not.toContainText('undefined')
        await expect(page.locator('.title .warning')).toHaveCount(1)

        // refreshes when the tab becomes visible
        await Promise.all([
            page.waitForResponse(/api\/stats\/sources/),
            page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
        ])
        await expect(hosts).toHaveText(['genkan.example\u00a0(1)', 'madara.example\u00a0(1)'])

        await page.locator('.title .warning').click()
        await expect(page.locator('#warnings .message')).toContainText(message)
        await page.locator('#warnings .stop').click()
        await page.locator('#passcode-input').fill(server.adminPassword())
        await page.locator('#passcode-button').click()
        await expect(page.locator('#warnings .stop')).toHaveCount(0)
        expect((await api.get('/stats/warnings/blacklist')).payload).toEqual({ [message]: true })
    })
})
