import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'

/*
 * Lightweight measured-height virtual windowing hook for single-column lists and
 * fixed-min-width CSS grids (Stories cards). Keeps scroll position anchored when
 * off-screen rows above the viewport resolve their real height.
 */
export function useVirtualList ({
    count,
    getKey,
    estimatedRowHeight,
    overscan = 8,
    minColumnWidth = 0,
    disabled = false,
    containerRef,
    offsetRef,
    anchorRef,
    onScrollUpdate,
    onNearEnd,
    nearEndMargin = 80
}) {
    const heightsRef = useRef(new Map())
    const rafRef = useRef(null)
    const dirtyRef = useRef(false)
    const lastLayoutKeyRef = useRef('')
    const prevStartRowRef = useRef(0)
    const prevTotalRowsRef = useRef(0)
    const lastScrollTopRef = useRef(0)

    // Preact moves rows if other rows in front of them are removed, which takes the focus away
    const focused = containerRef.current?.contains(document.activeElement) ? document.activeElement : null
    useLayoutEffect(() => {
        if (focused?.isConnected && document.activeElement !== focused) {
            focused.focus({ preventScroll: true })
        }
    })

    const getCols = useCallback((el) => {
        if (!minColumnWidth) return 1
        if (el) {
            const gtc = getComputedStyle(el).gridTemplateColumns
            if (gtc && gtc !== 'none') {
                const tracks = gtc.trim().split(/\s+/).filter(Boolean).length
                if (tracks >= 1) return tracks
            }
        }
        const width = el?.clientWidth || 500
        return Math.max(1, Math.floor(width / minColumnWidth))
    }, [minColumnWidth])

    const [range, setRange] = useState(() => ({
        startRow: 0,
        endRow: Math.min(count, Math.ceil(600 / estimatedRowHeight) + overscan * 2),
        cols: 1
    }))

    const cols = disabled ? 1 : range.cols
    const layoutKey = `${minColumnWidth}:${estimatedRowHeight}:${cols}:${disabled}`
    if (lastLayoutKeyRef.current !== layoutKey) {
        heightsRef.current.clear()
        lastLayoutKeyRef.current = layoutKey
        prevStartRowRef.current = 0
        prevTotalRowsRef.current = 0
    }

    const totalRows = Math.ceil(count / cols)

    const getRowKey = (rowIndex) => {
        if (cols === 1) return getKey(rowIndex)
        let key = ''
        const base = rowIndex * cols
        for (let c = 0; c < cols && base + c < count; c++) {
            key += (c ? '|' : '') + getKey(base + c)
        }
        return key
    }

    const offsets = new Array(totalRows + 1)
    offsets[0] = 0
    for (let r = 0; r < totalRows; r++) {
        offsets[r + 1] = offsets[r] + (heightsRef.current.get(getRowKey(r)) || estimatedRowHeight)
    }

    // Always expose current render's offsets/cols/totalRows to callbacks without stale closures
    const layoutRef = useRef({ offsets, totalRows, cols })
    layoutRef.current = { offsets, totalRows, cols }

    const startRow = disabled ? 0 : Math.min(range.startRow, totalRows)
    const endRow = disabled ? totalRows : Math.min(range.endRow, totalRows)

    const updateWindow = useCallback((fromScroll = false) => {
        const el = containerRef.current
        if (!el) return
        const scrollTop = el.scrollTop
        const prevScrollTop = lastScrollTopRef.current
        lastScrollTopRef.current = scrollTop
        const viewH = el.clientHeight || 500
        const anchorOffset = anchorRef?.current
            ? Math.max(0, anchorRef.current.offsetTop - el.offsetTop)
            : 0
        let headerOffset = 0
        if (anchorRef?.current) {
            headerOffset = anchorOffset + (offsetRef?.current ? offsetRef.current.offsetHeight : 0)
        }
        else if (offsetRef?.current) {
            headerOffset = Math.max(0, offsetRef.current.offsetTop - el.offsetTop)
        }

        if (onScrollUpdate) {
            onScrollUpdate(el, scrollTop, viewH, anchorOffset)
        }
        const scrolledDown = scrollTop >= prevScrollTop
        if (fromScroll && scrolledDown && onNearEnd && el.scrollHeight > viewH && el.scrollHeight - (viewH + scrollTop) <= nearEndMargin) {
            onNearEnd()
        }
        if (disabled) return

        const { offsets: curOffsets, totalRows: curTotalRows, cols: curCols } = layoutRef.current
        const nextCols = getCols(el)
        const nextTotalRows = Math.ceil(count / nextCols)
        const relTop = Math.max(0, scrollTop - headerOffset)
        const relBottom = Math.max(0, scrollTop + viewH - headerOffset)

        const findRow = (y) => {
            let lo = 0
            let hi = curTotalRows
            while (lo < hi) {
                const mid = (lo + hi) >>> 1
                if (curOffsets[mid + 1] <= y) lo = mid + 1
                else hi = mid
            }
            return lo
        }

        let firstVisible
        let lastVisible
        if (nextCols === curCols && nextTotalRows === curTotalRows) {
            firstVisible = findRow(relTop)
            lastVisible = findRow(relBottom)
        }
        else {
            firstVisible = Math.floor(relTop / estimatedRowHeight)
            lastVisible = Math.ceil(relBottom / estimatedRowHeight)
        }

        const nextStart = Math.max(0, firstVisible - overscan)
        const nextEnd = Math.min(nextTotalRows, lastVisible + overscan + 1)
        setRange((prev) =>
            prev.startRow === nextStart && prev.endRow === nextEnd && prev.cols === nextCols
                ? prev
                : { startRow: nextStart, endRow: nextEnd, cols: nextCols }
        )
    }, [
        containerRef, offsetRef, anchorRef, onScrollUpdate, onNearEnd,
        nearEndMargin, disabled, getCols, count, estimatedRowHeight, overscan
    ])

    const updateRef = useRef(updateWindow)
    updateRef.current = updateWindow

    useEffect(() => {
        updateRef.current(false)
    }, [count, cols, disabled, minColumnWidth, estimatedRowHeight])

    useEffect(() => {
        const el = containerRef.current
        if (!el || typeof ResizeObserver === 'undefined') return
        const ro = new ResizeObserver(() => updateRef.current(false))
        ro.observe(el)
        return () => ro.disconnect()
    }, [containerRef])

    useEffect(() => () => {
        if (rafRef.current) cancelAnimationFrame(rafRef.current)
    }, [])

    // Measure actual rendered row heights & anchor scrollTop if newly mounted rows above viewport differ from estimate
    useLayoutEffect(() => {
        const el = containerRef.current
        if (disabled || !el || endRow <= startRow) {
            prevStartRowRef.current = startRow
            prevTotalRowsRef.current = totalRows
            return
        }
        if (getCols(el) !== cols) {
            return
        }

        const items = []
        let node = offsetRef?.current ? offsetRef.current.nextElementSibling : el.firstElementChild
        while (node) {
            if (!node.hasAttribute('data-vspacer')) {
                items.push(node)
            }
            node = node.nextElementSibling
        }

        const containerTop = el.getBoundingClientRect().top
        const prevStart = prevStartRowRef.current
        const sameListSize = prevTotalRowsRef.current === totalRows
        prevStartRowRef.current = startRow
        prevTotalRowsRef.current = totalRows

        let scrollCorrection = 0
        const renderedRows = endRow - startRow
        for (let i = 0; i < renderedRows; i++) {
            const firstEl = items[i * cols]
            if (!firstEl) break
            const rowIndex = startRow + i
            const rowKey = getRowKey(rowIndex)
            const nextRowFirstEl = items[(i + 1) * cols]
            let measured
            if (nextRowFirstEl) {
                measured = Math.round(nextRowFirstEl.getBoundingClientRect().top - firstEl.getBoundingClientRect().top)
            }
            else {
                let maxH = 0
                for (let c = 0; c < cols; c++) {
                    const cell = items[i * cols + c]
                    if (!cell) break
                    const cs = getComputedStyle(cell)
                    const h = Math.round(cell.getBoundingClientRect().height + parseFloat(cs.marginTop) + parseFloat(cs.marginBottom))
                    if (h > maxH) maxH = h
                }
                measured = maxH
            }
            if (measured > 0) {
                const prev = heightsRef.current.get(rowKey)
                const oldHeight = prev || estimatedRowHeight
                if (!prev || Math.abs(measured - prev) >= 1) {
                    heightsRef.current.set(rowKey, measured)
                    if (sameListSize && rowIndex < prevStart && firstEl.getBoundingClientRect().bottom <= containerTop + 1) {
                        scrollCorrection += measured - oldHeight
                    }
                }
            }
        }
        if (scrollCorrection !== 0 && el.scrollTop > 0) {
            el.scrollTop += scrollCorrection
            lastScrollTopRef.current = el.scrollTop
        }
    })

    // Leading + trailing rAF-throttled scroll handler: instant response with at most 1 layout read per frame
    const onScroll = useCallback(() => {
        if (rafRef.current) {
            dirtyRef.current = true
            return
        }
        updateRef.current(true)
        rafRef.current = requestAnimationFrame(() => {
            rafRef.current = null
            if (dirtyRef.current) {
                dirtyRef.current = false
                updateRef.current(true)
            }
        })
    }, [])

    const startIndex = startRow * cols
    const endIndex = Math.min(count, endRow * cols)
    const topPad = disabled ? 0 : offsets[startRow]
    const bottomPad = disabled ? 0 : Math.max(0, offsets[totalRows] - offsets[endRow])

    return { startIndex, endIndex, topPad, bottomPad, cols, onScroll }
}
