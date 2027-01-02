import { Fragment } from 'preact'
import { memo } from 'preact/compat'
import { useMemo, useRef, useState } from 'preact/hooks'
import styled from 'styled-components'
import { useDispatch, useSelector } from '../../utils/atom'
import { getNextChapter, groupBySource } from '../../utils/chapters'
import { ActionLink } from '../atoms/ActionLink'
import { CenteredDiv } from '../atoms/CenteredDiv'
import { ListHeader } from '../atoms/ListHeader'
import { Rows } from '../atoms/Rows'
import { ChapterRow } from '../molecules/ChapterRow'
import { RefreshTimer } from '../molecules/RefreshTimer'
import { FlexRow } from '../atoms/Layout'

const List = styled.ul`
    list-style: none;
    overflow: hidden auto;
    margin: 0;
    width: 100%;
    padding: 0 max(calc((100vw - 800px) / 3), 4px) 0 max(8px, calc((100vw - 800px) / 3));
    box-sizing: border-box;
`
const HeaderRowText = styled.span`
    font-weight: 600;
    font-size: 15px;
`

// Only the next chapter of a series, until the others are expanded
const ChapterGroup = memo(({ chapters }) => {
    const [isExpanded, setExpanded] = useState(false)

    return (isExpanded ? chapters : [getNextChapter(chapters)]).map((chapter) => (
        <ChapterRow
            key={chapter.id}
            chapter={chapter}
            count={isExpanded ? 1 : chapters.length}
            onExpand={() => setExpanded(true)}
            isNew
            showTitle
        />
    ))
})

export function MangaFeed () {
    const { newUrls, oldUrls } = useSelector((store) => store.urls)
    const dispatch = useDispatch()
    const listRef = useRef()
    const oldHeaderRef = useRef()
    const [topButtonVisible, setTopButtonVisible] = useState(false)
    const groups = useMemo(() => [...groupBySource(newUrls)], [newUrls])

    const onScroll = () => {
        const list = listRef.current
        const getTop = (element) => element.getBoundingClientRect().top
        setTopButtonVisible(list.scrollTop > 0 && Boolean(oldHeaderRef.current) && getTop(oldHeaderRef.current) - getTop(list) < 10)
        if (list.scrollHeight - list.clientHeight - list.scrollTop < 80) {
            dispatch('incrementMaxOld')
        }
    }

    return (
        <List onScroll={onScroll} ref={listRef}>
            {groups.length > 0 && (
                <Fragment>
                    <ListHeader>
                        <FlexRow>
                            <HeaderRowText>New Chapters</HeaderRowText>
                            <RefreshTimer />
                        </FlexRow>
                        <CenteredDiv>
                            <ActionLink onClick={() => dispatch('hideAll')}>Hide all</ActionLink>
                        </CenteredDiv>
                    </ListHeader>
                    <Rows>
                        {groups.map(([sourceId, chapters]) => <ChapterGroup key={sourceId} chapters={chapters} />)}
                    </Rows>
                </Fragment>
            )}
            {oldUrls.length > 0 && (
                <Fragment>
                    <ListHeader ref={oldHeaderRef}>
                        <HeaderRowText>Old Chapters</HeaderRowText>
                        {topButtonVisible && (
                            <ActionLink onClick={() => listRef.current.scrollTo(0, 0)}>
                                Top &#8593;
                            </ActionLink>
                        )}
                    </ListHeader>
                    <Rows>
                        {oldUrls.map((chapter) => <ChapterRow key={chapter.id} chapter={chapter} showTitle />)}
                    </Rows>
                </Fragment>
            )}
        </List>
    )
}
