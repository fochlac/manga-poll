import { adminRequest } from './auth'
import { renderStats } from './render-stats'

const deleteDialog = document.getElementById('delete-dialog')
const deleteTitle = document.getElementById('delete-title')
const deleteSource = document.getElementById('delete-source')
const editDialog = document.getElementById('edit-dialog')
const editMangaTitle = document.getElementById('edit-manga-title')
const editTitle = document.getElementById('edit-title')
const editUrl = document.getElementById('edit-url')

let sourceId

export function openDeleteDialog ({ source, title }) {
    sourceId = source
    deleteSource.value = source
    deleteTitle.innerText = title
    deleteDialog.showModal()
}

export function openEditDialog ({ source, title, url }) {
    sourceId = source
    editMangaTitle.innerText = title
    editTitle.value = title
    editUrl.innerText = url
    editDialog.showModal()
}

document.getElementById('delete-button').addEventListener('click', async () => {
    await adminRequest(`/api/sources/${sourceId}`, 'DELETE')
    renderStats()
})

document.getElementById('edit-button').addEventListener('click', async () => {
    await adminRequest(`/api/sources/${sourceId}`, 'PUT', { url: editUrl.innerText, title: editTitle.value })
    renderStats()
})
