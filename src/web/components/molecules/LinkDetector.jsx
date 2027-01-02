import { X } from 'preact-feather'
import { useEffect, useState } from 'preact/hooks'
import styled from 'styled-components'
import { useDispatch, useSelector } from '../../utils/atom'
import { ActionLink } from '../atoms/ActionLink'
import { FlexRow } from '../atoms/Layout'

const Bar = styled(FlexRow)`
    height: 32px;
    background: var(--brand-light);
    color: var(--brand-contrast);
    padding: 0 16px 0 max(16px, calc((100vw - 800px) / 3 + 16px));
    border-bottom: solid 1px var(--brand-contrast);
`

const SESSION_KEY = 'MangaScoutLinkKey'
const POLL_INTERVAL = 100
const POLL_MAX_ATTEMPTS = 30

export function LinkDetector () {
    const dispatch = useDispatch()
    const link = useSelector((store) => store.link)
    const isLoading = useSelector((store) => store.isLoading)
    const externalKey = useSelector((store) => store.externalKey)
    const [hidden, setHidden] = useState(false)
    const [error, setError] = useState(false)
    const [extensionKey, setExtensionKey] = useState(() => sessionStorage.getItem(SESSION_KEY))

    const shouldPoll = !isLoading && !link?.key && !externalKey && !hidden && !error &&
        extensionKey === null && location.protocol.startsWith('http')

    useEffect(() => {
        if (!shouldPoll) return
        let attempts = 0
        const check = () => {
            const val = sessionStorage.getItem(SESSION_KEY)
            if (val !== null) {
                setExtensionKey(val)
                return true
            }
            return false
        }
        if (check()) return
        const timer = setInterval(() => {
            attempts++
            if (check() || attempts >= POLL_MAX_ATTEMPTS) {
                clearInterval(timer)
            }
        }, POLL_INTERVAL)
        return () => clearInterval(timer)
    }, [shouldPoll])

    const key = externalKey || extensionKey

    // the extension reports "unlinked", if it isn't connected to an account
    if (isLoading || link?.key || !/^\d{15}$/.test(key) || hidden || error) return null

    return (
        <Bar>
            <FlexRow>
                {externalKey ? 'Link-Number detected.' : 'Manga-Scout extension detected.'}
                <ActionLink
                    style={{ textDecoration: 'underline' }}
                    light
                    onMouseDown={() => dispatch('connectToLink', key).catch(() => setError(true))}
                >
                    Click to connect
                </ActionLink>
                .
            </FlexRow>
            <FlexRow>
                <ActionLink light onMouseDown={() => setHidden(true)}>
                    <X size={20} />
                </ActionLink>
            </FlexRow>
        </Bar>
    )
}
