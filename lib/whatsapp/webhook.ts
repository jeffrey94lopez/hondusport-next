import { verificarFirmaMeta } from './firma'
import { parsearWebhook, type EventoWhatsapp } from './eventos'
import { esSolicitudBaja } from './baja'

export interface DepsWebhook {
  appSecret: string
  guardarMensaje(e: Extract<EventoWhatsapp, { tipo: 'entrante' | 'eco' }>): Promise<void>
  actualizarEstado(e: Extract<EventoWhatsapp, { tipo: 'estado' }>): Promise<void>
  /** Revoca todos los consentimientos vigentes del teléfono (dígitos tal como llegan en el evento). */
  revocarConsentimiento(telefono: string): Promise<void>
}

type EstadoNuevo = Extract<EventoWhatsapp, { tipo: 'estado' }>['estado']

/**
 * Estados en los que una fila puede estar para aceptar el estado `nuevo` (el estado nunca retrocede;
 * Meta puede enviar sent/delivered/read desordenados). Una fila saliente nace 'enviado'.
 * - 'fallido' solo aplica a filas aún 'enviado': un mensaje ya entregado/leído no pasa a fallido.
 * - 'fallido' es terminal: ningún estado posterior lo sobrescribe.
 */
export function estadosPreviosPermitidos(nuevo: EstadoNuevo): string[] {
  switch (nuevo) {
    case 'enviado': return ['enviado']
    case 'entregado': return ['enviado']
    case 'leido': return ['enviado', 'entregado']
    case 'fallido': return ['enviado']
  }
}

export async function procesarWebhook(
  rawBody: string,
  signature: string | null,
  deps: DepsWebhook,
): Promise<{ status: 200 | 400 | 401 }> {
  // Fail closed: sin secreto configurado nunca se acepta nada.
  if (!deps.appSecret) return { status: 401 }
  if (!verificarFirmaMeta(rawBody, signature, deps.appSecret)) return { status: 401 }

  let payload: unknown
  try {
    payload = JSON.parse(rawBody)
  } catch {
    return { status: 400 }
  }

  for (const e of parsearWebhook(payload)) {
    try {
      if (e.tipo === 'estado') await deps.actualizarEstado(e)
      else await deps.guardarMensaje(e)
    } catch (err) {
      // Responder 200 igualmente: un fallo nuestro no debe provocar reintentos en bucle de Meta.
      console.error('[whatsapp webhook] error procesando evento', e.tipo, e.wamid, err)
    }
    // Baja por WhatsApp: solo mensajes del cliente (no ecos de la tienda). Independiente de
    // guardarMensaje para que un fallo al registrar no impida respetar la baja.
    if (e.tipo === 'entrante' && esSolicitudBaja(e.cuerpo)) {
      try {
        await deps.revocarConsentimiento(e.telefono)
      } catch (err) {
        console.error('[whatsapp webhook] error revocando consentimiento', err instanceof Error ? err.message : 'error desconocido')
      }
    }
  }
  return { status: 200 }
}

export function verificarSuscripcion(
  params: URLSearchParams,
  verifyToken: string,
): { status: 200; body: string } | { status: 403 } {
  const challenge = params.get('hub.challenge')
  if (!verifyToken) return { status: 403 }
  if (params.get('hub.mode') !== 'subscribe') return { status: 403 }
  if (params.get('hub.verify_token') !== verifyToken) return { status: 403 }
  if (challenge === null) return { status: 403 }
  return { status: 200, body: challenge }
}
