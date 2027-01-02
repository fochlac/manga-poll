import * as admin from 'firebase-admin'
import { join, resolve } from 'path'
import fetch from 'node-fetch'

admin.initializeApp({
    credential: admin.credential.cert(resolve(join(__dirname, '../firebase-credentials.json')))
})

console.log(process.env.MANGA_GAPI_SERVER_KEY?.length ? 'GAPI Server key is set.' : 'No GAPI Server key.')

async function getTopicSubscriptions (token: string): Promise<string[]> {
    if (!process.env.MANGA_GAPI_SERVER_KEY?.length) {
        return []
    }
    const headers = { authorization: `key=${process.env.MANGA_GAPI_SERVER_KEY}`, accept: 'application/json' }
    const response = await fetch(`https://iid.googleapis.com/iid/info/${encodeURIComponent(token)}?details=true`, {
        headers,
        timeout: 10 * 1000
    })
    const body = await response.json()
    if (response.status !== 200) {
        console.log('Error fetching token list: ' + JSON.stringify(body))
        return []
    }
    return Object.keys(body?.rel?.topics || {})
}

const timeouts = {}
export function sendTopicMessage (topic) {
    clearTimeout(timeouts[topic])

    // timeouts[topic] = setTimeout(() => {
    //     console.log('sendTopicMessage', topic)
    //     const payload = {
    //         data: {
    //             type: 'UPDATE_CHAPTER',
    //             sourceId: topic
    //         }
    //     }
    //     admin.messaging().sendToTopic(topic, payload, { priority: 'high' })
    // }, 100)
}

const isValid = ({ topics, key }) => typeof key === 'string' &&
    (typeof topics === 'string' || Array.isArray(topics) && topics.every((topic) => typeof topic === 'string'))

// Google might not be available, without this the rejected promise would stop the server
const handleSubscriptions = (handler: (topics: string[], key: string) => Promise<void>) => async (req, res) => {
    const { topics, key } = req.body
    if (!isValid(req.body)) {
        return res.status(400).json({ valid: false })
    }
    try {
        await handler([].concat(topics), key)
        res.status(200).json({ valid: true })
    }
    catch (err) {
        console.log(`Error changing the topics of a subscription (${req.method}).`, err)
        res.status(400).json({ valid: false })
    }
}

const subscribe = (topics: string[], key: string) =>
    Promise.all(topics.map((topic) => admin.messaging().subscribeToTopic([key], topic)))
const unsubscribe = (topics: string[], key: string) =>
    Promise.all(topics.map((topic) => admin.messaging().unsubscribeFromTopic([key], topic)))

export function subscriptionsController (app) {
    app.post('/api/subscriptions', handleSubscriptions(async (topics, key) => {
        const oldTopics = await getTopicSubscriptions(key)
        const added = topics.filter((topic) => !oldTopics.includes(topic))
        const removed = oldTopics.filter((topic) => !topics.includes(topic))
        await subscribe(added, key)
        await unsubscribe(removed, key)
        console.log(`Subscribed ${added.length} topics, unsubscribed ${removed.length} topics.`)
    }))

    app.delete('/api/subscriptions', handleSubscriptions(async (topics, key) => {
        const oldTopics = await getTopicSubscriptions(key)
        const removed = oldTopics.length ? oldTopics : topics
        await unsubscribe(removed, key)
        console.log(`Unsubscribed from ${removed.length} topics.`)
    }))
}
