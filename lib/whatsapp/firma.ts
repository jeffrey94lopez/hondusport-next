import { createHmac, timingSafeEqual } from 'node:crypto'

/** Verifica el header X-Hub-Signature-256 (`sha256=<hex>`) de Meta, en tiempo constante. */
export function verificarFirmaMeta(rawBody: string, header: string | null, appSecret: string): boolean {
  try {
    if (!header || !header.startsWith('sha256=')) return false
    const recibida = header.slice('sha256='.length)
    if (!/^[0-9a-fA-F]+$/.test(recibida)) return false
    const esperada = createHmac('sha256', appSecret).update(rawBody).digest('hex')
    if (recibida.length !== esperada.length) return false
    return timingSafeEqual(Buffer.from(recibida, 'hex'), Buffer.from(esperada, 'hex'))
  } catch {
    return false
  }
}
