export function getUrlKey (url: Partial<Url>, sourceId) {
    const { chapter, host } = url

    return `${host}--${sourceId}--${String(chapter ?? '').replace(/[\s()]*/g, '')}`
}

// The key of an account contains its 10 digit id and its 5 digit password.
export function toAccountKey ({ id, pw }: Pick<Link, 'id' | 'pw'>) {
    return `${pw.slice(0, 2)}${id.slice(0, 5)}${pw[2]}${id.slice(5)}${pw.slice(3)}`
}

export const isAccountKey = (key: string) => /^\d{15}$/.test(key)

export function fromAccountKey (key: string): Pick<Link, 'id' | 'pw'> {
    if (!isAccountKey(key)) {
        throw new Error('Invalid key.')
    }
    return {
        id: `${key.slice(2, 7)}${key.slice(8, 13)}`,
        pw: `${key.slice(0, 2)}${key[7]}${key.slice(13)}`
    }
}

// Replaces the keys in an address for the log. Only the id remains, which isn't enough to open the account.
export const maskKeys = (url: string) => url.replace(/(\/links\/|[?&]link=)([^/?&]+)/gi, (_match, prefix, key) =>
    `${prefix}${isAccountKey(key) ? `<account ${fromAccountKey(key).id}>` : '<invalid key>'}`)
