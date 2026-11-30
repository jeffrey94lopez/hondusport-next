import type { EstadoPedido } from '@/types'

export function debeNotificar(i: {
  activo: boolean
  consentimiento: boolean
  telefonoE164: string | null
  estadoAnterior: EstadoPedido | null
  estadoNuevo: EstadoPedido
}): boolean {
  if (!i.activo || !i.consentimiento || !i.telefonoE164) return false
  if (i.estadoAnterior === i.estadoNuevo) return false
  if (i.estadoNuevo === 'recibido' && i.estadoAnterior !== null) return false
  return true
}

/** Máximo de mensajes salientes por teléfono en 24 h (freno al abuso del checkout público). */
export const MAX_MENSAJES_SALIENTES_24H = 5

/** true si ya se alcanzó el tope diario. Un conteo inválido cuenta como excedido (fail closed). */
export function excedeLimiteDiario(conteo: number, max = MAX_MENSAJES_SALIENTES_24H): boolean {
  if (!Number.isFinite(conteo) || conteo < 0) return true
  return conteo >= max
}

/** Con la API activa el botón wa.me se oculta (''); si no, se usa el número principal. */
export function numeroWaMe(config: Record<string, string | undefined>): string {
  if (config.whatsapp_api_activo === '1') return ''
  return config.whatsapp_principal ?? ''
}
