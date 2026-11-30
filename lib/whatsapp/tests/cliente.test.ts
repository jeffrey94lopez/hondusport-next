import { describe, it, expect, vi } from 'vitest'
import { enviarPlantilla, variablesWhatsappFaltantes } from '../cliente'
import { plantillaPedidoRecibido } from '../plantillas'

const plantilla = plantillaPedidoRecibido({ nombre: 'Ana', numero: 12, total: 500 })
const base = { phoneNumberId: '123', token: 'tok', version: 'v23.0' }
const resp = (status: number, body: unknown) =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response

describe('enviarPlantilla', () => {
  it('envía y devuelve el wamid', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(resp(200, { messages: [{ id: 'wamid.X' }] }))
    const r = await enviarPlantilla('50499998888', plantilla, { ...base, fetchImpl })
    expect(r).toEqual({ ok: true, wamid: 'wamid.X' })
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe('https://graph.facebook.com/v23.0/123/messages')
    const body = JSON.parse(init.body)
    expect(body).toMatchObject({ messaging_product: 'whatsapp', to: '50499998888', type: 'template', template: plantilla })
    expect(init.headers.Authorization).toBe('Bearer tok')
  })
  it('401 devuelve el mensaje de error', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(resp(401, { error: { message: 'Invalid token' } }))
    expect(await enviarPlantilla('504', plantilla, { ...base, fetchImpl })).toEqual({ ok: false, error: 'Invalid token' })
  })
  it('no propaga errores de red', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('network down'))
    const r = await enviarPlantilla('504', plantilla, { ...base, fetchImpl })
    expect(r.ok).toBe(false)
    expect(r.error).toContain('network down')
  })
  it('200 sin messages es fallo', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(resp(200, {}))
    expect((await enviarPlantilla('504', plantilla, { ...base, fetchImpl })).ok).toBe(false)
  })
  it('WHATSAPP_GRAPH_VERSION vacía usa v23.0', async () => {
    vi.stubEnv('WHATSAPP_GRAPH_VERSION', '')
    try {
      const fetchImpl = vi.fn().mockResolvedValue(resp(200, { messages: [{ id: 'wamid.X' }] }))
      await enviarPlantilla('504', plantilla, { phoneNumberId: '123', token: 'tok', fetchImpl })
      expect(fetchImpl.mock.calls[0][0]).toBe('https://graph.facebook.com/v23.0/123/messages')
    } finally {
      vi.unstubAllEnvs()
    }
  })
  it('sin token no llama a fetch', async () => {
    const fetchImpl = vi.fn()
    const r = await enviarPlantilla('504', plantilla, { ...base, token: '', fetchImpl })
    expect(r.ok).toBe(false)
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})

describe('variablesWhatsappFaltantes', () => {
  it('lista las variables de envío ausentes o vacías (solo nombres, nunca valores)', () => {
    expect(variablesWhatsappFaltantes({})).toEqual(['WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID'])
    expect(variablesWhatsappFaltantes({ WHATSAPP_ACCESS_TOKEN: 'x', WHATSAPP_PHONE_NUMBER_ID: '' })).toEqual(['WHATSAPP_PHONE_NUMBER_ID'])
  })
  it('devuelve [] si están todas', () => {
    expect(variablesWhatsappFaltantes({ WHATSAPP_ACCESS_TOKEN: 'x', WHATSAPP_PHONE_NUMBER_ID: '1' })).toEqual([])
  })
})
