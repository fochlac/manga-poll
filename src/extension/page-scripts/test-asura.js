function readMeta (selector) {
    return document.querySelector(selector)?.getAttribute('content')?.trim()
}

function readBreadcrumbSeries () {
    const scripts = Array.from(document.querySelectorAll('script[type="application/ld+json"]'))
    for (const script of scripts) {
        try {
            const data = JSON.parse(script.textContent)
            if (data?.['@type'] === 'BreadcrumbList' && Array.isArray(data.itemListElement)) {
                return data.itemListElement.find((item) => item?.position === 3)
            }
        }
        catch (e) {}
    }
}

function getAsuraTitle () {
    const headingTitle = document.querySelector('h1')?.innerText?.trim()
    if (headingTitle) {
        return headingTitle
    }

    const breadcrumbSeries = readBreadcrumbSeries()
    if (breadcrumbSeries?.name) {
        return String(breadcrumbSeries.name).trim()
    }

    const ogTitle = readMeta('meta[property="og:title"], meta[name="twitter:title"]')
    if (ogTitle) {
        return ogTitle
            .replace(/\s*Chapter\s+[\d.]+\s*-\s*Read Online\s*\|\s*Asura Scans$/i, '')
            .replace(/\s*\|\s*Asura Scans$/i, '')
            .trim()
    }

    return document.title
        ?.replace(/\s*Chapter\s+[\d.]+\s*-\s*Read Online\s*\|\s*Asura Scans$/i, '')
        .replace(/\s*\|\s*Asura Scans$/i, '')
        .trim()
}

function getAsuraSeriesPath () {
    const path = window.location.pathname.match(/^\/(?:series|comics)\/[^/]*/)?.[0]
    if (path) {
        return path
    }

    const breadcrumbSeries = readBreadcrumbSeries()
    if (breadcrumbSeries?.item) {
        return new URL(breadcrumbSeries.item, window.location.origin).pathname
    }
}

function getAsuraChapter () {
    const chapterFromPath = window.location.pathname.match(/\/chapter\/([\d.]+)/)?.[1]
    if (chapterFromPath) {
        return chapterFromPath
    }

    return readMeta('meta[property="og:title"], meta[name="twitter:title"]')
        ?.match(/Chapter\s+([\d.]+)/i)?.[1]
}

export function testAsura () {
    const title = getAsuraTitle()
    const path = getAsuraSeriesPath()
    const url = path?.replace(/-([a-z0-9]{8})$/, '-')

    return {
        type: 'asura',
        id: url ? url.split('/')[2] : null,
        title,
        url: url ? `${window.location.origin}${url}` : null,
        chapter: getAsuraChapter()
    }
}
