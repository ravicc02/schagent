import { PublicError } from '../core/session.js'
import { webSearch } from './web_search/index.js'
import { webFetch } from './web_fetch/index.js'

export { webSearch, webFetch }

export function webTools(serperKey: string, selection = 'web_search,web_fetch') {
  if (selection.trim() === 'none') return []
  const names = new Set(selection.split(',').map((name) => name.trim()))
  return Array.from(names, (name) => {
    switch (name) {
      case 'web_search':
        return webSearch(serperKey)
      case 'web_fetch':
        return webFetch()
      default:
        throw new PublicError('AGENT_TOOLS supports web_search, web_fetch or none')
    }
  })
}
