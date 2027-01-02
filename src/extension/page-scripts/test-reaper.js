import { findChapterNumber } from '../../common/utils'

export function testReaper () {
    const title = document.querySelector('main h2, main #content h1')?.innerText?.trim()
    const url = window.location.pathname.match(/^\/series\/[^/]*/)?.[0]
    const chapter = findChapterNumber(document.querySelector('main .fixed h1')?.innerText)

    return {
        type: 'reaper',
        id: url ? url.split('/')[2] : null,
        title,
        url: url ? `${window.location.origin}${url}` : null,
        chapter
    }
}
