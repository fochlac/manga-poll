# Technical requirements

What the product must do. How it works is described in [clients.md](clients.md) and [server.md](server.md).

## Following

- A series is identified by its host and `mangaId`. Old hosts and addresses of Asura belong to the same series as the current ones.
- Following creates the source on the server if it doesn't exist yet. If this fails, the series must not be added and the user has to see an error.
- Unfollowing removes the series and its chapters immediately and permanently, also if other clients have outdated data, a sync is running or the client is offline.
- Sources which are duplicates of each other are merged on the server. Clients might still know the old id.

## Chapters

- A chapter is read if it is older than the `hide` timestamp or if its id is part of `hiddenChapters`.
- "Hide all" and reading the last unread chapter move `hide` to the latest known chapter and clear `hiddenChapters`.
- Asura releases chapters for subscribers first, they are free after 6 hours. Locked chapters are listed with the remaining time, but they aren't part of the badges, opening them doesn't mark them as read and their page isn't tracked. They unlock without a request.
- Chapters of Asura novels have to be bought first and become free after weeks. They are shown with a coin and treated like other locked chapters. On the day they become free they are new, even if "Hide all" was used in the meantime.
- Clients load all chapters since `hide`, 150 older ones and at least 2 per series. Scrolling loads 100 more, the details load all chapters of a series.
- A chapter counts as read by scrolling through half of a long page, after more than 10 scroll events or clicks, or by reopening it 10 times.

## Accounts and sync

- An account ("link") has a 15 digit key made of a 10 digit id and a 5 digit password. There is no other login. Wrong keys are answered slowly, 3 failures lock the id for 10 seconds.
- The server is the source of truth. Without an account everything is stored locally only.
- Connecting to an account replaces the local data with the data of the account. Creating an account uploads the local data.
- The key is stored in the synced storage of the browser, so new browsers connect automatically. **The series are stored locally, so nothing that describes their state may be stored in the synced storage.**
- Clients send operations (`follow`, `unfollow`, `read`, `readAll`), never complete lists. They are stored together with the local change and removed after the server confirmed them. All operations can be repeated safely.
- Popup, service worker and tabs change the same storage at the same time, no change may get lost.
- If the account was deleted, clients keep their series and disconnect. If the server doesn't know the account anymore, clients restore it.
- Sources are only scraped if a client of an account following them was active during the last 7 days.

### `POST /api/links/:key/sync`

```
-> { lastModified: 1798414596994, operations: [{ type: 'unfollow', id: 'a' }, { type: 'readAll', until: 1798414596994 }] }
<- { valid: true, lastModified: 1798414600000, payload: null | { key, sources, hiddenChapters, hide, lastModified } }
```

`payload` is `null` if nothing but the sent operations has changed since `lastModified`. Errors have a `reason`: `unknown`, `deleted` or `invalid`.

`GET`, `PUT` and `DELETE /api/links/:key` still exist for released extension versions. `PUT` replaces complete lists, but ignores an empty list of series if the account has some. New clients use `GET` to connect, and `PUT` only to restore an account.

## Known issues, not changed

- The admin password is part of the source code.
