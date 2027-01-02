/** @jest-environment node */
it('should slow clients down and only block real abuse', () => {
    jest.useFakeTimers()
    jest.spyOn(console, 'log').mockImplementation(() => null)
    const { rateLimiter } = require('../rate-limiter')
    const next = jest.fn()
    const json = jest.fn()
    const sendRequests = (count, ip) => {
        for (let i = 0; i < count; i++) rateLimiter({ headers: { proxy_ip: ip }, method: 'GET', originalUrl: '/' }, { status: () => ({ json }) }, next)
    }
    sendRequests(299, 'a')
    expect(next).toHaveBeenCalledTimes(49)
    jest.advanceTimersByTime(5000)
    expect(next).toHaveBeenCalledTimes(299)
    expect(json).not.toHaveBeenCalled()
    sendRequests(1, 'a')
    expect(json).toHaveBeenCalledWith({ valid: false, message: 'Too many requests.' })

    // others aren't affected, and it ends after 30 seconds
    sendRequests(1, 'b')
    jest.advanceTimersByTime(25000)
    sendRequests(1, 'a')
    expect(next).toHaveBeenCalledTimes(301)
})
