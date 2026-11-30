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

const URL_RE = /(?:https?:\/\/|www\.)\S*/gi

/**
 * Sanea texto elegido por el cliente (p. ej. su nombre) antes de meterlo en una plantilla:
 * el checkout es público, así que sin esto cualquiera podría hacer que el número del negocio
 * envíe enlaces o párrafos arbitrarios. Quita URLs, aplana saltos de línea/tabuladores,
 * colapsa espacios y trunca a `max`; si no queda nada, 'cliente'.
 */
export function sanitizarParametroPlantilla(texto: string, max = 60): string {
  const limpio = String(texto ?? '')
    .replace(URL_RE, ' ')
    .replace(/[\r\n\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
    .trimEnd()
  return limpio || 'cliente'
}

function armar(name: string, textos: string[]): PlantillaPayload {
  return {
    name,
    language: { code: 'es' },
    components: [{ type: 'body', parameters: textos.map((text) => ({ type: 'text', text })) }],
  }
}

export function plantillaPedidoRecibido(p: { nombre: string; numero: number; total: number }): PlantillaPayload {
  return armar('pedido_recibido', [sanitizarParametroPlantilla(p.nombre),String(p.numero), formatPrice(p.total)])
}

export function plantillaPedidoEstado(p: {
  nombre: string
  numero: number
  estado: EstadoPedido
}): PlantillaPayload | null {
  if (p.estado === 'recibido') return null
  return armar('pedido_estado', [sanitizarParametroPlantilla(p.nombre),String(p.numero), TEXTO_ESTADO[p.estado]])
}
