import { date, elementToHtml, getWarningIcon, html, safeUrl, time } from './utils'

const deleteIcon = elementToHtml(document.querySelector('svg.delete'))
const editIcon = elementToHtml(document.querySelector('svg.edit'))
const linkIcon = elementToHtml(document.querySelector('svg.link'))
const activeUsers = document.querySelector('#active-users')
const statsContainer = document.querySelector('#stats')

let stats = {}

export const getHostStats = (host) => stats[host]

export async function renderStats () {
    renderUserCount()

    const { payload } = await fetch('/api/stats/sources').then((r) => r.json())
    stats = payload
    renderHostList()
}

const renderSource = ({ title, latest, count, warnings, id, url }) => html`
    <tr>
        <td title="${title}" class="chtitle">
            <a href="${safeUrl(url)}" target="_blank" rel="noopener">
                ${title}${Object.keys(warnings).length ? getWarningIcon('severe') : ''}
                ${linkIcon}
            </a>
        </td>
        <td>${count}</td>
        <td>${date(latest)}</td>
        <td data-source="${id}" data-title="${title}" data-url="${url}">
            <div class="row">
                ${editIcon}
                ${deleteIcon}
            </div>
        </td>
    </tr>`

function getSeverity ({ day }) {
    if (day > 0.1) return 'severe'
    return day > 0.02 ? 'medium' : 'light'
}

const getShortType = (type) => type.replace(/[aeiou]/g, '').toUpperCase().replace(/^MNG/, 'M').slice(0, 3)

function renderHost (host, isExpanded) {
    const { sources, warnings, failureRate, type, latest } = stats[host]
    const title = `${host}\u00a0(${Object.keys(sources).length})`

    return html`
        <div class="host${isExpanded ? ' expanded' : ''}" data-id="${host}">
            <table class="title">
                <tbody>
                    <tr>
                        <td>
                            <h5>
                                <span class="titletext" title="${title}">${title}</span>
                                ${Object.keys(warnings).length ? getWarningIcon(getSeverity(failureRate)) : ''}
                                <a href="http://${host}/" target="_blank" rel="noopener">${linkIcon}</a>
                            </h5>
                        </td>
                        <td><b>${getShortType(type)}</b></td>
                        <td><b>${date(latest)}</b></td>
                    </tr>
                </tbody>
            </table>
            <div class="details">
                <div>
                    <table>
                        <thead>
                            <tr>
                                <th>Title</th>
                                <th>Chs.</th>
                                <th>Updated</th>
                                <th></th>
                            </tr>
                        </thead>
                        <tbody>
                            ${Object.values(sources).sort((a, b) => String(a.title).localeCompare(b.title)).map(renderSource)}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>`
}

function renderHostList () {
    const expanded = Array.from(document.querySelectorAll('.host.expanded'), ({ dataset }) => dataset.id)
    const hosts = Object.keys(stats).sort((a, b) => a.localeCompare(b))

    statsContainer.innerHTML = html`
        ${hosts.map((host) => renderHost(host, expanded.includes(host)))}
        <div class="updated">Updated: ${time(Date.now())}</div>`
}

async function renderUserCount () {
    const { payload: { daily, allTime } } = await fetch('/api/stats/users').then((r) => r.json())
    activeUsers.innerText = `${daily.linked} User${daily.linked === 1 ? '' : 's'} (${daily.anon} anon)`
    activeUsers.dataset.title = `All-Time: ${allTime.linked} (${allTime.anon} anon)`
}
