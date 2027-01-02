import { findChapterNumber } from '../../common/utils'

const getLastPart = (url) => url?.split(/[?#]/)[0].split('/').filter((part) => part.trim().length).pop()

// The title and the slug of the series may contain numbers as well
function getChapter (name, id) {
    const heading = document.querySelector('.readingnavtop .chpnw, .headpost [itemprop="name"]')?.innerText || ''
    const slug = getLastPart(location.href).toLowerCase()

    return findChapterNumber(heading.replace(name, '')) ||
        findChapterNumber(slug.replace(id.toLowerCase(), '').replace(name.replace(/\s+/g, '-').toLowerCase(), ''))
}

export function testMangastream () {
    const breadcrumpLink = document.querySelector('[itemtype="http://schema.org/BreadcrumbList"] meta[itemprop="position"][content="2"]')
        ?.closest('[itemtype="http://schema.org/ListItem"]')
        ?.querySelector('a')
    const url = document.querySelector('.readingnavtop .backseries a')?.href || breadcrumpLink?.href

    if (!url) {
        // Series page without breadcrumb. Many blogs have such an image as well, but no list of chapters.
        const thumbnail = document.querySelector('#content .hentry .thumb img')
        return thumbnail && document.getElementById('chapterlist') && {
            type: 'mangastream',
            id: getLastPart(location.pathname),
            title: thumbnail.title,
            url: location.origin + location.pathname
        }
    }

    const id = getLastPart(url)
    const name = document.querySelector('.headpost .allc a')?.innerText ||
        document.querySelector('.headpost [itemprop="name"]')?.innerText?.split(/( –|\s+chapter)/i)?.[0] ||
        breadcrumpLink?.querySelector('span')?.innerText

    return name && {
        type: 'mangastream',
        id,
        title: name,
        url,
        chapter: getChapter(name, id)
    }
}
