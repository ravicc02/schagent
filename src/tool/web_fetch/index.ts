import { z } from 'zod'
import { cachedTool } from '../define.js'
import { download } from './http.js'
import { extract } from './extract.js'

export function webFetch() {
  return cachedTool(
    'web_fetch',
    'Read one public page, including metadata, text and links.',
    z.object({ url: z.url().max(2048) }),
    async ({ url }, signal) => {
      const { body, ...info } = await download(url, signal)
      return {
        ...info,
        ...(info.type.includes('html') ? extract(body, info.url) : { text: body.slice(0, 5000) }),
      }
    },
  )
}
