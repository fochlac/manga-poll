import { decodeHTMLEntities, extractMostFrequentValue, findChapterNumber } from '../../common/utils'

const getByClass = (name) => document.getElementsByClassName(name)[0]

export function testMadara () {
    const id = extractMostFrequentValue([
        getByClass('rating-post-id')?.value,
        getByClass('wp-manga-action-button')?.dataset.post,
        getByClass('chapter-selection')?.dataset.manga,
        document.getElementById('manga-chapters-holder')?.dataset.id,
        getByClass('bookmark')?.dataset.id,
        document.getElementById('manga-reading-nav-head')?.dataset.id,
        document.getElementById('manga-reading-nav-foot')?.dataset.id
    ])
    // all pages which aren't about manga end here
    if (!id) return

    const header = document.querySelector('.post-title h1') || document.querySelector('h1.entry-title')
    const title = extractMostFrequentValue([
        document.querySelector('ol.breadcrumb > li:nth-child(2)')?.innerText,
        Array.from(document.querySelectorAll('script[type="application/ld+json"]'))
            .map((script) => /"headline":\s*"([^"]*)"/.exec(script.innerText)?.[1]).find((h) => h),
        document.getElementById('chapter-heading')?.innerText?.split(' - ')[0],
        header && Array.from(header.childNodes).reduce((title, node) => title + (node.nodeType === 3 ? node.textContent : ''), ''),
        document.querySelector('.rate-title')?.title
    ].map((title) => typeof title === 'string' && decodeHTMLEntities(title).trim()))

    const url = location.href.match(/https?:\/\/[^/]*\/[^/]*\/[^/]*\//)?.[0]
    const chapter = extractMostFrequentValue(
        Array.from(document.querySelectorAll('[data-chapter]:not([data-action="bookmark"])'))
            .map((elem) => findChapterNumber(elem.dataset.chapter))
    )

    return {
        type: 'madara',
        id,
        title,
        url,
        chapter
    }
}
