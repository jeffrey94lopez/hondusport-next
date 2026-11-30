import { describe, it, expect } from 'vitest'
import { debeNotificar, numeroWaMe, excedeLimiteDiario, MAX_MENSAJES_SALIENTES_24H } from '../decision'

const base = {
  activo: true,
  consentimiento: true,
  telefonoE164: '50499999999',
  estadoAnterior: 'recibido' as const,
  estadoNuevo: 'preparando' as const,
}

describe('debeNotificar', () => {
  it('es verdadero en el caso feliz', () => {
    expect(debeNotificar(base)).toBe(true)
  })

  it('es verdadero para la creación del pedido', () => {
    expect(debeNotificar({ ...base, estadoAnterior: null, estadoNuevo: 'recibido' })).toBe(true)
  })

  it('es falso si la API no está activa', () => {
    expect(debeNotificar({ ...base, activo: false })).toBe(false)
  })

  it('es falso sin consentimiento', () => {
    expect(debeNotificar({ ...base, consentimiento: false })).toBe(false)
  })

  it('es falso sin teléfono', () => {
    expect(debeNotificar({ ...base, telefonoE164: null })).toBe(false)
  })

  it('es falso si el estado no cambió', () => {
    expect(debeNotificar({ ...base, estadoAnterior: 'enviado', estadoNuevo: 'enviado' })).toBe(false)
  })

  it("es falso al volver a 'recibido' desde otro estado", () => {
    expect(debeNotificar({ ...base, estadoAnterior: 'preparando', estadoNuevo: 'recibido' })).toBe(false)
  })
})

describe('numeroWaMe', () => {
  it("devuelve '' con la bandera en '1'", () => {
    expect(numeroWaMe({ whatsapp_api_activo: '1', whatsapp_principal: '50499999999' })).toBe('')
  })

  it("devuelve el principal con la bandera en '0'", () => {
    expect(numeroWaMe({ whatsapp_api_activo: '0', whatsapp_principal: '50499999999' })).toBe('50499999999')
  })

  it('devuelve el principal con la bandera ausente', () => {
    expect(numeroWaMe({ whatsapp_principal: '50499999999' })).toBe('50499999999')
  })

  it("devuelve '' si no hay principal", () => {
    expect(numeroWaMe({})).toBe('')
  })
})

describe('excedeLimiteDiario', () => {
  it('el límite por defecto es 5', () => {
    expect(MAX_MENSAJES_SALIENTES_24H).toBe(5)
  })
  it('por debajo del límite no excede', () => {
    expect(excedeLimiteDiario(0)).toBe(false)
    expect(excedeLimiteDiario(4)).toBe(false)
  })
  it('al llegar o pasar el límite excede', () => {
    expect(excedeLimiteDiario(5)).toBe(true)
    expect(excedeLimiteDiario(9)).toBe(true)
  })
  it('acepta un máximo propio', () => {
    expect(excedeLimiteDiario(1, 2)).toBe(false)
    expect(excedeLimiteDiario(2, 2)).toBe(true)
  })
  it('un conteo no numérico o negativo se trata como inválido y excede (fail closed)', () => {
    expect(excedeLimiteDiario(Number.NaN)).toBe(true)
    expect(excedeLimiteDiario(-1)).toBe(true)
  })
})
