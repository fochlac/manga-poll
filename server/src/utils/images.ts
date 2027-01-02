import { mkdirSync } from 'fs'
import { writeFile } from 'fs/promises'
import { join, resolve } from 'path'
import express from 'express'
import fetch from 'node-fetch'
import { publicAgent } from './network'

const folder = resolve(__dirname, '../../images/')
const TIMEOUT = 15 * 1000
const MAX_SIZE = 10 * 1024 * 1024
const MAX_AGE = 30 * 24 * 60 * 60
const headers = {
    accept: 'image/avif,image/webp,image/apng,image/*;q=0.8',
    'accept-language': 'en-US,en;q=0.9',
    'user-agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/92.0.4515.159 Safari/537.36'
}

mkdirSync(folder, { recursive: true })

// The type is read from the content, the server of the image could claim anything. SVG is missing, it can contain scripts.
function getImageType (content: Buffer): string | undefined {
    const text = content.toString('latin1', 0, 12)
    if (text.startsWith('\xff\xd8\xff')) return 'jpeg'
    if (text.startsWith('\x89PNG')) return 'png'
    if (text.startsWith('GIF8')) return 'gif'
    if (text.startsWith('RIFF') && text.endsWith('WEBP')) return 'webp'
    if (/^ftypavi[fs]$/.test(text.slice(4))) return 'avif'
}

const blacklist = new Set<string>()

export const storeImage = async (source: Source, url: string): Promise<string> => {
    if (blacklist.has(source.id)) {
        throw new Error(`Image fetching for ${source.title} is blacklisted.`)
    }
    const response = await fetch(url, { headers, agent: publicAgent, timeout: TIMEOUT, size: MAX_SIZE, follow: 5 })
    const content = response.status === 200 ? await response.buffer() : null
    const type = content && getImageType(content)
    if (!type) {
        blacklist.add(source.id)
        throw new Error(`Cannot fetch image for source ${source.title} with url "${url}".`)
    }
    const name = `img_${source.id}.${type}`
    await writeFile(join(folder, name), content)
    return `/images/${name}`
}

export function initImages (app) {
    app.use('/images', express.static(folder, {
        setHeaders: (res) => {
            // older versions stored any content, its scripts must not be executed
            res.set({
                'Cache-Control': `public, max-age=${MAX_AGE}`,
                'X-Content-Type-Options': 'nosniff',
                'Content-Security-Policy': 'default-src \'none\'; sandbox'
            })
        }
    }))
}
