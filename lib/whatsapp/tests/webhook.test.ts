import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createHmac } from 'node:crypto'
import { procesarWebhook, verificarSuscripcion, estadosPreviosPermitidos, type DepsWebhook } from '../webhook'

const secreto = 'app-secret-de-prueba'
const firmar = (body: string, s = secreto) => 'sha256=' + createHmac('sha256', s).update(body).digest('hex')

const payload = {
  object: 'whatsapp_business_account',
  entry: [
    {
      changes: [
        {
          field: 'messages',
          value: {
            messages: [{ id: 'wamid.IN', from: '50499998888', timestamp: '1700000000', type: 'text', text: { body: 'hola' } }],
            statuses: [{ id: 'wamid.ST', status: 'delivered', timestamp: '1700000100' }],
          },
        },
        {
          field: 'smb_message_echoes',
          value: {
            message_echoes: [{ id: 'wamid.ECO', to: '50499998888', timestamp: '1700000050', type: 'text', text: { body: 'gracias' } }],
          },
        },
      ],
    },
  ],
}
const cuerpo = JSON.stringify(payload)

function crearDeps(over: Partial<DepsWebhook> = {}): DepsWebhook & {
  guardarMensaje: ReturnType<typeof vi.fn>
  actualizarEstado: ReturnType<typeof vi.fn>
  revocarConsentimiento: ReturnType<typeof vi.fn>
} {
  return {
    appSecret: secreto,
    guardarMensaje: vi.fn().mockResolvedValue(undefined),
    actualizarEstado: vi.fn().mockResolvedValue(undefined),
    revocarConsentimiento: vi.fn().mockResolvedValue(undefined),
    ...over,
  } as never
}

describe('procesarWebhook', () => {
  let errSpy: ReturnType<typeof vi.spyOn>
  beforeEach(() => { errSpy = vi.spyOn(console, 'error').mockImplementation(() => {}) })
  afterEach(() => { errSpy.mockRestore() })

  it('firma inválida -> 401 y no llama dependencias', async () => {
    const deps = crearDeps()
    expect(await procesarWebhook(cuerpo, firmar(cuerpo, 'otro'), deps)).toEqual({ status: 401 })
    expect(await procesarWebhook(cuerpo, null, deps)).toEqual({ status: 401 })
    expect(deps.guardarMensaje).not.toHaveBeenCalled()
    expect(deps.actualizarEstado).not.toHaveBeenCalled()
  })

  it('cuerpo re-serializado (pretty-printed) con la firma del JSON compacto -> 401 sin llamar dependencias', async () => {
    const reserializado = JSON.stringify(payload, null, 2)
    expect(reserializado).not.toBe(cuerpo)
    const deps = crearDeps()
    expect(await procesarWebhook(reserializado, firmar(cuerpo), deps)).toEqual({ status: 401 })
    expect(deps.guardarMensaje).not.toHaveBeenCalled()
    expect(deps.actualizarEstado).not.toHaveBeenCalled()
    expect(deps.revocarConsentimiento).not.toHaveBeenCalled()
  })

  it('appSecret vacío (fail closed) -> 401 y no llama dependencias', async () => {
    for (const appSecret of ['', undefined as unknown as string]) {
      const deps = crearDeps({ appSecret })
      expect(await procesarWebhook(cuerpo, firmar(cuerpo, ''), deps)).toEqual({ status: 401 })
      expect(deps.guardarMensaje).not.toHaveBeenCalled()
      expect(deps.actualizarEstado).not.toHaveBeenCalled()
    }
  })

  it('firma válida + JSON inválido -> 400', async () => {
    const raw = '{no es json'
    const deps = crearDeps()
    expect(await procesarWebhook(raw, firmar(raw), deps)).toEqual({ status: 400 })
    expect(deps.guardarMensaje).not.toHaveBeenCalled()
  })

  it('firma válida con entrante, eco y estado -> 200 y llama cada dependencia', async () => {
    const deps = crearDeps()
    expect(await procesarWebhook(cuerpo, firmar(cuerpo), deps)).toEqual({ status: 200 })
    expect(deps.guardarMensaje).toHaveBeenCalledTimes(2)
    expect(deps.guardarMensaje.mock.calls[0][0]).toMatchObject({ tipo: 'entrante', wamid: 'wamid.IN', telefono: '50499998888', cuerpo: 'hola' })
    expect(deps.guardarMensaje.mock.calls[1][0]).toMatchObject({ tipo: 'eco', wamid: 'wamid.ECO', telefono: '50499998888', cuerpo: 'gracias' })
    expect(deps.actualizarEstado).toHaveBeenCalledTimes(1)
    expect(deps.actualizarEstado.mock.calls[0][0]).toMatchObject({ tipo: 'estado', wamid: 'wamid.ST', estado: 'entregado' })
  })

  it('si guardarMensaje lanza -> 200 igualmente y registra el error', async () => {
    const deps = crearDeps({ guardarMensaje: vi.fn().mockRejectedValue(new Error('db caída')) })
    expect(await procesarWebhook(cuerpo, firmar(cuerpo), deps)).toEqual({ status: 200 })
    expect(errSpy).toHaveBeenCalled()
    // un fallo no impide procesar el resto de eventos
    expect(deps.actualizarEstado).toHaveBeenCalledTimes(1)
  })

  it('si actualizarEstado lanza -> 200 igualmente y registra el error', async () => {
    const deps = crearDeps({ actualizarEstado: vi.fn().mockRejectedValue(new Error('db caída')) })
    expect(await procesarWebhook(cuerpo, firmar(cuerpo), deps)).toEqual({ status: 200 })
    expect(errSpy).toHaveBeenCalled()
  })

  describe('solicitud de baja', () => {
    const conTexto = (body: string) =>
      JSON.stringify({ entry: [{ changes: [{ field: 'messages', value: { messages: [
        { id: 'wamid.B', from: '50499998888', timestamp: '1700000000', type: 'text', text: { body } },
      ] } }] }] })

    it('mensaje «Baja» -> revoca una vez con el teléfono del evento', async () => {
      const raw = conTexto('Baja')
      const deps = crearDeps()
      expect(await procesarWebhook(raw, firmar(raw), deps)).toEqual({ status: 200 })
      expect(deps.guardarMensaje).toHaveBeenCalledTimes(1)
      expect(deps.revocarConsentimiento).toHaveBeenCalledTimes(1)
      expect(deps.revocarConsentimiento).toHaveBeenCalledWith('50499998888')
    })

    it('mensaje normal -> no revoca', async () => {
      const raw = conTexto('la talla me quedó muy baja')
      const deps = crearDeps()
      expect(await procesarWebhook(raw, firmar(raw), deps)).toEqual({ status: 200 })
      expect(deps.revocarConsentimiento).not.toHaveBeenCalled()
    })

    it('un eco «baja» (enviado por la tienda) no revoca', async () => {
      const raw = JSON.stringify({ entry: [{ changes: [{ field: 'smb_message_echoes', value: { message_echoes: [
        { id: 'wamid.E', to: '50499998888', timestamp: '1700000000', type: 'text', text: { body: 'baja' } },
      ] } }] }] })
      const deps = crearDeps()
      expect(await procesarWebhook(raw, firmar(raw), deps)).toEqual({ status: 200 })
      expect(deps.revocarConsentimiento).not.toHaveBeenCalled()
    })

    it('si revocar falla -> 200 igualmente y registra un error corto', async () => {
      const raw = conTexto('STOP')
      const deps = crearDeps({ revocarConsentimiento: vi.fn().mockRejectedValue(new Error('db caída')) })
      expect(await procesarWebhook(raw, firmar(raw), deps)).toEqual({ status: 200 })
      expect(errSpy).toHaveBeenCalled()
      expect(deps.guardarMensaje).toHaveBeenCalledTimes(1)
    })

    it('si guardarMensaje falla, la baja se procesa igual', async () => {
      const raw = conTexto('baja')
      const deps = crearDeps({ guardarMensaje: vi.fn().mockRejectedValue(new Error('db caída')) })
      expect(await procesarWebhook(raw, firmar(raw), deps)).toEqual({ status: 200 })
      expect(deps.revocarConsentimiento).toHaveBeenCalledTimes(1)
    })
  })
})

describe('verificarSuscripcion', () => {
  const p = (o: Record<string, string>) => new URLSearchParams(o)
  it('token correcto y modo subscribe -> devuelve el challenge', () => {
    expect(verificarSuscripcion(p({ 'hub.mode': 'subscribe', 'hub.verify_token': 'tok', 'hub.challenge': '12345' }), 'tok')).toEqual({ status: 200, body: '12345' })
  })
  it('token incorrecto -> 403', () => {
    expect(verificarSuscripcion(p({ 'hub.mode': 'subscribe', 'hub.verify_token': 'malo', 'hub.challenge': '1' }), 'tok')).toEqual({ status: 403 })
  })
  it('modo distinto -> 403', () => {
    expect(verificarSuscripcion(p({ 'hub.mode': 'unsubscribe', 'hub.verify_token': 'tok', 'hub.challenge': '1' }), 'tok')).toEqual({ status: 403 })
  })
  it('sin token configurado (fail closed) -> 403 aunque coincida vacío', () => {
    expect(verificarSuscripcion(p({ 'hub.mode': 'subscribe', 'hub.verify_token': '', 'hub.challenge': '1' }), '')).toEqual({ status: 403 })
    expect(verificarSuscripcion(p({ 'hub.mode': 'subscribe', 'hub.challenge': '1' }), '')).toEqual({ status: 403 })
  })
  it('sin challenge -> 403', () => {
    expect(verificarSuscripcion(p({ 'hub.mode': 'subscribe', 'hub.verify_token': 'tok' }), 'tok')).toEqual({ status: 403 })
  })
})

describe('estadosPreviosPermitidos', () => {
  it('nunca retrocede el estado', () => {
    expect(estadosPreviosPermitidos('enviado')).toEqual(['enviado'])
    expect(estadosPreviosPermitidos('entregado')).toEqual(['enviado'])
    expect(estadosPreviosPermitidos('leido')).toEqual(['enviado', 'entregado'])
    expect(estadosPreviosPermitidos('fallido')).toEqual(['enviado'])
  })
})
