import { describe, it, expect } from 'vitest'
import { plantillaPedidoEstado, plantillaPedidoRecibido, sanitizarParametroPlantilla } from '../plantillas'
import { formatPrice } from '@/lib/store/format'

const textos = (p: { components: { parameters: { text: string }[] }[] }) =>
  p.components[0].parameters.map((x) => x.text)

describe('plantillaPedidoRecibido', () => {
  it('arma la plantilla pedido_recibido con nombre, número y total', () => {
    const p = plantillaPedidoRecibido({ nombre: 'Ana', numero: 42, total: 1250 })
    expect(p.name).toBe('pedido_recibido')
    expect(p.language).toEqual({ code: 'es' })
    expect(p.components[0].type).toBe('body')
    expect(textos(p)).toEqual(['Ana', '42', formatPrice(1250)])
  })
})

describe('plantillaPedidoEstado', () => {
  it('arma la plantilla pedido_estado con el estado en español', () => {
    const p = plantillaPedidoEstado({ nombre: 'Ana', numero: 42, estado: 'enviado' })
    expect(p?.name).toBe('pedido_estado')
    expect(textos(p!)).toEqual(['Ana', '42', 'enviado'])
  })

  it.each([
    ['preparando', 'en preparación'],
    ['enviado', 'enviado'],
    ['entregado', 'entregado'],
    ['cancelado', 'cancelado'],
  ] as const)('traduce %s a «%s»', (estado, texto) => {
    const p = plantillaPedidoEstado({ nombre: 'Ana', numero: 1, estado })
    expect(textos(p!)[2]).toBe(texto)
  })

  it("devuelve null para 'recibido'", () => {
    expect(plantillaPedidoEstado({ nombre: 'Ana', numero: 1, estado: 'recibido' })).toBeNull()
  })
})

describe('sanitizarParametroPlantilla', () => {
  it('deja intacto un nombre normal', () => {
    expect(sanitizarParametroPlantilla('Ana María')).toBe('Ana María')
  })
  it('quita enlaces http(s):// y www.', () => {
    expect(sanitizarParametroPlantilla('Ana https://malo.example/x?y=1 visita')).toBe('Ana visita')
    expect(sanitizarParametroPlantilla('Ana HTTP://MALO.example')).toBe('Ana')
    expect(sanitizarParametroPlantilla('Ana www.malo.example/promo')).toBe('Ana')
  })
  it('reemplaza saltos de línea y tabuladores por un espacio y colapsa espacios', () => {
    expect(sanitizarParametroPlantilla('Ana\n\nGana\tun   premio\r\n')).toBe('Ana Gana un premio')
  })
  it('recorta los extremos', () => {
    expect(sanitizarParametroPlantilla('   Ana   ')).toBe('Ana')
  })
  it('trunca a max (60 por defecto)', () => {
    expect(sanitizarParametroPlantilla('a'.repeat(100))).toHaveLength(60)
    expect(sanitizarParametroPlantilla('abcdef', 3)).toBe('abc')
  })
  it('no deja espacios al final tras truncar', () => {
    expect(sanitizarParametroPlantilla('abc def', 4)).toBe('abc')
  })
  it("devuelve 'cliente' si queda vacío", () => {
    expect(sanitizarParametroPlantilla('')).toBe('cliente')
    expect(sanitizarParametroPlantilla('  \n\t ')).toBe('cliente')
    expect(sanitizarParametroPlantilla('https://solo-un-enlace.example')).toBe('cliente')
  })
})

describe('las plantillas sanean el nombre del cliente', () => {
  const sucio = 'Ana\nhttps://malo.example  Gana'
  it('pedido_recibido', () => {
    expect(textos(plantillaPedidoRecibido({ nombre: sucio, numero: 1, total: 10 }))[0]).toBe('Ana Gana')
  })
  it('pedido_estado', () => {
    expect(textos(plantillaPedidoEstado({ nombre: sucio, numero: 1, estado: 'enviado' })!)[0]).toBe('Ana Gana')
  })
  it("nombre vacío usa 'cliente'", () => {
    expect(textos(plantillaPedidoRecibido({ nombre: ' ', numero: 1, total: 10 }))[0]).toBe('cliente')
  })
})
