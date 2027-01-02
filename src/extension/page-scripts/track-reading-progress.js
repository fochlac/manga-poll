const SCROLL_PAUSE = 2000
const MAX_EVENTS = 10

function showSuccessBadge ({ title, chapter }) {
    const badge = document.createElement('div')
    badge.style.cssText = 'position: fixed; z-index: 1000000000; top: 16px; right: 8px; padding: 4px 16px; border-radius: 4px;' +
        'background: #ffff8d; color: #000c21; font: 16px system-ui;'
    // never as HTML, the title comes from a website
    badge.textContent = `Marked ${title} - Ch. ${chapter} as read.`
    document.documentElement.prepend(badge)
    setTimeout(() => badge.remove(), 5000)
}

export function trackProgress (url) {
    let isMarked = false
    function markRead () {
        if (isMarked) return
        isMarked = true
        chrome.runtime.sendMessage({ action: 'MARK_READ', id: url.id }, (isSaved) => isSaved && showSuccessBadge(url))
    }

    // some sites load a new page for each image
    const visits = Number(sessionStorage.getItem(url.id)) + 1
    sessionStorage.setItem(url.id, visits)
    if (visits > MAX_EVENTS) markRead()

    // events created by scripts of the page don't count
    let scrolls = 0
    let lastScroll = 0
    addEventListener('scroll', ({ isTrusted }) => {
        if (!isTrusted || Date.now() - lastScroll < SCROLL_PAUSE) return
        lastScroll = Date.now()
        const { scrollHeight, scrollTop } = document.documentElement
        const isHalfRead = scrollHeight > window.visualViewport.height * 4 && scrollTop / scrollHeight > 0.5
        if (isHalfRead || scrolls++ > MAX_EVENTS) markRead()
    }, { passive: true, capture: true })

    let clicks = 0
    addEventListener('click', ({ isTrusted }) => {
        if (isTrusted && clicks++ > MAX_EVENTS) markRead()
    }, { passive: true, capture: true })
}
