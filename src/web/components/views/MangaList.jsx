import { useMemo, useState } from 'preact/hooks'
import { Fragment } from 'preact'
import styled from 'styled-components'
import { useSelector } from '../../utils/atom'
import { groupBySource } from '../../utils/chapters'
import { Rows } from '../atoms/Rows'
import { DetailView } from '../molecules/DetailView'
import { MangaCard } from '../molecules/MangaCard'
import { FieldGroup, InputField, SelectField } from '../molecules/InputField'
import { usePersistedState } from '../../hooks/use-persisted-state'
import { List as ListIcon, Grid } from 'preact-feather'
import { BaseButton } from '../atoms/Button'
import { MangaRow } from '../molecules/MangaRow'

const ToggleBar = styled.div`
    display: flex;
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
    padding: 0 0 64px;
    overflow: hidden auto;
    margin: 8px 0 0;
    width: 100%;
    box-sizing: border-box;
    display: ${({ type }) => type};
    grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
    flex-direction: column;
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
const NO_CHAPTERS = []
const getDate = (chapters) => chapters?.[0].created || 0

export function MangaList ({ isExtension }) {
    const { newUrls, oldUrls } = useSelector((store) => store.urls)
    const sources = useSelector((store) => store.sources)

    const [detail, showDetails] = useState('')
    const [search, setSearch] = useState('')
    const [order, setOrder] = usePersistedState('manga-list-filter', FILTERS.ALPHABET)
    const [listType, setListType] = usePersistedState('manga-list-type', TYPE.CARD)

    const isCard = listType === TYPE.CARD
    const ListComponent = isCard ? MangaCard : MangaRow

    const chapters = useMemo(
        () => groupBySource([...newUrls.map((url) => ({ ...url, isNew: true })), ...oldUrls]),
        [newUrls, oldUrls]
    )
    const query = search.trim().toLowerCase()
    const visibleSources = Object.values(sources)
        .filter(({ title }) => title.toLowerCase().includes(query))
        .sort(order === FILTERS.CHANGED
            ? (a, b) => getDate(chapters.get(b.id)) - getDate(chapters.get(a.id))
            : (a, b) => a.title.trim().localeCompare(b.title.trim()))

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
                        <BaseButton disabled={isCard} onClick={() => setListType(TYPE.CARD)}><Grid size={14} /></BaseButton>
                        <BaseButton disabled={!isCard} onClick={() => setListType(TYPE.LIST)}><ListIcon size={14} /></BaseButton>
                    </ToggleBar>
                </FieldGroup>
            </Bar>
            <List type={isCard ? 'grid' : 'flex'}>
                {/* the key starts a new list, which is faster than moving all rows */}
                <Rows key={`${listType} ${order} ${query}`}>
                    {visibleSources.map((source) => (
                        <ListComponent
                            source={source}
                            chapters={chapters.get(source.id) || NO_CHAPTERS}
                            key={source.id}
                            showDetails={showDetails}
                        />
                    ))}
                </Rows>
            </List>
            {sources[detail] && (
                <DetailView
                    isExtension={isExtension}
                    source={sources[detail]}
                    onClose={() => showDetails('')}
                    chapters={chapters.get(detail) || NO_CHAPTERS}
                />
            )}
        </Fragment>
    )
}
