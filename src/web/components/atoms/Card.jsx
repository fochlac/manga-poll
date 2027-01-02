import styled from 'styled-components'

export const CardActionIcon = styled.div`
    margin-left: 4px;
    display: inline-flex;
    justify-content: center;
    flex-shrink: 0;
    align-items: center;
    position: relative;
    user-select: none;
    margin-bottom: -1px;
    margin-top: -1px;
    cursor: default;

    &[data-title]:hover:before {
        content: attr(data-title);
        font-size: 10px;
        overflow: hidden;
        font-weight: 700;
        position: absolute;
        z-index: 1000;
        right: 50%;
        transform: translateX(50%);
        top: calc(100% + 12px);
        background: var(--background);
        color: var(--font);
        border: var(--font) solid 1px;
        text-align: center;
        padding: 2px;
        min-width: 70px;
    }
    &[data-title]:hover:after {
        content: '';
        width: 0;
        height: 0;
        position: absolute;
        right: 50%;
        transform: translateX(50%);
        top: calc(100% + 8px);
        border-left: 5px solid transparent;
        border-right: 5px solid transparent;
        border-bottom: 6px solid var(--font);
    }
`
