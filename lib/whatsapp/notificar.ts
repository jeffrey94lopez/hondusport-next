import { crearClienteAdmin } from '@/lib/supabase-admin'
import { normalizarTelefonoHN } from './telefono'
import { debeNotificar, excedeLimiteDiario } from './decision'
import { plantillaPedidoRecibido, plantillaPedidoEstado, type PlantillaPayload } from './plantillas'
import { enviarPlantilla, variablesWhatsappFaltantes } from './cliente'
import type { EstadoPedido } from '@/types'

const MAX_ERROR = 300

/** Cliente admin o null. Si falla (p. ej. falta la service role key) deja una línea de log sin secretos. */
function clienteAdminODiagnostico(contexto: string): ReturnType<typeof crearClienteAdmin> | null {
  try {
    return crearClienteAdmin()
  } catch (e) {
    // El mensaje de crearClienteAdmin solo nombra la variable que falta, nunca su valor.
    console.error(`${contexto}: no se pudo crear el cliente admin de Supabase (¿falta SUPABASE_SERVICE_ROLE_KEY o NEXT_PUBLIC_SUPABASE_URL?):`, e instanceof Error ? e.message : 'error desconocido')
    return null
  }
}

/** Con la bandera encendida, avisa (solo nombres) si faltan variables de envío; el envío quedará como fallido. */
function avisarVariablesFaltantes(contexto: string): void {
  const faltan = variablesWhatsappFaltantes()
  if (faltan.length) console.error(`${contexto}: WhatsApp activo pero faltan variables: ${faltan.join(', ')}`)
}

/** Envía la plantilla y registra de inmediato la fila en whatsapp_mensajes (el webhook de estado solo actualiza filas existentes). */
async function enviarYRegistrar(
  admin: ReturnType<typeof crearClienteAdmin>,
  telefonoE164: string,
  plantilla: PlantillaPayload,
  pedidoId: string,
  contexto: string,
): Promise<void> {
  const res = await enviarPlantilla(telefonoE164, plantilla)
  const { error: insError } = await admin.from('whatsapp_mensajes').insert({
    direccion: 'saliente',
    telefono: telefonoE164,
    tipo: 'template',
    plantilla: plantilla.name,
    pedido_id: pedidoId,
    wamid: res.ok ? (res.wamid ?? null) : null,
    estado: res.ok ? 'enviado' : 'fallido',
    error: res.ok ? null : (res.error ?? 'Error desconocido').slice(0, MAX_ERROR),
  })
  // pedidoId y wamid (no son datos personales) permiten conciliar el envío a mano.
  if (insError) {
    console.error(`${contexto}: registro de mensaje`, insError.message, {
      pedidoId,
      wamid: res.ok ? (res.wamid ?? null) : null,
    })
  }
}

/**
 * Confirmación de pedido por WhatsApp. Se construye SOLO con datos releídos de la BD
 * (el cliente únicamente aporta `whatsappOptin`). Nunca lanza.
 */
export async function notificarPedidoCreado(input: { pedidoId: string; whatsappOptin: boolean }): Promise<void> {
  try {
    const admin = clienteAdminODiagnostico('notificarPedidoCreado')
    if (!admin) return

    const { data: cfg } = await admin
      .from('configuracion')
      .select('value')
      .eq('key', 'whatsapp_api_activo')
      .maybeSingle()
    const activo = cfg?.value === '1'
    if (!activo) return
    avisarVariablesFaltantes('notificarPedidoCreado')

    const { data: pedido } = await admin
      .from('pedidos')
      .select('nombre_cliente, telefono, numero, total')
      .eq('id', input.pedidoId)
      .single()
    if (!pedido) return

    const telefonoE164 = normalizarTelefonoHN(String(pedido.telefono ?? ''))
    if (!telefonoE164) return

    if (input.whatsappOptin) {
      // Una fila por pedido: la evidencia no se sobrescribe. Si ya existe (unique en pedido_id,
      // código 23505) se conserva la original. Sin evidencia guardada no se envía (fail closed).
      const { error } = await admin
        .from('whatsapp_consentimientos')
        .insert({ telefono: telefonoE164, pedido_id: input.pedidoId })
      if (error && error.code !== '23505') {
        console.error('notificarPedidoCreado: consentimiento', error.message)
        return
      }
    }

    const notificar = debeNotificar({
      activo,
      consentimiento: input.whatsappOptin,
      telefonoE164,
      estadoAnterior: null,
      estadoNuevo: 'recibido',
    })
    if (!notificar) return

    // Freno por teléfono: el checkout es público, así que cualquiera puede disparar confirmaciones
    // hacia un número ajeno. Sin conteo fiable no se envía (fail closed). No se loguea el teléfono.
    const desde = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const { count, error: conteoError } = await admin
      .from('whatsapp_mensajes')
      .select('id', { count: 'exact', head: true })
      .eq('telefono', telefonoE164)
      .eq('direccion', 'saliente')
      .gte('created_at', desde)
    if (conteoError) {
      console.error('notificarPedidoCreado: conteo diario', conteoError.message)
      return
    }
    if (excedeLimiteDiario(count ?? Number.NaN)) {
      console.warn('notificarPedidoCreado: límite diario de mensajes alcanzado, no se envía')
      return
    }

    const plantilla = plantillaPedidoRecibido({
      nombre: pedido.nombre_cliente,
      numero: Number(pedido.numero),
      total: Number(pedido.total),
    })
    await enviarYRegistrar(admin, telefonoE164, plantilla, input.pedidoId, 'notificarPedidoCreado')
  } catch (e) {
    console.error('notificarPedidoCreado falló:', e instanceof Error ? e.message : 'error desconocido')
  }
}

/**
 * Aviso de cambio de estado por WhatsApp. El consentimiento se lee de whatsapp_consentimientos
 * por pedido_id con revocado_at nulo (sin fila vigente de ese pedido, no se envía). Nunca lanza.
 */
export async function notificarCambioEstado(input: {
  pedidoId: string
  estadoAnterior: EstadoPedido
  estadoNuevo: EstadoPedido
}): Promise<void> {
  try {
    const admin = clienteAdminODiagnostico('notificarCambioEstado')
    if (!admin) return

    const { data: cfg, error: cfgError } = await admin
      .from('configuracion')
      .select('value')
      .eq('key', 'whatsapp_api_activo')
      .maybeSingle()
    if (cfgError) {
      console.error('notificarCambioEstado: configuración', cfgError.message)
      return
    }
    const activo = cfg?.value === '1'
    if (!activo) return
    avisarVariablesFaltantes('notificarCambioEstado')

    const { data: pedido, error: pedError } = await admin
      .from('pedidos')
      .select('nombre_cliente, telefono, numero')
      .eq('id', input.pedidoId)
      .single()
    if (pedError) {
      console.error('notificarCambioEstado: pedido', pedError.message)
      return
    }
    if (!pedido) return

    const telefonoE164 = normalizarTelefonoHN(String(pedido.telefono ?? ''))
    if (!telefonoE164) return

    // Consentimiento de ESTE pedido y no revocado (un «baja» por WhatsApp lo revoca).
    const { data: consentimiento, error: consError } = await admin
      .from('whatsapp_consentimientos')
      .select('id')
      .eq('pedido_id', input.pedidoId)
      .is('revocado_at', null)
      .maybeSingle()
    if (consError) {
      console.error('notificarCambioEstado: consentimiento', consError.message)
      return
    }

    const notificar = debeNotificar({
      activo,
      consentimiento: !!consentimiento,
      telefonoE164,
      estadoAnterior: input.estadoAnterior,
      estadoNuevo: input.estadoNuevo,
    })
    if (!notificar) return

    const plantilla = plantillaPedidoEstado({
      nombre: pedido.nombre_cliente,
      numero: Number(pedido.numero),
      estado: input.estadoNuevo,
    })
    if (!plantilla) return

    await enviarYRegistrar(admin, telefonoE164, plantilla, input.pedidoId, 'notificarCambioEstado')
  } catch (e) {
    console.error('notificarCambioEstado falló:', e instanceof Error ? e.message : 'error desconocido')
  }
}
