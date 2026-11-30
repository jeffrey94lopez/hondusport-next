import { describe, it, expect } from 'vitest'
import { plantillaPedidoEstado, plantillaPedidoRecibido } from '../plantillas'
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
