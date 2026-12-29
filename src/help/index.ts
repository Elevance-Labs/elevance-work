// The Help Center's guides, read from ./guides, with this build's addresses
// filled in. Imported only by what loads on demand (the dialog, search).
import { apiUrl, connectorUrl, mcpConfig } from '../lib/api'
import { parseGuide, sortGuides } from '../lib/help'

const files = import.meta.glob<string>('./guides/*.md', { query: '?raw', import: 'default', eager: true })
const images = import.meta.glob<string>('./images/*', { import: 'default', eager: true })

/** What a guide can write as `{{name}}`. */
const VALUES = { api: apiUrl(), connector: connectorUrl(), mcpConfig: mcpConfig() }

export const GUIDES = sortGuides(Object.entries(files).map(([path, file]) => parseGuide(path.replace(/^.*\/|\.md$/g, ''), file, VALUES)))

/** Where an image in ./images is served from. */
export const helpImage = (file: string): string | undefined => images[`./images/${file}`]
