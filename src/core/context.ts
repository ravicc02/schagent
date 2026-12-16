import { randomUUID } from 'node:crypto'
import { PublicError } from './session.js'

// The host owns all input. Tools cannot open arbitrary paths or read stdin.
export class Attachments {
  #files = new Map<string, { mime: string; data: Buffer }>()
  constructor(private limit = 4000000) {}
  add(mime: string, input: Uint8Array) {
    if (
      ![
        'image/png',
        'image/jpeg',
        'image/webp',
        'text/plain',
        'text/csv',
        'application/json',
      ].includes(mime)
    )
      throw new PublicError('Unsupported attachment type')
    if (!input.length || input.length > this.limit) throw new PublicError('Invalid attachment size')
    const id = randomUUID(),
      data = Buffer.from(input)
    if (mime === 'application/json') JSON.parse(data.toString('utf8'))
    if (mime === 'image/png' && data.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a')
      throw new PublicError('Invalid PNG')
    if (mime === 'image/jpeg' && data.subarray(0, 3).toString('hex') !== 'ffd8ff')
      throw new PublicError('Invalid JPEG')
    if (
      mime === 'image/webp' &&
      (data.toString('ascii', 0, 4) !== 'RIFF' || data.toString('ascii', 8, 12) !== 'WEBP')
    )
      throw new PublicError('Invalid WebP')
    this.#files.set(id, { mime, data })
    this.limit -= data.length
    return id
  }
  read(id: string) {
    const f = this.#files.get(id)
    if (f) return { mime: f.mime, data: Buffer.from(f.data) }
  }
  remove(id: string) {
    const file = this.#files.get(id)
    if (file) this.limit += file.data.length
    return this.#files.delete(id)
  }
}
export class Questions {
  #waiting = new Map<string, (answer: string) => void>()
  constructor(private present: (id: string, text: string) => void) {}
  async ask(text: string, signal: AbortSignal) {
    signal.throwIfAborted()
    const id = randomUUID()
    let cancel: () => void = () => {}
    try {
      return await new Promise<string>((resolve, reject) => {
        this.#waiting.set(id, resolve)
        cancel = () => reject(signal.reason)
        signal.addEventListener('abort', cancel, { once: true })
        this.present(id, text)
      })
    } finally {
      signal.removeEventListener('abort', cancel)
      this.#waiting.delete(id)
    }
  }
  reply(id: string, text: string) {
    const send = this.#waiting.get(id)
    if (!send) return false
    this.#waiting.delete(id)
    send(text)
    return true
  }
}
export type Section = string | ((variables: Readonly<Record<string, string>>) => string)
export function assemble(parts: Section[], variables: Record<string, string>) {
  return parts
    .map((part) => (typeof part === 'string' ? part : part(variables)))
    .filter(Boolean)
    .join('\n')
}
