import { createWrite, getDbPath, readFile } from './utils/db'
import { fromAccountKey, isAccountKey } from './utils/keys'

const HOUR = 60 * 60 * 1000
const MAX_ID_LENGTH = 64

type Users = Record<string, boolean>
type History = {
    // one entry per hour
    daily: Users[]
    allTime: Users
}

// Connected clients send the key of the account as id. It contains the password, so only the id of the account is stored.
const toUser = (uid: string) => isAccountKey(uid) ? `link_${fromAccountKey(uid).id}` : uid

function hideAccountKeys (users: Users) {
    const keys = Object.keys(users).filter(isAccountKey)
    keys.forEach((key) => {
        delete users[key]
        users[toUser(key)] = true
    })
    return keys.length > 0
}

function countUsers (users: Users) {
    const anon = Object.keys(users).filter((uid) => uid.startsWith('anon')).length
    return { anon, linked: Object.keys(users).length - anon }
}

export function createUserHistory () {
    const path = getDbPath('ip-history.json')
    const write = createWrite(path, 20 * 1000)
    const history = readFile<any>(
        path,
        (history) => {
            const isNew = !history.daily?.length || !history.allTime
            history.daily = history.daily?.length ? history.daily : [{}]
            history.allTime = history.allTime || {}
            return [...history.daily, history.allTime].filter(hideAccountKeys).length > 0 || isNew
        },
        write
    ) as unknown as History

    setInterval(() => {
        const isUnchanged = history.daily.length >= 24 && history.daily.every((users) => !Object.keys(users).length)
        history.daily = [...history.daily, {}].slice(-24)
        if (!isUnchanged) {
            write(history)
        }
    }, HOUR)

    return {
        add (uid: unknown) {
            if (typeof uid !== 'string' || !uid || uid.length > MAX_ID_LENGTH) return

            const user = toUser(uid)
            const current = history.daily[history.daily.length - 1]
            if (!current[user]) {
                current[user] = true
                history.allTime[user] = true
                write(history)
            }
        },
        count: () => ({
            daily: countUsers(Object.assign({}, ...history.daily)),
            allTime: countUsers(history.allTime)
        })
    }
}
