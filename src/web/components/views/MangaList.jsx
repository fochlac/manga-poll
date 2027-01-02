import { useCallback, useMemo, useRef, useState } from 'preact/hooks'
import { Fragment } from 'preact'
import styled from 'styled-components'
import { useSelector } from '../../utils/atom'
import { useVirtualList } from '../../hooks/use-virtual-list'
import { DetailView } from '../molecules/DetailView'
import { MangaCard } from '../molecules/MangaCard'
import { FieldGroup, InputField, SelectField } from '../molecules/InputField'
import { usePersistedState } from '../../hooks/use-persisted-state'
import { List as ListIcon, Grid } from 'preact-feather'
import { BaseButton } from '../atoms/Button'
import { MangaRow } from '../molecules/MangaRow'

const ToggleBar = styled.div`
    display: flex;
    flex-direction: row;
    margin-top: 5px;

    & > * {
        border-radius: 0;
        padding: 2px 4px;
        display: flex;
        align-items: center;
        justify-content: center;
    }
    & > [disabled] {
        background-color: var(--brand-light) !important;
        color: var(--brand-contrast) !important;
        opacity: 1;
    }

    & > *:first-child {
        border-top-left-radius: 3px;
        border-bottom-left-radius: 3px;
    }

    & > *:last-child {
        border-top-right-radius: 3px;
        border-bottom-right-radius: 3px;
    }
`

const List = styled.ul`
    list-style: none;
    padding: 0;
    overflow: auto;
    overflow-x: hidden;
    overflow-anchor: none;
    margin: 0;
    width: 100%;
    box-sizing: border-box;
    padding-top: 0;
    display: ${({ type }) => type};
    grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
    grid-auto-flow: row;
    grid-template-rows: auto;
    flex-direction: column;
    padding-bottom: 64px;
    margin-top: 8px;
`
const Bar = styled.div`
    display: flex;
    flex-direction: row;
    align-items: center;
    justify-content: center;
    margin-bottom: 8px;
    padding: 0 8px;
`

const FILTERS = {
    CHANGED: 'CHANGED',
    ALPHABET: 'ALPHABET'
}
const TYPE = {
    CARD: 'CARD',
    LIST: 'LIST'
}
const EMPTY = []

const sortFunctions = {
    [FILTERS.CHANGED]: (urlMap) => (a, b) => (urlMap.get(b?.id)?.[0]?.created || 0) - (urlMap.get(a?.id)?.[0]?.created || 0),
    [FILTERS.ALPHABET]: () => (a, b) => String(a?.title?.trim()).localeCompare(b?.title?.trim())
}

function sameChapterList (prev, next) {
    if (!prev || prev.length !== next.length) return false
    for (let i = 0; i < prev.length; i++) {
        const a = prev[i]
        const b = next[i]
        if (a.id !== b.id || a.isNew !== b.isNew || a.created !== b.created || a.lockedUntil !== b.lockedUntil || a.chapter !== b.chapter || a.url !== b.url) {
            return false
        }
    }
    return true
}

export function MangaList ({ small, isExtension }) {
    const urls = useSelector((store) => store.urls)
    const sources = useSelector((store) => store.sources)

    const [detail, showDetails] = useState('')
    const [search, setSearch] = useState('')
    const [order, setOrder] = usePersistedState('manga-list-filter', FILTERS.ALPHABET)
    const [listType, setListType] = usePersistedState('manga-list-type', TYPE.CARD)
    const listRef = useRef()
    const prevUrlMapRef = useRef(new Map())

    const isCard = listType === TYPE.CARD
    const ListComponent = isCard ? MangaCard : MangaRow
    const detailSource = detail && sources?.[detail]

    const urlMap = useMemo(() => {
        if (!Array.isArray(urls?.newUrls) || !Array.isArray(urls?.oldUrls)) {
            prevUrlMapRef.current = new Map()
            return prevUrlMapRef.current
        }
        const map = new Map()
        for (const url of urls.newUrls) {
            let arr = map.get(url.sourceId)
            if (!arr) {
                arr = []
                map.set(url.sourceId, arr)
            }
            arr.push({ ...url, isNew: true })
        }
        for (const url of urls.oldUrls) {
            let arr = map.get(url.sourceId)
            if (!arr) {
                arr = []
                map.set(url.sourceId, arr)
            }
            arr.push({ ...url, isNew: false })
        }
        const prev = prevUrlMapRef.current
        for (const [sourceId, arr] of map.entries()) {
            const prevArr = prev.get(sourceId)
            if (sameChapterList(prevArr, arr)) {
                map.set(sourceId, prevArr)
            }
        }
        prevUrlMapRef.current = map
        return map
    }, [urls])

    const sortUrlMap = order === FILTERS.CHANGED ? urlMap : null
    const sortedSources = useMemo(
        () => Object.values(sources || {}).sort(sortFunctions[order](sortUrlMap)),
        [order, sources, sortUrlMap]
    )

    const filteredSources = useMemo(() => {
        const query = search.trim().toLowerCase()
        if (!query) return sortedSources
        return sortedSources.filter((source) => source?.title?.toLowerCase().includes(query))
    }, [sortedSources, search])

    const getSourceKey = useCallback((index) => filteredSources[index]?.id || index, [filteredSources])

    const { startIndex, endIndex, topPad, bottomPad, onScroll } = useVirtualList({
        count: filteredSources.length,
        getKey: getSourceKey,
        estimatedRowHeight: isCard ? 152 : 28,
        overscan: isCard ? 3 : 10,
        minColumnWidth: isCard ? 250 : 0,
        containerRef: listRef
    })

    const handleShowDetails = useCallback((id) => showDetails(id), [])
    const handleCloseDetails = useCallback(() => showDetails(null), [])
    const handleCardType = useCallback(() => setListType(TYPE.CARD), [setListType])
    const handleListType = useCallback(() => setListType(TYPE.LIST), [setListType])

    const visibleSources = filteredSources.slice(startIndex, endIndex)
    const spacerStyle = isCard
        ? { gridColumn: '1 / -1', listStyle: 'none' }
        : { listStyle: 'none', flexShrink: 0 }

    return (
        <Fragment>
            <Bar>
                <InputField label="Filter" value={search} onChange={setSearch} placeholder="Search" />
                <SelectField
                    onChange={setOrder}
                    value={order}
                    label="Sort By"
                    options={[
                        { label: 'Title', value: FILTERS.ALPHABET },
                        { label: 'Last Update', value: FILTERS.CHANGED }
                    ]}
                />
                <FieldGroup label="Display" style={{ width: 50 }}>
                    <ToggleBar>
                        <BaseButton disabled={isCard} onClick={handleCardType}><Grid size={14} /></BaseButton>
                        <BaseButton disabled={!isCard} onClick={handleListType}><ListIcon size={14} /></BaseButton>
                    </ToggleBar>
                </FieldGroup>
            </Bar>
            <List ref={listRef} onScroll={onScroll} type={isCard ? 'grid' : 'flex'}>
                {topPad > 0 && <li style={{ ...spacerStyle, height: topPad }} aria-hidden="true" data-vspacer="1" />}
                {visibleSources.map((source) => (
                    <ListComponent
                        source={source}
                        chapters={urlMap.get(source.id) ?? EMPTY}
                        key={source.id}
                        sourceId={source.id}
                        showDetails={handleShowDetails}
                    />
                ))}
                {bottomPad > 0 && <li style={{ ...spacerStyle, height: bottomPad }} aria-hidden="true" data-vspacer="1" />}
            </List>
            {detailSource && (
                <DetailView
                    small={small}
                    isExtension={isExtension}
                    source={detailSource}
                    onClose={handleCloseDetails}
                    urls={urlMap.get(detail) ?? EMPTY}
                />
            )}
        </Fragment>
    )
}
