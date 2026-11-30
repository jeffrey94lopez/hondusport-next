// AVISO: las formas de payload de estos fixtures (lib/whatsapp/tests/fixtures/) NO estan
// verificadas aun contra la herramienta de pruebas de webhooks de Meta; se armaron a partir
// de la forma documentada de la Cloud API. Deben comprobarse durante el rollout.
// Campos menos seguros: `smb_message_echoes` / `message_echoes[]` (nombre del campo y de
// `to`/`from`), y el estado `failed` (estructura de `errors`: se asume errors[0] con
// `code` y `title`; tampoco verificado).
import { describe, it, expect } from 'vitest'
import { parsearWebhook } from '../eventos'
import texto from './fixtures/mensaje-texto.json'
import imagen from './fixtures/mensaje-imagen.json'
import eco from './fixtures/eco-app.json'
import entregado from './fixtures/estado-entregado.json'
import leido from './fixtures/estado-leido.json'
import fallido from './fixtures/estado-fallido.json'
import desconocido from './fixtures/campo-desconocido.json'

describe('parsearWebhook', () => {
  it('mensaje entrante de texto', () => {
    expect(parsearWebhook(texto)).toEqual([
      { tipo: 'entrante', wamid: 'wamid.TEXTO1', telefono: '50499999999', tipoMensaje: 'text',
        cuerpo: 'Hola, ¿ya salió mi pedido?', fecha: new Date(1700000000 * 1000) },
    ])
  })
  it('mensaje entrante de imagen tiene cuerpo null', () => {
    expect(parsearWebhook(imagen)).toEqual([
      { tipo: 'entrante', wamid: 'wamid.IMG1', telefono: '50499999999', tipoMensaje: 'image',
        cuerpo: null, fecha: new Date(1700000001 * 1000) },
    ])
  })
  it('eco desde la app usa el destinatario como telefono, solo digitos', () => {
    expect(parsearWebhook(eco)).toEqual([
      { tipo: 'eco', wamid: 'wamid.ECO1', telefono: '50499999999', tipoMensaje: 'text',
        cuerpo: 'Su pedido va en camino', fecha: new Date(1700000002 * 1000) },
    ])
  })
  it.each([
    [entregado, 'wamid.OUT1', 'entregado', 1700000003],
    [leido, 'wamid.OUT1', 'leido', 1700000004],
  ])('estado %#', (payload, wamid, estado, ts) => {
    expect(parsearWebhook(payload)).toEqual([{ tipo: 'estado', wamid, estado, fecha: new Date(ts * 1000) }])
  })
  it('estado fallido trae el detalle del primer error como «<code> <title>»', () => {
    expect(parsearWebhook(fallido)).toEqual([
      { tipo: 'estado', wamid: 'wamid.OUT2', estado: 'fallido', fecha: new Date(1700000005 * 1000), error: '131047 Re-engagement message' },
    ])
  })
  it.each([
    [[{ code: 131026 }], '131026'],
    [[{ title: 'Sin titulo' }], 'Sin titulo'],
    [[{ code: '470', title: 'Fuera de ventana' }], '470 Fuera de ventana'],
    [[], undefined],
    ['x', undefined],
    [[null], undefined],
    [[{ code: {}, title: 5 }], undefined],
  ])('errores tolerantes %j -> %j', (errors, esperado) => {
    const p = { entry: [{ changes: [{ field: 'messages', value: { statuses: [
      { id: 'f', status: 'failed', timestamp: '1', errors },
    ] } }] }] }
    const [e] = parsearWebhook(p)
    expect(e).toMatchObject({ tipo: 'estado', estado: 'fallido' })
    expect((e as { error?: string }).error).toBe(esperado)
  })
  it('los estados no fallidos no llevan error aunque Meta mande errors', () => {
    const p = { entry: [{ changes: [{ field: 'messages', value: { statuses: [
      { id: 'd', status: 'delivered', timestamp: '1', errors: [{ code: 1, title: 'x' }] },
    ] } }] }] }
    expect(parsearWebhook(p)[0]).not.toHaveProperty('error')
  })
  it('estado sent se mapea a enviado y estados desconocidos se ignoran', () => {
    const p = { entry: [{ changes: [{ field: 'messages', value: { statuses: [
      { id: 'a', status: 'sent', timestamp: '1' }, { id: 'b', status: 'deleted', timestamp: '1' },
    ] } }] }] }
    expect(parsearWebhook(p)).toEqual([{ tipo: 'estado', wamid: 'a', estado: 'enviado', fecha: new Date(1000) }])
  })
  it('campo desconocido -> []', () => {
    expect(parsearWebhook(desconocido)).toEqual([])
  })
  it.each([null, undefined, {}, [], 'x', 42, { entry: 'x' }, { entry: [null, 1, { changes: 'x' }, { changes: [null, { field: 'messages' }] }] },
    { entry: [{ changes: [{ field: 'messages', value: { messages: [null, { id: 1 }, { from: 'x', id: 'w', timestamp: 'nan', type: 'text' }] } }] }] },
  ])('malformado %j no lanza y devuelve []', (p) => {
    expect(() => parsearWebhook(p)).not.toThrow()
    expect(parsearWebhook(p)).toEqual([])
  })
})
