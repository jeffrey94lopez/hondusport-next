import { crearClienteAdmin } from '@/lib/supabase-admin'
import { normalizarTelefonoHN } from '@/lib/whatsapp/telefono'
import { procesarWebhook, verificarSuscripcion, estadosPreviosPermitidos, type DepsWebhook } from '@/lib/whatsapp/webhook'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_ERROR = 300

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const r = verificarSuscripcion(searchParams, process.env.WHATSAPP_VERIFY_TOKEN ?? '')
  if (r.status === 200) return new Response(r.body, { status: 200, headers: { 'content-type': 'text/plain' } })
  return new Response('Forbidden', { status: 403 })
}

export async function POST(request: Request) {
  // Cuerpo crudo: la firma HMAC se calcula sobre los bytes exactos, nunca request.json().
  const rawBody = await request.text()
  const signature = request.headers.get('x-hub-signature-256')

  // Un solo cliente admin por petición, creado al primer uso (una firma inválida no lo necesita).
  let admin: ReturnType<typeof crearClienteAdmin> | null = null
  const db = () => (admin ??= crearClienteAdmin())

  const deps: DepsWebhook = {
    appSecret: process.env.WHATSAPP_APP_SECRET ?? '',
    async guardarMensaje(e) {
      const { error } = await db()
        .from('whatsapp_mensajes')
        .upsert(
          {
            wamid: e.wamid,
            direccion: e.tipo === 'eco' ? 'eco' : 'entrante',
            telefono: e.telefono,
            tipo: e.tipoMensaje,
            cuerpo: e.cuerpo,
            estado: e.tipo === 'eco' ? 'enviado' : 'recibido',
          },
          { onConflict: 'wamid', ignoreDuplicates: true },
        )
      if (error) throw new Error(error.message)
    },
    async actualizarEstado(e) {
      const { error } = await db()
        .from('whatsapp_mensajes')
        // En 'fallido' se guarda también el detalle de Meta («<code> <title>»).
        .update(
          e.estado === 'fallido'
            ? { estado: e.estado, error: e.error?.slice(0, MAX_ERROR) ?? null }
            : { estado: e.estado },
        )
        .eq('wamid', e.wamid)
        .in('estado', estadosPreviosPermitidos(e.estado))
      if (error) throw new Error(error.message)
    },
    async revocarConsentimiento(telefono) {
      // Los consentimientos guardan el E.164 normalizado (504XXXXXXXX); el evento trae solo dígitos.
      const clave = normalizarTelefonoHN(telefono) ?? telefono
      const { error } = await db()
        .from('whatsapp_consentimientos')
        .update({ revocado_at: new Date().toISOString() })
        .eq('telefono', clave)
        .is('revocado_at', null)
      if (error) throw new Error(error.message)
    },
  }

  const { status } = await procesarWebhook(rawBody, signature, deps)
  return new Response(null, { status })
}
