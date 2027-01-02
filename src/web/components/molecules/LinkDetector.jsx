import { X } from 'preact-feather'
import { useState } from 'preact/hooks'
import styled from 'styled-components'
import { useUpdates } from '../../hooks/use-updates'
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

export function LinkDetector () {
    const dispatch = useDispatch()
    const link = useSelector((store) => store.link)
    const externalKey = useSelector((store) => store.externalKey)
    const [hidden, setHidden] = useState(false)
    const isSearching = !link?.key && !hidden
    // the content script of the extension can write its key at any time
    useUpdates(isSearching && 1000)

    const key = externalKey || sessionStorage.getItem('MangaScoutLinkKey')

    // the extension reports "unlinked", if it isn't connected to an account
    if (!isSearching || !/^\d{15}$/.test(key)) return null

    return (
        <Bar>
            <FlexRow>
                {externalKey ? 'Link-Number detected.' : 'Manga-Scout extension detected.'}
                <ActionLink
                    style={{ textDecoration: 'underline' }}
                    light
                    onMouseDown={() => dispatch('connectToLink', key).catch(() => setHidden(true))}
                >
                    Click to connect
                </ActionLink>
                .
            </FlexRow>
            <ActionLink light onMouseDown={() => setHidden(true)}>
                <X size={20} />
            </ActionLink>
        </Bar>
    )
}
