import { renderStats } from './render-stats'
import { openDeleteDialog, openEditDialog } from './source-dialogs'
import { openWarnings } from './warning-dialog'

document.addEventListener('click', ({ target }) => {
    const host = target.closest('.host')

    if (target.closest('.closebutton')) {
        target.closest('dialog').close()
    }
    else if (target.closest('.delete')) {
        openDeleteDialog(target.closest('td').dataset)
    }
    else if (target.closest('.edit')) {
        openEditDialog(target.closest('td').dataset)
    }
    else if (target.closest('.title .warning')) {
        openWarnings(host.dataset.id)
    }
    else if (target.closest('.title') && !target.closest('.link')) {
        host.classList.toggle('expanded')
    }
})

renderStats()

setInterval(renderStats, 120000)
window.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
        renderStats()
    }
})
