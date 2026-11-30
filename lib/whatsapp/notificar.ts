import { crearClienteAdmin } from '@/lib/supabase-admin'
import { normalizarTelefonoHN } from './telefono'
import { debeNotificar } from './decision'
import { plantillaPedidoRecibido } from './plantillas'
import { enviarPlantilla } from './cliente'

const MAX_ERROR = 300

/**
 * Confirmación de pedido por WhatsApp. Se construye SOLO con datos releídos de la BD
 * (el cliente únicamente aporta `whatsappOptin`). Nunca lanza.
 */
export async function notificarPedidoCreado(input: { pedidoId: string; whatsappOptin: boolean }): Promise<void> {
  try {
    const admin = crearClienteAdmin()

    const { data: cfg } = await admin
      .from('configuracion')
      .select('value')
      .eq('key', 'whatsapp_api_activo')
      .maybeSingle()
    const activo = cfg?.value === '1'
    if (!activo) return

    const { data: pedido } = await admin
      .from('pedidos')
      .select('nombre_cliente, telefono, numero, total')
      .eq('id', input.pedidoId)
      .single()
    if (!pedido) return

    const telefonoE164 = normalizarTelefonoHN(String(pedido.telefono ?? ''))
    if (!telefonoE164) return

    if (input.whatsappOptin) {
      const { error } = await admin
        .from('whatsapp_consentimientos')
        .upsert(
          { telefono: telefonoE164, pedido_id: input.pedidoId, aceptado_at: new Date().toISOString() },
          { onConflict: 'telefono' },
        )
      if (error) console.error('notificarPedidoCreado: consentimiento', error.message)
    }

    const notificar = debeNotificar({
      activo,
      consentimiento: input.whatsappOptin,
      telefonoE164,
      estadoAnterior: null,
      estadoNuevo: 'recibido',
    })
    if (!notificar) return

    const plantilla = plantillaPedidoRecibido({
      nombre: pedido.nombre_cliente,
      numero: Number(pedido.numero),
      total: Number(pedido.total),
    })
    const res = await enviarPlantilla(telefonoE164, plantilla)

    // Insertar de inmediato: el webhook de estado solo actualiza filas ya existentes.
    const { error: insError } = await admin.from('whatsapp_mensajes').insert({
      direccion: 'saliente',
      telefono: telefonoE164,
      tipo: 'template',
      plantilla: plantilla.name,
      pedido_id: input.pedidoId,
      wamid: res.ok ? (res.wamid ?? null) : null,
      estado: res.ok ? 'enviado' : 'fallido',
      error: res.ok ? null : (res.error ?? 'Error desconocido').slice(0, MAX_ERROR),
    })
    if (insError) console.error('notificarPedidoCreado: registro de mensaje', insError.message)
  } catch (e) {
    console.error('notificarPedidoCreado falló:', e instanceof Error ? e.message : 'error desconocido')
  }
}
