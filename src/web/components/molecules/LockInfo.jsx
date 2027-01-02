import { DollarSign, Lock } from 'preact-feather'
import styled from 'styled-components'
import { PAID } from '../../../common/utils'
import { useLock } from '../../hooks/use-lock'
import { formatDuration, formatTime } from '../../utils/time'

const Container = styled.small`
    display: inline-flex;
    align-items: center;
    flex-shrink: 0;
    white-space: nowrap;
    margin: 1px 6px 0;
    font-weight: 600;

    svg {
        margin-right: 3px;
    }
`

const Coin = styled(DollarSign)`
    padding: 1px;
    border-radius: 50%;
    background: #f5b800;
    color: #4a3500;
`

export function LockInfo ({ chapter }) {
    const locked = useLock(chapter)

    if (!locked) return null
    if (chapter.lockedUntil === PAID) return <Container title="Has to be bought until it becomes free"><Coin size={12} /></Container>

    return (
        <Container title={`Early access, free at ${formatTime(chapter.lockedUntil)}`}>
            <Lock size={11} />
            {formatDuration(chapter.lockedUntil - Date.now())}
        </Container>
    )
}
