/*
 * One site for each detector of the content script, with the markup of the real site. All of them have the same series.
 *
 * source: what has to be sent to the server to follow it
 * series: page of the series, chapter(4): page of a chapter. Both are { url, html }
 */
const { html, images } = require('./html')

const TITLE = 'Solo Hero'
const UUID = '5f1c2a9e-0b7d-4c3e-9a55-d0c1b2a39482'

// how WordPress writes the number of a chapter
const slug = (number) => `chapter-${String(number).replace('.', '-')}`

const jsonLd = (data) => `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...data })}</script>`

const breadcrumb = (...items) => `
    <div class="ts-breadcrumb bixbox"><ol itemscope itemtype="http://schema.org/BreadcrumbList">${items.map(([name, url], index) => `
        <li itemprop="itemListElement" itemscope itemtype="http://schema.org/ListItem">
            <a itemprop="item" href="${url}"><span itemprop="name">${name}</span></a>
            <meta itemprop="position" content="${index + 1}">
        </li>`).join('')}
    </ol></div>`

const fanfox = {
    source: { type: 'fanfox', mangaId: 'solo_hero', title: TITLE, url: 'https://fanfox.net/manga/solo_hero/' },
    series: {
        url: 'https://fanfox.net/manga/solo_hero/',
        html: html(`<div class="detail-info-right"><p class="detail-info-right-title"><span class="detail-info-right-title-font">${TITLE}</span></p></div>`)
    },
    chapter: (number) => ({
        url: `https://fanfox.net/manga/solo_hero/c${String(number).padStart(3, 0)}/1.html`,
        html: html(`
            <div class="reader-header-title">
                <p class="reader-header-title-1"><a href="/manga/solo_hero/">${TITLE}</a></p>
                <p class="reader-header-title-2">Ch.${String(number).padStart(3, 0)}</p>
            </div>${images()}`)
    })
}

const webtoon = {
    source: { type: 'webtoon', mangaId: '1234', title: TITLE, url: 'https://www.webtoons.com/en/fantasy/solo-hero' },
    series: {
        url: 'https://www.webtoons.com/en/fantasy/solo-hero/list?title_no=1234',
        html: html(`<div id="container"><div class="detail_header"><div class="info"><h1 class="subj">${TITLE}</h1></div></div></div>`)
    },
    chapter: (number) => ({
        url: `https://www.webtoons.com/en/fantasy/solo-hero/ep-${number}/viewer?title_no=1234&episode_no=${number}`,
        html: html(`<div id="container"><div class="info"><a class="subj">${TITLE}</a><h1 class="subj_episode">Ep. ${number}</h1></div>${images()}</div>`)
    })
}

const genkan = {
    source: { type: 'genkan', mangaId: '42', title: TITLE, url: 'https://genkan.example/comics/42-solo-hero' },
    series: {
        url: 'https://genkan.example/comics/42-solo-hero',
        html: html(`<h5>${TITLE}</h5><footer>Powered by Genkan.</footer>`, { head: `<meta property="og:title" content="${TITLE}">` })
    },
    chapter: (number) => ({
        url: `https://genkan.example/comics/42-solo-hero/1/${number}`,
        html: html(`<div class="heading"><h6>${TITLE}</h6></div>${images()}<footer>Powered by Genkan.</footer>`)
    })
}

const mangastream = {
    source: { type: 'mangastream', mangaId: 'solo-hero', title: TITLE, url: 'https://stream.example/manga/solo-hero/' },
    series: {
        url: 'https://stream.example/manga/solo-hero/',
        html: html(`
            ${breadcrumb(['Stream', 'https://stream.example/'], [TITLE, 'https://stream.example/manga/solo-hero/'])}
            <h1 class="entry-title" itemprop="name">${TITLE}</h1>`)
    },
    chapter: (number, title = TITLE, seriesSlug = 'solo-hero') => ({
        url: `https://stream.example/${seriesSlug}-${slug(number)}/`,
        html: html(`
            ${breadcrumb(['Stream', 'https://stream.example/'], [title, `https://stream.example/manga/${seriesSlug}/`], [`Chapter ${number}`, '#'])}
            <div class="headpost">
                <h1 class="entry-title" itemprop="name">${title} Chapter ${number}</h1>
                <div class="allc">All chapters are in <a href="https://stream.example/manga/${seriesSlug}/">${title}</a></div>
            </div>${images()}`)
    })
}

const leviathan = {
    source: { type: 'leviathan', mangaId: 'solo-hero', title: TITLE, url: 'https://leviatanscans.com/manga/solo-hero' },
    series: {
        url: 'https://leviatanscans.com/manga/solo-hero/',
        html: html(`<div class="post-title"><h1><span class="manga-title-badges">HOT</span> ${TITLE}</h1></div>`)
    },
    chapter: (number) => ({
        url: `https://leviatanscans.com/manga/solo-hero/chapter-${number}/`,
        html: html(`<h1 id="chapter-heading">${TITLE} - Chapter ${number}</h1><input type="hidden" data-chapter="chapter-${number}">${images()}`)
    })
}

const mangadex = {
    source: { type: 'mangadex', mangaId: UUID, title: TITLE, url: `https://api.mangadex.org/manga/${UUID}` },
    series: {
        url: `https://mangadex.org/title/${UUID}/solo-hero`,
        html: html(`<div class="manga"><div class="title"><p>${TITLE}</p></div></div>`)
    },
    chapter: (number) => ({
        url: `https://mangadex.org/chapter/0a1b2c3d-1111-4222-8333-${String(number).replace('.', '').padStart(12, 0)}/1`,
        html: html(`<a class="text-primary" href="/title/${UUID}/solo-hero">${TITLE}</a><div class="chapter">Ch. ${number}</div>${images()}`)
    })
}

const reaper = {
    source: { type: 'reaper', mangaId: 'solo-hero', title: TITLE, url: 'https://reaperscans.com/series/solo-hero' },
    series: {
        url: 'https://reaperscans.com/series/solo-hero',
        html: html(`<main><div id="content"><h1>${TITLE}</h1></div></main>`)
    },
    chapter: (number) => ({
        url: `https://reaperscans.com/series/solo-hero/chapter-${number}`,
        html: html(`<main><nav class="fixed"><h1>Chapter ${number}</h1></nav><h2>${TITLE}</h2>${images()}</main>`)
    })
}

const asura = {
    // the site adds its current build to each slug, it's removed but the "-" stays
    source: { type: 'asura', mangaId: 'solo-hero-', title: TITLE, url: 'https://asurascans.com/comics/solo-hero-' },
    series: {
        url: 'https://asurascans.com/comics/solo-hero-c987e2a8',
        html: html(`<h1>${TITLE}</h1>`, { title: `${TITLE} | Asura Scans` })
    },
    chapter: (number) => ({
        url: `https://asurascans.com/comics/solo-hero-c987e2a8/chapter/${number}`,
        html: html(`<h1>${TITLE}</h1>${images()}`, { title: `${TITLE} Chapter ${number} - Read Online | Asura Scans` })
    })
}

const madara = {
    source: { type: 'madara', mangaId: '1001', title: TITLE, url: 'https://manhua.example/manga/solo-hero/' },
    series: {
        url: 'https://manhua.example/manga/solo-hero/',
        html: html(`
            <ol class="breadcrumb"><li><a href="/">Home</a></li><li><a href="/manga/solo-hero/">${TITLE}</a></li></ol>
            <div class="post-title"><h1><span class="manga-title-badges">HOT</span> ${TITLE}</h1></div>
            <input type="hidden" class="rating-post-id" value="1001">
            <div id="manga-chapters-holder" data-id="1001"></div>`)
    },
    chapter: (number) => ({
        url: `https://manhua.example/manga/solo-hero/${slug(number)}/`,
        html: html(`
            <h1 id="chapter-heading">${TITLE} - Chapter ${number}</h1>
            <div id="manga-reading-nav-head" data-id="1001"></div>
            <input type="hidden" id="wp-manga-current-chap" data-chapter="${slug(number)}" value="${slug(number)}">${images()}`)
    })
}

// Other pages which have to lead to the same source or chapter
const variants = {
    'asura, old host and path': {
        page: { url: 'https://asuracomic.net/series/solo-hero-1a2b3c4d', html: asura.series.html },
        source: { ...asura.source, url: 'https://asuracomic.net/series/solo-hero-' }
    },
    // address without the series, everything is read from the metadata
    'asura, metadata only': {
        page: {
            url: 'https://asurascans.com/read/987',
            html: html(images(), {
                title: 'Reader',
                head: `<meta property="og:title" content="${TITLE} Chapter 4 - Read Online | Asura Scans">${jsonLd({
                    '@type': 'BreadcrumbList',
                    itemListElement: [
                        { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://asurascans.com' },
                        { '@type': 'ListItem', position: 2, name: 'Comics', item: 'https://asurascans.com/comics' },
                        { '@type': 'ListItem', position: 3, name: TITLE, item: 'https://asurascans.com/comics/solo-hero-c987e2a8' }
                    ]
                })}`
            })
        },
        source: asura.source
    },
    'mangastream, link back to the series': {
        page: {
            url: 'https://stream.example/solo-hero-chapter-4/',
            html: html(`
                <div class="readingnavtop">
                    <div class="backseries"><a href="https://stream.example/manga/solo-hero/">Back</a></div>
                    <div class="chpnw">Chapter 4</div>
                </div>
                <div class="headpost"><h1 itemprop="name">${TITLE} Chapter 4</h1></div>${images()}`)
        },
        source: mangastream.source
    },
    'madara, other elements': {
        page: {
            url: 'https://manhua.example/manga/solo-hero/',
            html: html(`<h1 class="entry-title">${TITLE}</h1><a class="wp-manga-action-button" data-post="1001">Bookmark</a>
                ${jsonLd({ '@type': 'Article', headline: TITLE })}`)
        },
        source: madara.source
    }
}

const sites = { fanfox, webtoon, genkan, mangastream, leviathan, mangadex, reaper, asura, madara }

module.exports = { TITLE, sites, variants }
