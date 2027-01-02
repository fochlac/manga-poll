import { adminRequest } from './auth'
import { getHostStats } from './render-stats'
import { date, elementToHtml, html, time } from './utils'

const DAY = 24 * 60 * 60 * 1000
const FETCH_INTERVAL = 10 * 60 * 1000
const BLACKLIST = '/api/stats/warnings/blacklist'

const dialog = document.getElementById('warnings-dialog')
const warningList = document.getElementById('warnings')
const diagram = document.getElementById('warningsDiagramm')
const stopIcon = elementToHtml(document.querySelector('.stop'))

// the keys are hours or days in UTC
const parseTime = (key) => new Date(`${key}Z`).getTime()

let currentHost

warningList.addEventListener('click', async ({ target }) => {
    if (target.closest('.stop')) {
        const { message } = target.closest('.message').dataset
        renderDialog(await adminRequest(BLACKLIST, 'POST', { message }))
    }
})

function renderMessages (warnings, blacklist) {
    let lastDay
    return Object.keys(warnings)
        .flatMap((key) => warnings[key].warnings.map((message) => ({ date: parseTime(key), message })))
        .sort((a, b) => b.date - a.date)
        .map((warning) => {
            const day = date(warning.date)
            const isNewDay = lastDay !== day
            lastDay = day
            const canBeHidden = warning.message.includes('Invalid url found for') && !blacklist[warning.message]
            return html`
                ${isNewDay ? html`<h5 class="row date">${day}</h5>` : ''}
                <div class="row">
                    <div class="date">${day}, ${time(warning.date)}</div>
                    <div class="message" data-message="${warning.message}">
                        ${warning.message}
                        ${canBeHidden ? stopIcon : ''}
                    </div>
                </div>`
        })
}

function renderDays (warnings, sourceCount) {
    const now = Date.now()
    const counts = {}
    Object.keys(warnings).forEach((key) => {
        const day = date(parseTime(key))
        counts[day] = (counts[day] || 0) + warnings[key].count
    })

    return [6, 5, 4, 3, 2, 1, 0].map((age) => {
        const day = date(now - age * DAY)
        const fetches = Math.max(Math.floor((age ? DAY : now % DAY) / FETCH_INTERVAL), 1)
        const height = Math.round((counts[day] || 0) / sourceCount / fetches * 100)
        return html`
            <div class="bar" data-date="${day}" data-title="${height}% error rate (${counts[day] || 0})">
                <div class="percentage" style="height: ${Math.min(height, 100)}%"></div>
            </div>`
    })
}

function renderDialog ({ payload: blacklist }) {
    const { warnings, sources } = getHostStats(currentHost)
    diagram.innerHTML = html`${renderDays(warnings, Object.keys(sources).length)}`
    warningList.innerHTML = html`${renderMessages(warnings, blacklist)}`
}

export async function openWarnings (host) {
    currentHost = host
    renderDialog(await fetch(BLACKLIST).then((r) => r.json()))
    dialog.showModal()
}
