import 'server-only'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

// Solo servidor: usa la service role key (omite RLS). Nunca importar desde componentes cliente.
export function crearClienteAdmin(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url) throw new Error('Falta NEXT_PUBLIC_SUPABASE_URL')
  if (!key) throw new Error('Falta SUPABASE_SERVICE_ROLE_KEY')
  return createClient(url, key, { auth: { persistSession: false } })
}
