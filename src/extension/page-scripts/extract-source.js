import { extractMostFrequentValue, findChapterNumber } from '../../common/utils'

const { origin, pathname, hostname } = location
const getElement = (selector) => document.querySelector(selector)
const getText = (selector) => getElement(selector)?.innerText.trim()
const hasClass = (names) => document.getElementsByClassName(names).length > 0
const getLastPart = (url) => url.split(/[?#]/)[0].split('/').filter(Boolean).pop()

function readFanfox () {
    const [path, mangaId] = pathname.match(/^\/manga\/([^/]+)\//) || []
    return {
        type: 'fanfox',
        mangaId,
        title: getText('.reader-header-title-1 a:first-child') || getText('.detail-info-right-title-font') || getText('.manga-detail p.title'),
        url: path && origin + path,
        chapter: getText('.reader-header-title-2')?.match(/Ch\.0*(\d[\d.]*)$/)?.[1]
    }
}

function readWebtoons () {
    const query = new URLSearchParams(location.search)
    return {
        type: 'webtoon',
        mangaId: query.get('title_no'),
        title: getText('#container .info .subj'),
        url: location.href.split('/').slice(0, 6).join('/'),
        chapter: query.get('episode_no')
    }
}

function readMangadex () {
    const isChapter = pathname.startsWith('/chapter/')
    const link = getElement('a.text-primary[href*="/title/"]')
    const chapter = getText('.chapter')?.match(/Ch\..*/)?.[0]
    // the site adds its content later
    if (isChapter && !chapter) return

    const mangaId = (isChapter ? link?.href : location.href)?.match(/\/title\/([\w-]+)/)?.[1]
    return {
        type: 'mangadex',
        mangaId,
        title: isChapter ? link?.innerText.trim() : getText('.manga .title p'),
        url: mangaId && `https://api.mangadex.org/manga/${mangaId}`,
        chapter: isChapter ? findChapterNumber(chapter) : undefined
    }
}

function readAsuraNovel () {
    // Comics can have the same name, but their ids end with "-"
    const mangaId = pathname.split('/')[2]?.replace(/-[a-z0-9]{8}$/, '')
    return {
        type: 'asura-novel',
        mangaId,
        // the heading of a chapter doesn't contain the title
        title: `${document.title.replace(/(\s+Chapter [\d.]+ - .*)?\s+[-|] Asura Scans$/, '')} (Novel)`,
        url: mangaId && `${origin}/novels/${mangaId}`,
        chapter: pathname.match(/\/chapter\/([\d.]+)/)?.[1]
    }
}

function readAsura () {
    if (pathname.startsWith('/novels/')) return readAsuraNovel()

    // the site adds its current build to the id of each series
    const path = pathname.match(/^\/(?:series|comics)\/[^/]+/)?.[0].replace(/-[a-z0-9]{8}$/, '-')
    return {
        type: 'asura',
        mangaId: path?.split('/')[2],
        title: getText('h1') || document.title.replace(/(\s*Chapter\s+[\d.]+\s*-\s*Read Online)?\s*\|\s*Asura Scans$/i, ''),
        url: path && origin + path,
        chapter: pathname.match(/\/chapter\/([\d.]+)/)?.[1]
    }
}

function readGenkan () {
    const [path, mangaId] = pathname.match(/^\/comics\/(\d+)-[-\w]*/)
    // /comics/<id>-<name>/<volume>/<chapter>
    const chapter = pathname.match(/\/\d+\/(\d[\d.]*)$/)?.[1]
    return {
        type: 'genkan',
        mangaId,
        title: chapter ? getText('.heading h6') : getElement('meta[property*="title"]')?.content.trim(),
        url: origin + path,
        chapter
    }
}

function readMangastream () {
    const breadcrumb = getElement('[itemtype="http://schema.org/BreadcrumbList"] meta[itemprop="position"][content="2"]')
        ?.closest('[itemtype="http://schema.org/ListItem"]')
        ?.querySelector('a')
    const url = getElement('.readingnavtop .backseries a')?.href || breadcrumb?.href
    if (!url) {
        // Series page without breadcrumb. Many blogs have such an image as well, but no list of chapters.
        return document.getElementById('chapterlist') && {
            type: 'mangastream',
            mangaId: getLastPart(pathname),
            title: getElement('#content .hentry .thumb img')?.title,
            url: origin + pathname
        }
    }

    const mangaId = getLastPart(url)
    const title = getText('.headpost .allc a') ||
        getText('.headpost [itemprop="name"]')?.split(/( –|\s+chapter)/i)[0] ||
        breadcrumb?.innerText.trim()
    if (!title) return

    // the title and the slug of the series may contain numbers as well
    const heading = getText('.readingnavtop .chpnw, .headpost [itemprop="name"]')?.replace(title, '')
    const slug = getLastPart(location.href).toLowerCase()
        .replace(mangaId.toLowerCase(), '')
        .replace(title.replace(/\s+/g, '-').toLowerCase(), '')
    return { type: 'mangastream', mangaId, title, url, chapter: findChapterNumber(heading) || findChapterNumber(slug) }
}

function readMadara () {
    const getByClass = (name) => document.getElementsByClassName(name)[0]
    const mangaId = extractMostFrequentValue([
        getByClass('rating-post-id')?.value,
        getByClass('wp-manga-action-button')?.dataset.post,
        getByClass('chapter-selection')?.dataset.manga,
        document.getElementById('manga-chapters-holder')?.dataset.id,
        getByClass('bookmark')?.dataset.id,
        document.getElementById('manga-reading-nav-head')?.dataset.id,
        document.getElementById('manga-reading-nav-foot')?.dataset.id
    ])
    // all pages which aren't about manga end here
    if (!mangaId) return

    const jsonLd = Array.from(document.querySelectorAll('script[type="application/ld+json"]'), (script) => script.textContent).join()
    const headline = /"headline":\s*"([^"]*)"/.exec(jsonLd)?.[1] || ''
    // without the badges inside of the heading
    const heading = Array.from(getElement('.post-title h1, h1.entry-title')?.childNodes || [])
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent)
        .join('')

    return {
        type: 'madara',
        mangaId,
        title: extractMostFrequentValue([
            getText('ol.breadcrumb > li:nth-child(2)'),
            new DOMParser().parseFromString(headline, 'text/html').body.textContent.trim(),
            document.getElementById('chapter-heading')?.innerText.split(' - ')[0].trim(),
            heading.trim(),
            getElement('.rate-title')?.title.trim()
        ]),
        url: location.href.match(/https?:\/\/[^/]*\/[^/]*\/[^/]*\//)?.[0],
        chapter: extractMostFrequentValue(
            Array.from(document.querySelectorAll('[data-chapter]:not([data-action="bookmark"])'), ({ dataset }) => findChapterNumber(dataset.chapter))
        )
    }
}

const HOSTS = {
    'fanfox.net': readFanfox,
    'webtoons.com': readWebtoons,
    'mangadex.org': readMangadex,
    'asuracomic.net': readAsura,
    'asurascans.com': readAsura
}

// Reading the complete HTML is slow on big pages, so the address has to fit first
const isGenkan = () => /^\/comics\/\d+-/.test(pathname) && document.documentElement.innerHTML.includes('Powered by Genkan.')

// Looking for a class is much faster than a selector with several levels
const isMangastream = () => hasClass('ts-breadcrumb bixbox') ||
    hasClass('backseries') && getElement('.readingnavtop .backseries a') ||
    hasClass('allc') && getElement('.headpost .allc a') ||
    hasClass('hentry') && hasClass('thumb') && getElement('#content .hentry .thumb img')

// Returns { source: { type, mangaId, title, url }, chapter }, or nothing on all pages without a series
export function extractSource () {
    const readHost = HOSTS[hostname.split('.').slice(-2).join('.')]
    const read = readHost || isGenkan() && readGenkan || isMangastream() && readMangastream || readMadara
    const { chapter, ...source } = read() || {}
    if (source.mangaId && source.title && source.url) {
        return { source, chapter }
    }
}
