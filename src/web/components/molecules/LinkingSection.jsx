import { Fragment } from 'preact'
import { useRef, useState } from 'preact/hooks'
import styled from 'styled-components'
import { useDispatch } from '../../utils/atom'
import { Alert } from '../atoms/Alert'
import { Button } from '../atoms/Button'
import { Input } from '../atoms/Input'
import { FlexColumn, FlexRow } from '../atoms/Layout'
import { ProgressIndeterminate } from '../atoms/Progress'
import { H6, SmallerText } from '../atoms/Typography'

const LinkInput = styled(Input)`
    width: 30%;
    text-align: center;
`
const LinkingColumn = styled(FlexColumn)`
    max-width: 47%;
    min-height: 100%;

    @media(max-width: 500px) {
        width: 100%;
        max-width: unset;
        margin-bottom: 16px;
        min-height: unset;
    }
`

const LINK_ERROR = 'Error while linking – please make sure you entered the correct number.'
const GENERATE_ERROR = 'Unable to generate a link-number, please try again later.'

export function LinkingSection () {
    const dispatch = useDispatch()
    const [parts, setParts] = useState(['', '', ''])
    const [error, setError] = useState('')
    const [linking, setLinking] = useState(false)
    const columnRef = useRef()

    // the numbers that don't fit into the input, e.g. of a pasted key, are part of the next ones
    const onInput = (index, value) => {
        const digits = value.replace(/\D+/g, '')
        setParts(parts.map((part, no) => no < index ? part : digits.slice((no - index) * 5, (no - index + 1) * 5) || (no === index ? '' : part)))
        const next = Math.min(index + Math.floor(digits.length / 5), 2)
        if (next !== index) {
            columnRef.current.querySelectorAll('input')[next].select()
        }
    }

    const run = (message, ...action) => {
        setError('')
        setLinking(true)
        dispatch(...action)
            .catch(() => setError(message))
            .finally(() => setLinking(false))
    }

    return (
        <div>
            <H6>Link to Account</H6>
            {error && (
                <Alert>
                    <span>{error}</span>
                </Alert>
            )}
            {linking && <ProgressIndeterminate />}
            <FlexRow align="space-around" flip={500}>
                <LinkingColumn ref={columnRef}>
                    <FlexRow>
                        <SmallerText>Enter an existing link-number</SmallerText>
                    </FlexRow>
                    <FlexRow>
                        {parts.map((part, index) => (
                            <Fragment key={index}>
                                {index > 0 && '-'}
                                <LinkInput value={part} onInput={(e) => onInput(index, e.target.value)} />
                            </Fragment>
                        ))}
                    </FlexRow>
                    <Button style={{ marginTop: 8, width: '100%' }} onClick={() => run(LINK_ERROR, 'connectToLink', parts.join(''))}>Submit</Button>
                </LinkingColumn>
                <LinkingColumn>
                    <FlexRow>
                        <SmallerText>or generate a new link-number.</SmallerText>
                    </FlexRow>
                    <Button style={{ marginTop: 'auto', width: '100%' }} onClick={() => run(GENERATE_ERROR, 'createNewLink')}>Generate</Button>
                </LinkingColumn>
            </FlexRow>
        </div>
    )
}
