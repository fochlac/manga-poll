import { Eye, Loader } from 'preact-feather'
import { memo } from 'preact/compat'
import styled from 'styled-components'
import { useDispatch } from '../../utils/atom'
import { formatTime } from '../../utils/time'
import { ActionLink } from '../atoms/ActionLink'
import { CardActionIcon } from '../atoms/Card'
import { FlexRow } from '../atoms/Layout'
import { Link } from '../atoms/Link'
import { RowAction } from '../atoms/RowAction'
import { useState } from 'preact/hooks'
import { fadeShrinkAnimation, rotation } from '../atoms/animations'
import { isLocked } from '../../../common/utils'
import { LockInfo } from './LockInfo'

const StyledRow = styled(FlexRow)`
    padding: 2px 4px;
    border-bottom: solid 1px var(--background-off-strong);
    box-sizing: content-box;
    margin: 0 8px 2px;
    width: calc(100% - 24px);
    user-select: none;
    ${({ hide }) => hide && fadeShrinkAnimation}
`
const ActionBadge = styled(ActionLink)`
    background: var(--brand);
    color: var(--brand-contrast) !important;
    border-radius: 10px;
    height: 14px;
    line-height: 12px;
    font-size: 12px;
    padding: 1px 6px 1px 4px;
    font-weight: 700;
    margin: 0 4px;
    display: flex;
    align-items: center;
    justify-content: center;
`
const LoaderAnimated = styled(Loader)`
    ${rotation};
`
const Spacer = styled.span`
    flex-shrink: 0;
    flex-grow: 999999;
    flex-basis: 0;
`
const Time = styled.small`
    margin-top: 1px;
    font-style: italic;
`

export const ChapterRow = memo(({ chapter, isNew, showTitle, count = 1, onExpand, keepVisible }) => {
    const dispatch = useDispatch()
    const [isMarked, setMarked] = useState(false)
    const isHiding = isNew && isMarked

    const markRead = () => {
        setMarked(true)
        dispatch('hideChapter', chapter.id)
    }

    return (
        <StyledRow as="li" hide={isHiding && !keepVisible && count === 1}>
            <FlexRow style={{ width: '100%', marginRight: 4 }}>
                <Link onClick={() => isNew && !isLocked(chapter) && markRead()} newTab href={chapter.url}>
                    {showTitle ? `${chapter.title} - ` : ''}
                    <wbr />
                    {`Ch. ${chapter.chapter}`}
                </Link>
                <Spacer />
                <wbr />
                {count > 1 && <ActionBadge onClick={onExpand}>+{count}</ActionBadge>}
                <wbr />
                <LockInfo chapter={chapter} />
                <Time>{formatTime(chapter.created)}</Time>
            </FlexRow>
            {isNew && !isMarked && (
                <RowAction title="Mark as seen" onClick={markRead}>
                    <Eye size={14} />
                </RowAction>
            )}
            {isHiding && (
                <CardActionIcon style={{ width: 18, height: 18, margin: '-1px -2px -1px 2px' }}>
                    <LoaderAnimated size={14} />
                </CardActionIcon>
            )}
        </StyledRow>
    )
})
