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
    const [y, m, d] = new Date(date).toISOString().split('T')[0].split('-')
    return `${d}.${m}.${y.slice(-2)}`
}

export const time = (date) => new Date(date).toTimeString().slice(0, 5)

export function getWarningIcon (className) {
    const icon = warningIcon.cloneNode(true)
    icon.classList.add(className)
    return elementToHtml(icon)
}
