// The server only reads the "latest updates" of the front page. Structure of the page from January 2027.
const { escape, formatAgo, html } = require('./html')

// The site adds its current build to each slug, clients remove it
const SUFFIX = 'c987e2a8'
const getSeriesPath = (slug) => `/comics/${slug}-${SUFFIX}`
const getChapterPath = (slug, number) => `${getSeriesPath(slug)}/chapter/${number}`

// every value of the props is wrapped as [type, value]
const wrap = (value) => (Array.isArray(value)
    ? [1, value.map(wrap)]
    : [0, value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, wrap(entry)])) : value])

function renderFrontPage (site) {
    const list = Array.from(site.series.values())
    const chapters = list.flatMap(({ slug, title, chapters }) => chapters.map(({ number, released, lockedUntil }) => ({
        name: String(number),
        number,
        published_at: new Date(released).toISOString(),
        comic_name: title,
        comic_slug: slug,
        comic_public_url: getSeriesPath(slug),
        is_premium: lockedUntil > Date.now(),
        // also exists for free chapters
        early_access_until: new Date(lockedUntil || released).toISOString()
    })))

    return html(`
        <astro-island component-export="LatestUpdates" props="${escape(JSON.stringify({ chapters: wrap(chapters), mode: [0, 'comics'] }))}">
            <section><h2>Latest Updates</h2>${list.map(({ slug, title, chapters }) => `
                <div class="grid grid-cols-12 gap-2">
                    <a href="${getSeriesPath(slug)}" class="col-span-4"><img src="/cover.png" alt="${escape(title)}"></a>
                    <div class="col-span-8">
                        <a href="${getSeriesPath(slug)}" class="font-bold text-base">${escape(title)}</a>
                        ${chapters.slice(0, 3).map(({ number, released }) => `
                            <div><a href="${getChapterPath(slug, number)}" class="group grid">
                                <span>Chapter <!-- -->${number}</span><time>${formatAgo(Date.now() - released)}</time>
                            </a></div>`).join('')}
                    </div>
                </div>`).join('')}
            </section>
        </astro-island>`, 'Asura Scans')
}

const renderSeries = ({ title }) => html(`<h1>${escape(title)}</h1>`, `${title} | Asura Scans`)

const renderChapter = ({ title }, { number, lockedUntil }) => html(`
    <h1>${escape(title)}</h1>
    ${lockedUntil > Date.now() ? '<p>Early access</p>' : '<div style="height: 6000px">Page 1</div>'}
`, `${title} Chapter ${number} - Read Online | Asura Scans`)

module.exports = {
    type: 'asura',
    hosts: ['asurascans.com', 'www.asurascans.com', 'asuracomic.net'],
    getMangaId: (slug) => `${slug}-`,
    getSeriesPath,
    getChapterPath,
    getSourceUrl: ({ slug }, { baseUrl }) => `${baseUrl}/comics/${slug}-`,
    render ({ site, path }) {
        if (path === '/') {
            return renderFrontPage(site)
        }
        for (const series of site.series.values()) {
            if (path === getSeriesPath(series.slug)) {
                return renderSeries(series)
            }
            const chapter = series.chapters.find(({ number }) => path === getChapterPath(series.slug, number))
            if (chapter) {
                return renderChapter(series, chapter)
            }
        }
    }
}
