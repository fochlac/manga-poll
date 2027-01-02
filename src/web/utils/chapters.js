import { isLocked } from '../../common/utils'

// Map of the source ids to their chapters
export function groupBySource (chapters) {
    const groups = new Map()
    for (const chapter of chapters) {
        const group = groups.get(chapter.sourceId)
        if (group) group.push(chapter)
        else groups.set(chapter.sourceId, [chapter])
    }
    return groups
}

// The oldest chapter that can be read. Chapters that became free are newer than the ones that still have to be bought.
export const getNextChapter = (chapters) => chapters.filter((chapter) => !isLocked(chapter)).pop() || chapters[chapters.length - 1]
