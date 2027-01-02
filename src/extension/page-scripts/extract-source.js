import { testAsura } from './test-asura'
import { testFanFox } from './test-fanfox'
import { testGenkan } from './test-genkan'
import { testMadara } from './test-madara'
import { testMangadex } from './test-mangadex'
import { testMangastream } from './test-mangastream'
import { testReaper } from './test-reaper'
import { testWebtoons } from './test-webtoon'

const HOSTS = [
    ['fanfox.net', testFanFox],
    ['webtoons.com', testWebtoons],
    ['mangadex.org', testMangadex],
    ['reaperscans.com', testReaper],
    ['asuracomic.net', testAsura],
    ['asurascans.com', testAsura]
]

const hasClass = (names) => document.getElementsByClassName(names).length > 0

// Reading the complete HTML is slow on big pages, so the address has to fit first
const isGenkan = () => /\/comics\/\d+-/.test(location.pathname) && document.documentElement.innerHTML.includes('Powered by Genkan.')

// Looking for a class is much faster than a selector with several levels
const isMangastream = () => hasClass('ts-breadcrumb bixbox') ||
    hasClass('backseries') && document.querySelector('.readingnavtop .backseries a') ||
    hasClass('allc') && document.querySelector('.headpost .allc a') ||
    hasClass('hentry') && hasClass('thumb') && document.querySelector('#content .hentry .thumb img')

function getDetector () {
    const { hostname } = location
    const entry = HOSTS.find(([host]) => hostname === host || hostname.endsWith(`.${host}`))
    if (entry) return entry[1]
    if (isGenkan()) return testGenkan
    if (isMangastream()) return testMangastream
    return testMadara
}

// Returns { type, id, title, url, chapter? }, or nothing on all other pages
export function extractSource () {
    try {
        const result = getDetector()()
        if (result?.title && result.url && result.id) {
            return result
        }
    }
    catch (e) {
        console.warn('Manga-Scout is unable to read this page.', e)
    }
}
