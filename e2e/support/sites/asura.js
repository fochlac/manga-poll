// The server only reads the "latest updates" of the front page. Structure of the page from January 2027.
const { escape, formatAgo, html } = require('./html')

// The site adds its current build to each slug, clients remove it
const getSeriesPath = (slug) => `/comics/${slug}-c987e2a8`

// every value of the props is wrapped as [type, value]
const wrap = (object) => Object.fromEntries(Object.entries(object).map(([key, value]) => [key, [0, value]]))

const getProps = ({ slug, chapters }) => chapters.map(({ number, released, lockedUntil }) => [0, wrap({
    number,
    comic_public_url: getSeriesPath(slug),
    is_premium: lockedUntil > Date.now(),
    // also exists for free chapters
    early_access_until: new Date(lockedUntil || released).toISOString()
})])

const renderSeries = ({ title, url, chapters }) => `
    <div class="grid grid-cols-12 gap-2">
        <a href="${new URL(url).pathname}" class="col-span-4"><img src="/cover.png" alt="${escape(title)}"></a>
        <div class="col-span-8">
            <a href="${new URL(url).pathname}" class="font-bold text-base">${escape(title)}</a>
            ${chapters.map(({ number, url, released }) => `
                <div><a href="${new URL(url).pathname}"><span>Chapter <!-- -->${number}</span><time>${formatAgo(released)}</time></a></div>`).join('')}
        </div>
    </div>`

module.exports = {
    type: 'asura',
    host: 'asurascans.com',
    getMangaId: (slug) => `${slug}-c987e2a8`,
    getSeriesPath,
    getChapterPath: (slug, number) => `${getSeriesPath(slug)}/chapter/${number}`,
    render: ({ series }, path) => path === '/' && html(`
        <astro-island component-export="LatestUpdates" props="${escape(JSON.stringify({ chapters: [1, series.flatMap(getProps)] }))}">
            ${series.map(renderSeries).join('')}
        </astro-island>`, 'Asura Scans')
}
