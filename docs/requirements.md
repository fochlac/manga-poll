# Technical requirements

Extracted from the extension, the web app and the server. The sections "Following", "Chapters" and "Accounts and sync" describe the behaviour of the sync, most of it is covered by `server/src/__tests__/sync.test.js`.

## Parts

| Part | Task |
| --- | --- |
| Extension popup / web app | Same UI (`src/web/components`) and store (`src/web/store/atom.js`), different storage adapter |
| Extension service worker | Fetches chapters every 5 minutes, updates the badge, answers content scripts, sends changes if the popup was closed too early |
| Content script | Detects series and chapter pages, shows the "Track Updates" banner, marks chapters as read while reading |
| Server | Scrapes the chapters of all followed series, stores accounts, serves the web app |

## Following

- A series is identified by its host and `mangaId`. Asura hosts and URLs are normalized (see `AGENT.md`).
- Following creates the source on the server if it doesn't exist yet. If this fails, the series must not be added and the user has to see an error.
- Unfollowing removes the series and its chapters immediately and permanently, also if other clients have outdated data, a sync is running or the client is offline.
- Sources which are duplicates of each other are merged on the server. Clients might still know the old id.

## Chapters

- A chapter is read if it is older than the `hide` timestamp or if its id is part of `hiddenChapters`.
- "Hide all" and reading the last unread chapter move `hide` to the latest known chapter and clear `hiddenChapters`.
- Asura releases chapters for subscribers first, they are free after 6 hours. The server reads the end of the lock from the front page and stores it as `lockedUntil` (timestamp). Locked chapters are listed with the remaining time, but they aren't part of the badges, opening them doesn't mark them as read and their page isn't tracked. Nothing has to be fetched to unlock a chapter, clients compare `lockedUntil` with the current time.
- Clients load all chapters since `hide`, `maxOld` (150) older ones and at least 2 per series. Scrolling loads 100 more, the details load all chapters of a series.
- A chapter counts as read by scrolling through half of a long page, after 10 scroll or click events or by reopening it 10 times.

## Accounts and sync

- An account ("link") has a 15 digit key made of a 10 digit id and a 5 digit password. There is no other login. Wrong keys are answered slowly, 3 failures lock the id for 10 seconds.
- The server is the source of truth. Without an account everything is stored locally only.
- Connecting to an account replaces the local data with the data of the account. Creating an account uploads the local data.
- The key is stored in the synced storage of the browser, so new browsers connect automatically. **The series are stored locally, so nothing that describes their state may be stored in the synced storage.**
- Clients send operations (`follow`, `unfollow`, `read`, `readAll`), never complete lists. They are stored together with the local change and removed after the server confirmed them. All operations can be repeated safely.
- Popup, service worker and tabs share the storage, so every read-modify-write needs the `db` lock and every sync the `sync` lock (`src/common/lock.js`).
- If the account was deleted, clients keep their series and disconnect. If the server doesn't know the account anymore, clients restore it.
- Sources are only scraped if a client of an account following them was active during the last 7 days.

### `POST /api/links/:key/sync`

```
-> { lastModified: 1798414596994, operations: [{ type: 'unfollow', id: 'a' }, { type: 'readAll', until: 1798414596994 }] }
<- { valid: true, lastModified: 1798414600000, payload: null | { key, sources, hiddenChapters, hide, lastModified } }
```

`payload` is `null` if nothing but the sent operations has changed since `lastModified`. Errors have a `reason`: `unknown`, `deleted` or `invalid`.

`GET`, `PUT` and `DELETE /api/links/:key` still exist for released extension versions. `PUT` replaces complete lists, but ignores an empty list of series if the account has some. New clients use `GET` and `PUT` if the server doesn't have the sync endpoint yet.

## Known issues, not changed

- Push notifications are disabled on the server (`sendTopicMessage`), the toggle in the web app has no effect.
- The rate limiter only slows clients down, its 429 response can't be reached.
- The admin password and the browserless token are part of the source code.
