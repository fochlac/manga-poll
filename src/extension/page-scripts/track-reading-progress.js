import { executeOnce, randomId } from '../../common/utils'

const controller = chrome || browser

function markRead (url) {
    return new Promise((resolve, reject) => {
        controller.runtime.sendMessage({
            action: 'MARK_READ',
            url
        }, (response) => {
            if (response?.action === 'MARK_READ_SUCCESS') {
                resolve(null)
            }
            else {
                reject(response)
            }
        })
    })
}

export function trackProgress (url, source) {
    if (url?.id) {
        let hide
        const markReadOnce = executeOnce(() => {
            markRead(url)
                .then(() => {
                    const hideFunction = showSuccessBadge(source.title, url.chapter)
                    hide = () => setTimeout(() => hideFunction(), 2500)
                })
                .catch((response) => console.warn('Manga-Scout is unable to mark this chapter as read.', response))
        })

        const pageView = sessionStorage.getItem(url.id)
        if (!pageView) {
            sessionStorage.setItem(url.id, 1)
        }
        else if ([10, 11].includes(Number(pageView))) {
            markReadOnce()
        }
        else {
            sessionStorage.setItem(url.id, Number(pageView) + 1)
        }

        let scrollevents = 0
        let skip = false
        // events created by scripts of the page don't count
        addEventListener('scroll', ({ isTrusted }) => {
            if (!skip && isTrusted) {
                skip = true
                const page = document.documentElement
                if (scrollevents > 10 || page.scrollHeight > window.visualViewport.height * 4 && page.scrollTop / page.scrollHeight > 0.5) {
                    markReadOnce()
                }
                scrollevents++
                setTimeout(() => {
                    skip = false
                }, 2000)
            }
            if (typeof hide === 'function') {
                hide()
                hide = null
            }
        }, {passive: true, capture: true})

        let clickevents = 0
        addEventListener('click', ({ isTrusted }) => {
            if (!isTrusted) return
            if (clickevents > 10) {
                markReadOnce()
                if (typeof hide === 'function') {
                    hide()
                    hide = null
                }
            }
            clickevents++
        }, {passive: true, capture: true})
    }
}

function showSuccessBadge (title, chapter) {
    const div = document.createElement('div')
    // class names must not start with a digit
    const id = `c_${randomId(5)}`
    div.innerHTML = `
        <style>
            .${id} {
                position: fixed;
                top: 16px;
                z-index: 1000000000;
                color: #000c21;
                display: flex;
                flex-wrap: wrap;
                justify-content: center;
                background: #ffff8d;
                right: 8px;
                text-align: center;
                padding: 4px 16px;
                border-radius: 4px;
            }
            .${id} p {
                margin: 0;
                font-family: system-ui;
                font-size: 16px;
            }
        </style>
        <p></p>
        `
    // never part of the HTML, the title comes from a website
    div.querySelector('p').textContent = `Marked ${title} - Ch. ${chapter} as read.`

    div.className = id

    document.documentElement.prepend(div)

    return () => div.remove()
}
