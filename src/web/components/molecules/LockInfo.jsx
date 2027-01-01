import { Lock } from 'preact-feather'
import styled from 'styled-components'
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

export function LockInfo ({ chapter }) {
    const locked = useLock(chapter)

    if (!locked) return null

    return (
        <Container title={`Early access, free at ${formatTime(chapter.lockedUntil)}`}>
            <Lock size={11} />
            {formatDuration(chapter.lockedUntil - Date.now())}
        </Container>
    )
}
