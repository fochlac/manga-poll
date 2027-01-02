import { css, keyframes } from 'styled-components'

const fadeIn = keyframes`
  from {
    background-color: #00000010;
  }

  to {
    background-color: #00000060;
  }
`
const fadeOut = keyframes`
  from {
    background-color: #00000060;
  }

  to {
    background-color: #00000000;
  }
`
const fadeShrinkToBackground = keyframes`
  from {
    opacity: 1;
    max-height: 100vh;
    padding-top: 4px;
    padding-bottom: 4px;
  }

  to {
    opacity: 0;
    max-height: 0;
    padding-top: 0;
    padding-bottom: 0;
  }
`

const rotate = keyframes`
  from {
    transform: rotateZ(0deg);
  }

  to {
    transform: rotateZ(360deg);
  }
`
export const showAnimation = css`animation: ${fadeIn} 0.2s linear forwards;`
export const hideAnimation = css`animation: ${fadeOut} 0.2s linear forwards;`
export const fadeShrinkAnimation = css`animation: ${fadeShrinkToBackground} 1s linear forwards;`
export const rotation = css`animation: ${rotate} 2.5s linear forwards infinite;`
