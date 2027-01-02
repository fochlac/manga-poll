import { useUpdates } from '../../hooks/use-updates'
import { useDispatch, useSelector } from '../../utils/atom'
import { ActionLink } from '../atoms/ActionLink'
import styled from 'styled-components'

const Timer = styled(ActionLink)`
    display: block;
    font-size: 14px;
    line-height: 14px;
    min-width: 110px;
    margin-right: 8px;
    text-align: left;
    position: relative;

    &:hover::before {
        content: attr(data-before);
        position: absolute;
        top: 0;
        left: 0;
        right: 0;
        bottom: 0;
        background: var(--background);
        white-space: nowrap;
    }
`

function getRefreshText ({ lastPing = 0, nextPing = 0 } = {}) {
    const now = Date.now()
    return now - lastPing <= 2500 ? 'Refreshed' : `Next refresh: ${Math.max(Math.ceil((nextPing - now) / 1000), 0)}s`
}

export function RefreshTimer () {
    const dispatch = useDispatch()
    const fetchTime = useSelector((store) => store.fetchTime)
    useUpdates(1000)

    return (
        <Timer data-before="Refresh now!" onClick={() => dispatch('triggerFetch')}>
            {getRefreshText(fetchTime)}
        </Timer>
    )
}
