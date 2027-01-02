import { Fragment } from 'preact'
import { useCallback, useMemo, useRef, useState } from 'preact/hooks'
import styled from 'styled-components'
import { useDispatch, useSelector } from '../../utils/atom'
import { useVirtualList } from '../../hooks/use-virtual-list'
import { ActionLink } from '../atoms/ActionLink'
import { CenteredDiv } from '../atoms/CenteredDiv'
import { ListHeader } from '../atoms/ListHeader'
import { ChapterRow } from '../molecules/ChapterRow'
import { RefreshTimer } from '../molecules/RefreshTimer'
import { FlexRow } from '../atoms/Layout'

const List = styled.ul`
    list-style: none;
    padding: 0;
    overflow: auto;
    overflow-x: hidden;
    overflow-anchor: none;
    margin: 0;
    width: 100%;
    padding: 0 max(calc((100vw - 800px) / 3), 4px) 0 max(8px, calc((100vw - 800px) / 3));
    box-sizing: border-box;
`
const HeaderRowText = styled.span`
    font-weight: 600;
    font-size: 15px;
`

const OLD_ROW_HEIGHT = 25

export function MangaFeed () {
    const urls = useSelector((store) => store.urls)
    const dispatch = useDispatch()
    const listRef = useRef()
    const oldChapterRef = useRef()
    const oldAnchorRef = useRef()
    const [topButtonVisible, setTopButtonVisible] = useState(false)
    const [expandedGroups, setExpandedGroups] = useState(() => new Set())

    const { newEntries, oldUnique } = useMemo(() => {
        const seen = new Set()
        const groups = {}
        for (const ch of urls?.newUrls || []) {
            if (!ch?.sourceId || !ch?.url) continue
            if (!groups[ch.sourceId]) groups[ch.sourceId] = []
            groups[ch.sourceId].push(ch)
        }
        const entries = []
        for (const [sourceId, grp] of Object.entries(groups)) {
            const dedup = []
            for (const ch of grp) {
                if (!seen.has(ch.url)) {
                    seen.add(ch.url)
                    dedup.push(ch)
                }
            }
            if (dedup.length > 0) entries.push([sourceId, dedup])
        }
        const old = []
        for (const ch of urls?.oldUrls || []) {
            if (ch?.url && !seen.has(ch.url)) {
                seen.add(ch.url)
                old.push(ch)
            }
        }
        return { newEntries: entries, oldUnique: old }
    }, [urls])

    const handleScrollUpdate = useCallback((_el, scrollTop, _viewH, anchorOffset) => {
        const showTop = scrollTop > 0 && Boolean(oldChapterRef.current) && scrollTop >= anchorOffset - 10
        setTopButtonVisible((prev) => (prev === showTop ? prev : showTop))
    }, [])

    const handleNearEnd = useCallback(() => {
        dispatch('incrementMaxOld')
    }, [dispatch])

    const getOldKey = useCallback((index) => oldUnique[index]?.url || index, [oldUnique])

    const { startIndex, endIndex, topPad, bottomPad, onScroll } = useVirtualList({
        count: oldUnique.length,
        getKey: getOldKey,
        estimatedRowHeight: OLD_ROW_HEIGHT,
        overscan: 10,
        containerRef: listRef,
        offsetRef: oldChapterRef,
        anchorRef: oldAnchorRef,
        onScrollUpdate: handleScrollUpdate,
        onNearEnd: handleNearEnd,
        nearEndMargin: 80
    })

    const handleExpand = useCallback((sourceId) => {
        setExpandedGroups((prev) => {
            const next = new Set(prev)
            next.add(sourceId)
            return next
        })
    }, [])

    const handleHideAll = useCallback(() => dispatch('hideAll'), [dispatch])
    const handleScrollTop = useCallback(() => {
        if (listRef.current) listRef.current.scrollTop = 0
    }, [])

    const visibleOld = oldUnique.slice(startIndex, endIndex)

    return (
        <List onScroll={onScroll} ref={listRef}>
            {Boolean(newEntries.length) && (
                <Fragment>
                    <ListHeader>
                        <FlexRow>
                            <HeaderRowText>New Chapters</HeaderRowText>
                            <RefreshTimer />
                        </FlexRow>
                        <CenteredDiv>
                            <ActionLink onClick={handleHideAll}>Hide all</ActionLink>
                        </CenteredDiv>
                    </ListHeader>
                    {newEntries.map(([sourceId, group]) => (
                        <Fragment key={sourceId}>
                            {expandedGroups.has(sourceId) &&
                                group.slice(0, -1).map((chapter) => (
                                    <ChapterRow key={chapter.url} chapter={chapter} showTitle isNew />
                                ))}
                            <ChapterRow
                                key={group[group.length - 1].url}
                                sourceId={sourceId}
                                onExpand={handleExpand}
                                chapters={!expandedGroups.has(sourceId) ? group.length : 0}
                                chapter={group[group.length - 1]}
                                isNew
                                showTitle
                            />
                        </Fragment>
                    ))}
                </Fragment>
            )}
            {Boolean(oldUnique.length) && (
                <Fragment>
                    <li ref={oldAnchorRef} style={{ height: 0, listStyle: 'none' }} aria-hidden="true" data-vspacer="1" />
                    <ListHeader ref={oldChapterRef}>
                        <HeaderRowText>Old Chapters</HeaderRowText>
                        {topButtonVisible && (
                            <ActionLink onClick={handleScrollTop}>
                                Top &#8593;
                            </ActionLink>
                        )}
                    </ListHeader>
                    {topPad > 0 && <li style={{ height: topPad, listStyle: 'none' }} aria-hidden="true" data-vspacer="1" />}
                    {visibleOld.map((chapter) => (
                        <ChapterRow key={chapter.url} chapter={chapter} showTitle />
                    ))}
                    {bottomPad > 0 && <li style={{ height: bottomPad, listStyle: 'none' }} aria-hidden="true" data-vspacer="1" />}
                </Fragment>
            )}
        </List>
    )
}
