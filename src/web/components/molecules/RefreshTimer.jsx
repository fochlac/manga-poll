import { useCallback, useEffect, useState } from 'preact/hooks'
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

function getRefreshText (fetchTime) {
    const now = Date.now()
    const diffToLast = now - (fetchTime?.lastPing ?? 0)
    if (diffToLast <= 2500) {
        return 'Refreshed'
    }
    const diffToNext = (fetchTime?.nextPing ?? now) - now
    return `Next refresh: ${Math.max(Math.ceil(diffToNext / 1000), 0)}s`
}

export function RefreshTimer () {
    const dispatch = useDispatch()
    const fetchTime = useSelector((store) => store.fetchTime)
    const [progress, setProgress] = useState(() => getRefreshText(fetchTime))

    useEffect(() => {
        const update = () => {
            const text = getRefreshText(fetchTime)
            setProgress((prev) => (prev === text ? prev : text))
        }
        update()
        const timer = setInterval(update, 1000)
        return () => clearInterval(timer)
    }, [fetchTime])

    const onRefresh = useCallback(() => dispatch('triggerFetch'), [dispatch])

    return (
        <Timer data-before="Refresh now!" onClick={onRefresh}>
            {progress}
        </Timer>
    )
}
