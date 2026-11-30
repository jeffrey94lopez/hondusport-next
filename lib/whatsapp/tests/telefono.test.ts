import { describe, it, expect } from 'vitest'
import { normalizarTelefonoHN } from '../telefono'

describe('normalizarTelefonoHN', () => {
  it.each(['9999-9999', '+504 9999 9999', '(504)99999999', '99999999', '50499999999'])(
    'normaliza %s a 50499999999',
    (raw) => {
      expect(normalizarTelefonoHN(raw)).toBe('50499999999')
    },
  )

  it.each(['2234-5678', '9999999', 'abc', '', '+52 55 1234 5678', '5049999999'])(
    'rechaza %s',
    (raw) => {
      expect(normalizarTelefonoHN(raw)).toBeNull()
    },
  )
})
