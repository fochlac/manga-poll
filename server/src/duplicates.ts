import { markLinksWithSourceChanged } from './link-storage'
import { getSources, removeSource } from './source-storage'
import { deleteUrlBySource } from './url-storage'
import { openFile } from './utils/db'
import { getHost } from './utils/parse'

const [duplicates, save] = openFile<string>('duplicates.json')

// older versions stored the complete source instead of its id for some duplicates
Object.entries<any>(duplicates).forEach(([id, original]) => {
    duplicates[id] = original.id || original
})

export function findAndCleanDuplicates () {
    const originals = new Map<string, string>()

    Object.values(getSources()).forEach(({ id, type, title, url, mangaId }) => {
        const keys = [`${url} ${mangaId}`]
        if (type === 'mangastream') {
            keys.push(`${getHost(url)} ${title}`)
        }
        const originalId = keys.map((key) => originals.get(key)).find(Boolean) || id
        keys.forEach((key) => originals.set(key, originalId))

        if (originalId !== id) {
            // before the new id is known, otherwise accounts with an even older id of this series aren't found
            markLinksWithSourceChanged(id)
            duplicates[id] = originalId
            save()
            removeSource(id)
            deleteUrlBySource(id)
        }
    })
}

// the original might have been replaced later as well
export function checkForDuplicate (id: string): string {
    return duplicates[id] ? checkForDuplicate(duplicates[id]) : id
}
