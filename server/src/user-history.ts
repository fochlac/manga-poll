import { openFile } from './utils/db'

const HOUR = 60 * 60 * 1000
const MAX_ID_LENGTH = 64

type Users = Record<string, boolean>

const [history, save] = openFile<any>('ip-history.json')
// one entry per hour
history.daily = history.daily || [{}]
history.allTime = history.allTime || {}

setInterval(() => {
    history.daily = [...history.daily, {}].slice(-24)
    save()
}, HOUR)

export function countUser (uid?: string) {
    const current: Users = history.daily[history.daily.length - 1]
    if (uid && uid.length <= MAX_ID_LENGTH && !current[uid]) {
        current[uid] = true
        history.allTime[uid] = true
        save()
    }
}

function count (users: Users) {
    const anon = Object.keys(users).filter((uid) => uid.startsWith('anon')).length
    return { anon, linked: Object.keys(users).length - anon }
}

export const getUserCounts = () => ({
    daily: count(Object.assign({}, ...history.daily)),
    allTime: count(history.allTime)
})
