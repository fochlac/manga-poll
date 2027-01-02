// Types with a parser. Without other imports, so the HTTP server doesn't have to load the parsers.
const TYPES = ['asura', 'fanfox', 'flame', 'genkan', 'madara', 'mangadex', 'mangagalaxy', 'mangastream', 'reaper', 'webtoon']

export const checkSourceType = (type: string): boolean => TYPES.includes(type)
