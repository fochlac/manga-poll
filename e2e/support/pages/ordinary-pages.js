// Pages without a manga series. The extension runs on all of them and must not do anything.
const { html, images } = require('./html')

const paragraph = '<p>Lorem ipsum dolor sit amet, <a href="/a/b/c/">consectetur</a> adipiscing elit, sed do eiusmod tempor.</p>'

module.exports = {
    'nothing about manga': {
        url: 'https://news.example/world/today/',
        html: html(`<h1 class="entry-title">News of the day</h1>${paragraph}`)
    },
    'only the words': {
        url: 'https://blog.example/manga/best-of-2026/chapter-5/',
        html: html(`
            <ol class="breadcrumb"><li><a href="/">Home</a></li><li><a href="/manga/">Manga</a></li></ol>
            <h1 class="entry-title">The best manga of 2026 - Chapter 5</h1>
            <p>Read the newest chapter of your favorite manhwa, webtoons.com, asurascans.com and mangadex.org are my favorites.</p>
            <button class="bookmark">Bookmark</button>${images()}`, { title: 'Manga - Chapter 5' })
    },
    'a blog with the structure of a manga site': {
        url: 'https://blog.example/2026/my-post-7/',
        html: html(`<div id="content"><article class="hentry"><div class="thumb"><img title="My post"></div>${paragraph}</article></div>`)
    },
    'very big': {
        url: 'https://big.example/a/b/',
        html: html(`<h1>Big</h1>${paragraph.repeat(20000)}`)
    },
    empty: { url: 'https://empty.example/', html: html('') },
    'front page of a supported site': {
        url: 'https://asurascans.com/',
        html: html('<h1>Latest Updates</h1><a href="/comics/solo-hero-c987e2a8">Solo Hero</a>', { title: 'Asura Scans' })
    },
    'front page of another supported site': {
        url: 'https://fanfox.net/',
        html: html('<a href="/manga/solo_hero/">Solo Hero</a>')
    }
}
