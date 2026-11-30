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

/** Con la API activa el botón wa.me se oculta (''); si no, se usa el número principal. */
export function numeroWaMe(config: Record<string, string | undefined>): string {
  if (config.whatsapp_api_activo === '1') return ''
  return config.whatsapp_principal ?? ''
}
