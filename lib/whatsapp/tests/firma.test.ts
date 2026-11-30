import { describe, it, expect } from 'vitest'
import { createHmac } from 'node:crypto'
import { verificarFirmaMeta } from '../firma'

const secreto = 'app-secret-de-prueba'
const cuerpo = '{"object":"whatsapp_business_account","entry":[]}'
const firmar = (body: string, s: string) => 'sha256=' + createHmac('sha256', s).update(body).digest('hex')

describe('verificarFirmaMeta', () => {
  it('acepta la firma correcta', () => {
    expect(verificarFirmaMeta(cuerpo, firmar(cuerpo, secreto), secreto)).toBe(true)
  })
  it('rechaza un cuerpo alterado', () => {
    expect(verificarFirmaMeta(cuerpo + ' ', firmar(cuerpo, secreto), secreto)).toBe(false)
  })
  it('rechaza un secreto distinto', () => {
    expect(verificarFirmaMeta(cuerpo, firmar(cuerpo, 'otro'), secreto)).toBe(false)
  })
  it.each([null, '', 'abc123', 'sha1=' + 'a'.repeat(40)])('rechaza header %j', (h) => {
    expect(verificarFirmaMeta(cuerpo, h, secreto)).toBe(false)
  })
  it('no lanza con header de longitud distinta', () => {
    expect(() => verificarFirmaMeta(cuerpo, 'sha256=abcd', secreto)).not.toThrow()
    expect(verificarFirmaMeta(cuerpo, 'sha256=abcd', secreto)).toBe(false)
    expect(verificarFirmaMeta(cuerpo, 'sha256=' + 'z'.repeat(64), secreto)).toBe(false)
  })
})
