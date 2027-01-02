import { memo } from 'preact/compat'
import styled from 'styled-components'
import { formatTime } from '../../utils/time'
import { FlexRow } from '../atoms/Layout'
import { Link } from '../atoms/Link'
import { LockInfo } from './LockInfo'

const Time = styled.small`
    margin-left: 4px;
    margin-top: 1px;
    font-style: italic;
`

export const ChapterRowSimple = memo(({ chapter }) => {
    return (
        <FlexRow as="li" style={{ width: '100%', marginBottom: 2 }}>
            <Link newTab href={chapter.url}>
                <b>{`Chapter ${chapter.chapter}`}</b>
            </Link>
            {chapter.lockedUntil > 0 && <LockInfo chapter={chapter} />}
            <Time>{formatTime(chapter.created)}</Time>
        </FlexRow>
    )
})
