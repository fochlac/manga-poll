/*
 * Takes the place of the rows that aren't rendered by useVirtualList. Always render it, also without height: if the first
 * element of a list disappears, Preact can leave the last one in front of all rows.
 */
export function ListSpacer ({ height }) {
    return (
        <li
            style={{ display: height > 0 ? 'block' : 'none', height, gridColumn: '1 / -1', listStyle: 'none', flexShrink: 0 }}
            aria-hidden="true"
            data-vspacer="1"
        />
    )
}
