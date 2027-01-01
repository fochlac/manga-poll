// Changes to a linked account are sent to the server as operations instead of complete lists. That way a client with
// outdated data can never overwrite the changes of another client.
export const follow = (id) => ({ type: 'follow', id })
export const unfollow = (id) => ({ type: 'unfollow', id })
export const markRead = (id) => ({ type: 'read', id })
export const markAllRead = (until) => ({ type: 'readAll', until })

export function applyOperations ({ sources, hiddenChapters, hide }, operations) {
    const state = { sources: new Set(sources), hiddenChapters: { ...hiddenChapters }, hide: Number(hide) || 0 }

    operations.forEach(({ type, id, until }) => {
        if (type === 'follow') {
            state.sources.add(id)
        }
        else if (type === 'unfollow') {
            state.sources.delete(id)
        }
        else if (type === 'read') {
            state.hiddenChapters[id] = true
        }
        else if (type === 'readAll' && until > state.hide) {
            state.hide = until
            state.hiddenChapters = {}
        }
    })

    return { ...state, sources: Array.from(state.sources) }
}
