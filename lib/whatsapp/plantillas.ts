import type { EstadoPedido } from '@/types'
import { formatPrice } from '@/lib/store/format'

export interface PlantillaPayload {
  name: string
  language: { code: 'es' }
  components: { type: 'body'; parameters: { type: 'text'; text: string }[] }[]
}

const TEXTO_ESTADO: Record<Exclude<EstadoPedido, 'recibido'>, string> = {
  preparando: 'en preparación',
  enviado: 'enviado',
  entregado: 'entregado',
  cancelado: 'cancelado',
}

function armar(name: string, textos: string[]): PlantillaPayload {
  return {
    name,
    language: { code: 'es' },
    components: [{ type: 'body', parameters: textos.map((text) => ({ type: 'text', text })) }],
  }
}

export function plantillaPedidoRecibido(p: { nombre: string; numero: number; total: number }): PlantillaPayload {
  return armar('pedido_recibido', [p.nombre, String(p.numero), formatPrice(p.total)])
}

export function plantillaPedidoEstado(p: {
  nombre: string
  numero: number
  estado: EstadoPedido
}): PlantillaPayload | null {
  if (p.estado === 'recibido') return null
  return armar('pedido_estado', [p.nombre, String(p.numero), TEXTO_ESTADO[p.estado]])
}
