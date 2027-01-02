// The computer might have been asleep, timers don't count this time everywhere.
const MAX_TIMEOUT = 15 * 1000

/*
 * Calls callback every `interval` ms. Nothing happens while the page is in the background, if it was due in the meantime it
 * is done as soon as the page is visible again. updater is called with the times of the last and the next run.
 */
export function createSchedule ({ interval, callback, updater }) {
    let nextPing = 0
    let timer = null

    // lastPing: time of the last run, it might have been done by another page
    function start (lastPing) {
        nextPing = lastPing + interval
        updater(lastPing, nextPing)
        check()
    }

    function trigger () {
        start(Date.now())
        callback()
    }

    function check () {
        clearTimeout(timer)
        if (!nextPing || document.hidden) return

        const remaining = nextPing - Date.now()
        if (remaining <= 0) {
            trigger()
        }
        else {
            timer = setTimeout(check, Math.min(remaining, MAX_TIMEOUT))
        }
    }
    document.addEventListener('visibilitychange', check)

    return { start, trigger }
}
