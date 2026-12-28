# Manga Scout
An extension to check for new manga chapters across multiple webpages.
Manga-Scout will keep track of all your favorite Mangas across a multitude of Webpages and notify you, if a new chapter is available.

## How to build:

1) `npm i`
2) `npm run package`
## How to release:

`npm run patch`, `npm run minor` or `npm run major` bumps the version and pushes a `release/x.y.z` tag. CircleCI then builds the extension and publishes it to the Chrome Web Store.

The CircleCI project needs the environment variables `clientId`, `clientSecret` and `refreshToken`.
