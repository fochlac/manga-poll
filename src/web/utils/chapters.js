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
