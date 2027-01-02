import styled from 'styled-components'
import { FlexRow } from './Layout'
import { SmallerText } from './Typography'

const Slider = styled.span`
    cursor: pointer;
    display: block;
    width: 28px;
    height: 16px;
    background-color: ${({ checked }) => (checked ? '#6495ed' : '#c3cbd2')};
    transition: 0.2s;
    position: relative;
    border-radius: 17px;
    flex-shrink: 0;

    &:before {
        border-radius: 50%;
        position: absolute;
        content: '';
        height: 12px;
        width: 12px;
        left: 2px;
        bottom: 2px;
        background-color: white;
        transition: 0.2s;
        transform: ${({ checked }) => checked && 'translateX(12px)'};
    }
`

export const ToggleSwitch = ({ label, onChange, checked }) => (
    <FlexRow onClick={() => onChange(!checked)}>
        <SmallerText>{label}</SmallerText>
        <Slider checked={checked} />
    </FlexRow>
)
