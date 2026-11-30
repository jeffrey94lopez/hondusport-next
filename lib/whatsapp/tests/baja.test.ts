import { describe, it, expect } from 'vitest'
import { esSolicitudBaja } from '../baja'

describe('esSolicitudBaja', () => {
  it.each(['baja', 'stop', 'detener', 'cancelar suscripcion', 'no quiero mas mensajes'])(
    'reconoce «%s»',
    (t) => {
      expect(esSolicitudBaja(t)).toBe(true)
    },
  )

  it.each([
    'BAJA',
    '  Baja  ',
    'Baja.',
    '¡Baja!',
    'STOP!!',
    'Detener',
    'Cancelar suscripción',
    'cancelar   suscripción.',
    'No quiero más mensajes',
    '¡No quiero MÁS mensajes!',
    '\nbaja\n',
  ])('ignora mayúsculas, acentos, espacios y puntuación: %j', (t) => {
    expect(esSolicitudBaja(t)).toBe(true)
  })

  it.each([
    'Quiero dar de baja mi pedido',
    'la talla es muy baja',
    'stop por favor no, era broma, ¿ya salió?',
    'no puedo detener el pago',
    'quiero cancelar suscripcion y pedido',
    'Hola',
    'bajar',
    'stopp',
    '',
    '   ',
    '...',
  ])('no confunde frases normales: %j', (t) => {
    expect(esSolicitudBaja(t)).toBe(false)
  })

  it('null (mensajes sin texto) no es baja', () => {
    expect(esSolicitudBaja(null)).toBe(false)
  })
})
