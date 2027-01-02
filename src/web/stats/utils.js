const warningIcon = document.querySelector('.warning')

class SafeHtml {
    constructor (text) {
        this.text = text
    }
    toString () {
        return this.text
    }
}

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }

const toHtml = (value) => {
    if (Array.isArray(value)) return value.map(toHtml).join('')
    return value instanceof SafeHtml ? value.text : String(value ?? '').replace(/[&<>"']/g, (char) => ENTITIES[char])
}

/*
 * Template tag, everything that is inserted is escaped except for the result of another template. Titles, addresses and
 * warnings contain text from users and foreign pages, so never add them to innerHTML without this.
 */
export const html = (strings, ...values) =>
    new SafeHtml(strings.reduce((result, text, index) => result + toHtml(values[index - 1]) + text))

export const elementToHtml = (element) => new SafeHtml(element.outerHTML)

// other protocols could execute scripts
export const safeUrl = (url) => /^https?:\/\//i.test(url) ? url : '#'

export function date (date) {
    const dateRaw = new Date(date).toISOString().split('T')[0]
    const [y, m, d] = dateRaw.split('-')
    return `${d}.${m}.${y.slice(-2)}`
}

export function time (date) {
    const dateRaw = new Date(date).toTimeString()
    const [h, m] = dateRaw.split(':')
    return `${h}:${m}`
}

export function getWarningIcon (className) {
    const icon = warningIcon.cloneNode(true)
    className && icon.classList.add(className)
    return elementToHtml(icon)
}
