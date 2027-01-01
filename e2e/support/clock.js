/*
 * Virtual clock for the processes of the server, installed by server-hook.js.
 *
 * - Date returns the real time plus the time that was skipped with advance().
 * - Long timers (>= 20s, e.g. the 10 minute scrape) run at the real time, or as soon as advance() skips enough time.
 *   setTimeout and setInterval behave the same, so a test doesn't depend on which one is used.
 * - Pauses (1s to 10s, e.g. the 5s between two requests to the same page) are shortened by the given factor.
 * - Everything else isn't touched.
 */
const LONG = 20 * 1000
const PAUSE_MIN = 1000
const PAUSE_MAX = 10 * 1000
const MAX_DELAY = 2 ** 31 - 1

function installClock ({ offset = 0, pauseFactor = 1 }) {
    const RealDate = Date
    const real = {
        now: Date.now.bind(Date),
        setTimeout: global.setTimeout,
        setInterval: global.setInterval,
        clearTimeout: global.clearTimeout
    }
    const now = () => real.now() + offset
    const timers = new Set()

    class VirtualDate extends RealDate {
        constructor (...args) {
            args.length ? super(...args) : super(now())
        }
        static now () {
            return now()
        }
    }
    global.Date = new Proxy(VirtualDate, { apply: () => new VirtualDate().toString() })

    class LongTimer {
        constructor (fn, delay, args, repeat) {
            Object.assign(this, { fn, delay, args, repeat, due: now() + delay, hasRef: true })
            timers.add(this)
            this.schedule()
        }
        schedule () {
            real.clearTimeout(this.timeout)
            this.timeout = real.setTimeout(() => this.run(), Math.min(MAX_DELAY, Math.max(0, this.due - now())))
            if (!this.hasRef) this.timeout.unref()
        }
        run () {
            if (!timers.has(this)) return
            if (this.repeat) {
                this.due = now() + this.delay
                this.schedule()
            }
            else {
                this.clear()
            }
            this.fn(...this.args)
        }
        clear () {
            timers.delete(this)
            real.clearTimeout(this.timeout)
        }
        ref () {
            this.hasRef = true
            this.timeout.ref()
            return this
        }
        unref () {
            this.hasRef = false
            this.timeout.unref()
            return this
        }
        refresh () {
            this.due = now() + this.delay
            this.schedule()
            return this
        }
        close () {
            this.clear()
        }
        [Symbol.toPrimitive] () {
            return this.timeout[Symbol.toPrimitive]()
        }
    }

    const shorten = (delay) => (delay >= PAUSE_MIN && delay <= PAUSE_MAX ? delay * pauseFactor : delay)
    const override = (name, repeat) => {
        const original = global[name]
        global[name] = Object.assign((fn, delay, ...args) =>
            (delay >= LONG ? new LongTimer(fn, delay, args, repeat) : original(fn, shorten(delay), ...args)), original)
    }
    override('setTimeout', false)
    override('setInterval', true)
    ;['clearTimeout', 'clearInterval'].forEach((name) => {
        const original = global[name]
        global[name] = (timer) => (timer instanceof LongTimer ? timer.clear() : original(timer))
    })

    return {
        get offset () {
            return offset
        },
        // Like waking up a computer: each timer that is due runs once, even if an interval was missed several times.
        advance (ms) {
            offset += ms
            Array.from(timers)
                .filter((timer) => timer.due <= now())
                .sort((a, b) => a.due - b.due)
                .forEach((timer) => timer.run())
            timers.forEach((timer) => timer.schedule())
        }
    }
}

module.exports = { installClock }
