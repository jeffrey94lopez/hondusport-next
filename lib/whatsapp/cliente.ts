import type { PlantillaPayload } from './plantillas'

export interface EnvioResultado {
  ok: boolean
  wamid?: string
  error?: string
}

export interface EnvioDeps {
  fetchImpl?: typeof fetch
  phoneNumberId?: string
  token?: string
  version?: string
}

const TIMEOUT_MS = 8000

const VARIABLES_ENVIO = ['WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID'] as const

/** Nombres (nunca valores) de las variables de envío ausentes o vacías, para un log diagnosticable. */
export function variablesWhatsappFaltantes(env: Record<string, string | undefined> = process.env): string[] {
  return VARIABLES_ENVIO.filter((k) => !env[k])
}

export async function enviarPlantilla(
  to: string,
  plantilla: PlantillaPayload,
  deps: EnvioDeps = {},
): Promise<EnvioResultado> {
  try {
    const token = deps.token ?? process.env.WHATSAPP_ACCESS_TOKEN
    const phoneNumberId = deps.phoneNumberId ?? process.env.WHATSAPP_PHONE_NUMBER_ID
    // `||`: una variable definida pero vacía también cae al valor por defecto.
    const version = deps.version || process.env.WHATSAPP_GRAPH_VERSION || 'v23.0'
    if (!token || !phoneNumberId) return { ok: false, error: 'WhatsApp no configurado' }

    const fetchImpl = deps.fetchImpl ?? fetch
    const res = await fetchImpl(`https://graph.facebook.com/${version}/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'template', template: plantilla }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    const data = await res.json().catch(() => null)
    if (!res.ok) return { ok: false, error: data?.error?.message ?? `HTTP ${res.status}` }
    const wamid = data?.messages?.[0]?.id
    if (!wamid) return { ok: false, error: 'Respuesta sin id de mensaje' }
    return { ok: true, wamid }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}
