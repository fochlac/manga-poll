const HTML = `
    <style>
        .manga-scout {
            position: fixed;
            z-index: 10000;
            top: 50px;
            left: 100%;
            box-sizing: border-box;
            width: 300px;
            min-height: 66px;
            padding: 8px;
            background: #16151d;
            border: solid 1px #e5e5e5;
            color: #e5e5e5;
            font: 16px/18px sans-serif;
            transition: left ease-in-out 0.4s;
        }
        .manga-scout:hover {
            left: calc(100% - 300px);
        }
        .manga-scout-logo {
            position: absolute;
            top: -1px;
            right: 100%;
            box-sizing: border-box;
            width: 46px;
            height: 66px;
            padding-top: 7px;
            background: #16151d;
            border: solid 1px #e5e5e5;
            border-right: none;
            border-radius: 5px 0 0 5px;
            font-size: 10px;
            line-height: 8px;
            text-align: center;
        }
        .manga-scout-logo img {
            display: block;
            width: 30px;
            height: 30px;
            margin: 0 auto 4px;
        }
        .manga-scout-error {
            font-size: 12px;
            line-height: 15px;
        }
        .manga-scout-button {
            margin-top: 8px;
            font-weight: 600;
            color: cornflowerblue;
            cursor: pointer;
        }
    </style>
    <div class="manga-scout-logo"><img src="https://manga.fochlac.com/android-chrome-144x144.png" />Manga-Scout</div>
    <div class="manga-scout-title"></div>
    <div class="manga-scout-error"></div>
    <div class="manga-scout-button">Track Updates</div>
`

export function renderBookmark (source) {
    const banner = document.createElement('div')
    banner.className = 'manga-scout'
    banner.innerHTML = HTML
    // never part of the HTML, the title comes from the page
    banner.querySelector('.manga-scout-title').textContent = source.title
    const error = banner.querySelector('.manga-scout-error')
    const button = banner.querySelector('.manga-scout-button')

    button.addEventListener('click', ({ isTrusted }) => {
        // not for clicks created by scripts of the page
        if (!isTrusted) return

        button.textContent = 'Saving...'
        error.textContent = ''
        chrome.runtime.sendMessage({ action: 'SAVE_BOOKMARK', source }, (isSaved) => {
            if (isSaved) {
                return banner.remove()
            }
            button.textContent = 'Retry'
            error.textContent = 'Unable to create bookmark, please retry later and if it keeps failing,' +
                ' send an email with the time + url to "info@fochlac.com".'
        })
    })
    document.body.prepend(banner)
}
