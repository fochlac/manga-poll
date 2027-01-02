import { markLinksWithSourceChanged } from './link-storage'
import { getSources, removeSource, updateSource } from './source-storage'
import { deleteUrlBySource } from './url-storage'
import { createWrite, getDbPath, readFile } from './utils/db'
import { getHost } from './utils/parse'

const duplicatesPath = getDbPath('duplicates.json')

const writeDuplicates = createWrite(duplicatesPath)
const duplicates = readFile<string>(
    duplicatesPath,
    (duplicates) => {
        // older versions stored the complete source instead of its id for some duplicates
        const outdated = Object.entries<any>(duplicates).filter(([, original]) => original?.id)
        outdated.forEach(([id, original]) => {
            duplicates[id] = original.id
        })
        return outdated.length > 0
    },
    writeDuplicates
)

export function findAndCleanDuplicates () {
    const sourceList = Object.values(getSources())
    const defaultList: {ids: Record<string, string>; duplicates: {originalId: string;duplicate: Source; }[]} = { ids: {}, duplicates: [] }
    const asuraOldSources = {}
    const nameDuplicates = {}
    const result = sourceList.reduce((result, source) => {
        if (source.type === 'mangastream' && source.mangaId !== source.url.split('/').filter((str) => str.trim().length).slice(-1)[0]) {
            const key = source.url + '_-_' + source.url.split('/').filter((str) => str.trim().length).slice(-1)[0]
            if (result.ids[key]) {
                result.duplicates.push({
                    originalId: result.ids[key],
                    duplicate: source
                })
            }
            else {
                asuraOldSources[source.url] = asuraOldSources[source.url] || []
                asuraOldSources[source.url].push(source)
            }
            return result
        }
        if (source.type === 'mangastream') {
            const key2 = getHost(source.url) + '_-_' + source.title
            if (!nameDuplicates[key2]) {
                nameDuplicates[key2] = source
            }
            else {
                result.duplicates.push({
                    originalId: nameDuplicates[key2].id,
                    duplicate: source
                })
                return result
            }
        }

        const key = source.url + '_-_' + source.mangaId
        if (asuraOldSources[source.url]) {
            asuraOldSources[source.url].forEach((oldSource) => {
                result.duplicates.push({
                    originalId: source.id,
                    duplicate: oldSource
                })
            })
            delete asuraOldSources[source.url]
        }
        if (!result.ids[key]) {
            result.ids[key] = source.id
        }
        else {
            result.duplicates.push({
                originalId: result.ids[key],
                duplicate: source
            })
        }

        return result
    }, defaultList)

    Object.values(asuraOldSources).forEach((sources: Source[]) => {
        const firstSource = sources.pop()
        const newSource = {
            ...firstSource,
            mangaId: firstSource.url.split('/').filter((str) => str.trim().length).slice(-1)[0]
        }
        updateSource(firstSource.id, newSource)
        result.duplicates.push(...sources.map((duplicate) => ({
            duplicate,
            originalId: firstSource.id
        })))
    })

    result.duplicates.forEach(({duplicate, originalId}) => {
        // before the new id is known, otherwise accounts with an even older id of this series aren't found
        markLinksWithSourceChanged(duplicate.id)
        duplicates[duplicate.id] = originalId
        removeSource(duplicate.id)
        deleteUrlBySource(duplicate.id)
    })

    if (result.duplicates.length) {
        writeDuplicates(duplicates)
    }
}

export function checkForDuplicate (id: string): string {
    // ids are sent by clients, so they might be the name of a method
    if (typeof duplicates[id] !== 'string') {
        return id
    }
    // the original might have been replaced later as well
    const visited = new Set<string>()
    while (duplicates[id] && !visited.has(id)) {
        visited.add(id)
        id = duplicates[id]
    }
    return id
}
