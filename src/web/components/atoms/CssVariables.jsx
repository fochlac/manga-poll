import { createGlobalStyle, css } from 'styled-components'
import { useSelector } from '../../utils/atom'

const light = css`
    --background: #f7f8fb;
    --background-off: #eff1f7;
    --background-off-strong: #d5daea;
    --color-scheme: light;
    --brand-lightest: #daf3fb;
    --font: #000c21;
    --font-disabled: #313b4c;
    --link: #062832;
    --link-hover: #083340;
    --link-active: #010404;
    --link-visited: #5e28cc;
    --link-visited-hover: #652dd6;
    --link-visited-active: #4a20a1;
    --contrast: #7b828e;
    --contrast-dark: #636973;
    --default-button-background: #dee0e5;
    --default-button-active: #d7d9df;
    --default-button-hover: #e5e7eb;
`
const dark = css`
    --background: #222;
    --background-off: #282828;
    --background-off-strong: #3c3c3c;
    --color-scheme: dark;
    --brand-lightest: #093a49;
    --font: #f4f7ff;
    --font-disabled: #caccd2;
    --link: #6590ff;
    --link-hover: #749bff;
    --link-active: #326bff;
    --link-visited: #a97eff;
    --link-visited-hover: #b38dff;
    --link-visited-active: #874bff;
    --contrast: #8b8c90;
    --contrast-dark: #717277;
    --default-button-background: #373738;
    --default-button-active: #313132;
    --default-button-hover: #3d3d3e;
`

const CssVariables = createGlobalStyle`
    :root {
        --brand: #062832;
        --brand-contrast: #fff;
        --brand-light: #093a49;
        --link-destructive: #f50016;
        --link-destructive-hover: #ff051c;
        --link-destructive-active: #c20011;
        --destructive: #f50016;
        --destructive-lightest: #ffdcdf;
        --destructive-button-active: #e80015;
        --destructive-button-hover: #ff0319;
        --destructive-dark: #8f000d;
        --destructive-darker: #5c0008;
        ${({ isDark }) => isDark ? dark : light}
    }

    html, body {
        background-color: var(--background);
        color: var(--font);
    }

    input, select {
        color-scheme: var(--color-scheme);
        background-color: var(--background)
    }
`

export const Theme = () => <CssVariables isDark={useSelector(({ settings }) => settings?.dark)} />
