# WhatsApp Coexistence (notificaciones de pedidos) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que Hondusport envíe por la WhatsApp Cloud API, desde el mismo número que el equipo ya atiende en la app WhatsApp Business (Coexistence), la confirmación y los cambios de estado de cada pedido, y que guarde en Supabase todo lo que entra y sale por ese número.

**Architecture:** La tienda deja de depender del enlace `wa.me` para avisar de un pedido: un módulo `lib/whatsapp/` (lógica pura con tests + un cliente delgado de la Graph API) envía plantillas aprobadas desde las Server Actions `crearPedido` y `cambiarEstado`, ejecutadas con `after()` para no bloquear ni romper el pedido. Un webhook `app/api/whatsapp/webhook` (firma HMAC verificada, idempotente por `wamid`) registra mensajes entrantes, ecos de lo que el equipo escribe en la app, y estados de entrega en la tabla `whatsapp_mensajes`. Todo detrás de la bandera `whatsapp_api_activo` en `configuracion` (apagada por defecto); apagada, el checkout se comporta exactamente como hoy.

**Tech Stack:** Next.js 16 (App Router, `after()` de `next/server`), Supabase (Postgres + RLS + service role solo en servidor), Zod, Vitest, WhatsApp Cloud API (Graph API).

**Spec:** No existe un spec aparte; las decisiones de diseño están en este plan (Architecture, Global Constraints y Task 0). Si se quiere un spec formal, se extrae de aquí antes de ejecutar.

## Global Constraints

- UI, nombres de dominio, tablas y mensajes de commit en **español**; commits convencionales (`feat(whatsapp): …`).
- Moneda en Lempiras con `formatPrice()` de `lib/store/format.ts`.
- La lógica con peso va en `lib/whatsapp/` como **funciones puras con test en `lib/whatsapp/tests/`** (convención de `CLAUDE.md`); los Server Actions no tienen tests, así que solo orquestan.
- **El checkout es frontera de confianza:** el texto de cualquier mensaje se construye con datos releídos de la BD, nunca con importes o textos que mande el cliente. Lo único que se acepta del cliente es el booleano `whatsappOptin`.
- `SUPABASE_SERVICE_ROLE_KEY` se usa **solo** en `lib/supabase-admin.ts` (servidor) y nunca llega a cliente ni a rutas sin autenticación propia; el webhook se autentica con la firma de Meta.
- Secretos solo por variables de entorno: `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_GRAPH_VERSION` (default `v23.0`; confirmar la vigente al implementar). No leer ni imprimir `.env.local`.
- No tocar la RPC `crear_pedido` (atómica); el consentimiento se guarda en tabla aparte.
- Mensajes iniciados por el negocio **solo con plantillas aprobadas por Meta** y **solo con consentimiento** del cliente (casilla en el checkout). Texto libre queda para el equipo desde la app.
- Números: solo móviles de Honduras en formato E.164 sin `+`: `504` + 8 dígitos que empiezan por 3, 8 o 9.
- Aplicar migraciones en el SQL Editor de Supabase **antes** del push a main (práctica del repo); `npm test` y `npx tsc --noEmit` al cerrar cada tarea.

## Review Focus

- **Teléfono mal formado o no hondureño** (`"9999-9999"`, `"+504 9999 9999"`, `"(504)99999999"`, 7 dígitos, `"abc"`, número de otro país): se normaliza o se descarta sin enviar; nunca rompe el pedido. → Task 2.
- **Meta reintenta el mismo webhook** (mismo `wamid` dos veces): queda una sola fila. → Task 3 y Task 5.
- **Firma ausente, inválida o calculada sobre el JSON re-serializado:** responde 401 y no escribe nada; la firma se verifica sobre el cuerpo crudo. → Task 3 y Task 5.
- **La Graph API falla (token vencido, 5xx, timeout) al crear un pedido:** el pedido se crea igual y el intento queda en `whatsapp_mensajes` con `estado = 'fallido'` y el error. → Task 4 y Task 6.
- **Cliente sin consentimiento, o cambio de estado a un estado igual al actual / `recibido`:** no se envía nada. → Task 2 y Task 7.

---

## File Structure

| Archivo | Responsabilidad |
|---|---|
| `supabase/migrations/2026-11-30-whatsapp.sql` | Tablas `whatsapp_mensajes`, `whatsapp_consentimientos`, RLS, claves en `configuracion` |
| `supabase/smoke-whatsapp.sql` | Verificación manual de la migración (patrón `smoke-*.sql`) |
| `lib/whatsapp/telefono.ts` | `normalizarTelefonoHN` |
| `lib/whatsapp/plantillas.ts` | Construcción del payload de plantillas |
| `lib/whatsapp/decision.ts` | `debeNotificar`, `numeroWaMe` |
| `lib/whatsapp/firma.ts` | `verificarFirmaMeta` |
| `lib/whatsapp/eventos.ts` | `parsearWebhook` (payload de Meta → eventos tipados) |
| `lib/whatsapp/webhook.ts` | `procesarWebhook` (núcleo testeable con dependencias inyectadas) |
| `lib/whatsapp/cliente.ts` | `enviarPlantilla` (fetch a la Graph API, inyectable) |
| `lib/whatsapp/notificar.ts` | `notificarPedidoCreado`, `notificarCambioEstado` (orquestación con BD) |
| `lib/supabase-admin.ts` | Cliente Supabase con service role, solo servidor |
| `app/api/whatsapp/webhook/route.ts` | GET (verificación) y POST (eventos); solo cablea `procesarWebhook` |
| `lib/whatsapp/tests/*.test.ts` | Un test por módulo puro |

Modificados: `app/(store)/checkout/actions.ts`, `components/store/CheckoutModal.tsx`, `components/store/ProductPageShell.tsx`, `app/(store)/StoreClient.tsx`, `app/admin/pedidos/actions.ts`, `app/admin/configuracion/ConfigClient.tsx`, `CLAUDE.md`, `README.md`.

---

### Task 0: Requisitos externos (sin código, bloquea la puesta en producción)

**Files:** ninguno.

- [ ] **Step 1: Validar Honduras.** Confirmar por escrito que Coexistence funciona con un número +504: ya sea con el flujo real de onboarding (QR desde la app WhatsApp Business actualizada) o preguntando a un BSP. Si no está disponible, **parar aquí**: las Tasks 1–8 se pueden construir y probar con un número de prueba de Meta, pero no tienen valor en producción.
- [ ] **Step 2: Cuenta Meta.** Business Manager verificado, app de Meta con el producto WhatsApp, cuenta WhatsApp Business (WABA). Decidir la vía de onboarding de Coexistence: Embedded Signup con la opción de vinculación de la app Business, o un BSP. Confirmar si una empresa con su propia app necesita ser Tech Provider para esa vía.
- [ ] **Step 3: Plantillas (categoría Utility, idioma `es`).** Enviarlas a aprobación:
  - `pedido_recibido`: «Hola {{1}}, recibimos tu pedido #{{2}} por {{3}}. Te avisaremos por aquí cuando avance. — Hondusport»
  - `pedido_estado`: «Hola {{1}}, tu pedido #{{2}} ahora está: {{3}}. — Hondusport»
- [ ] **Step 4: Webhook.** Registrar la URL `https://<dominio>/api/whatsapp/webhook`, suscribir los campos `messages`, `smb_message_echoes`, `history` y `smb_app_state_sync`, y fijar `WHATSAPP_VERIFY_TOKEN`. Verificar los nombres exactos de campos y la forma del payload contra la documentación vigente de Meta.
- [ ] **Step 5: Variables de entorno** en Vercel (preview y producción) según Global Constraints.

---

### Task 1: Migración de base de datos

**Files:**
- Create: `supabase/migrations/2026-11-30-whatsapp.sql`
- Create: `supabase/smoke-whatsapp.sql`
- Modify: `supabase/schema.sql` (reflejar tablas y claves nuevas, como hacen las demás migraciones)

**Interfaces:**
- Produces: tabla `whatsapp_mensajes(id uuid pk, wamid text unique, direccion text check in ('entrante','saliente','eco'), telefono text not null, tipo text, cuerpo text, plantilla text, estado text check in ('recibido','enviado','entregado','leido','fallido'), error text, pedido_id uuid references pedidos(id) on delete set null, created_at timestamptz default now())`; tabla `whatsapp_consentimientos(telefono text primary key, pedido_id uuid references pedidos(id) on delete set null, aceptado_at timestamptz default now())`; claves `configuracion`: `whatsapp_api_activo = '0'`.
- RLS activado en ambas tablas: `select` solo para `authenticated` (admin); sin políticas de escritura (solo service role).

- [ ] **Step 1: Escribir `smoke-whatsapp.sql`** con las comprobaciones: insertar dos filas con el mismo `wamid` falla por unicidad; dos filas con `wamid` nulo son válidas; `direccion = 'otro'` falla el check; como rol `anon`, `select` en ambas tablas devuelve 0 filas.
- [ ] **Step 2: Escribir la migración** con las dos tablas, índice en `whatsapp_mensajes(telefono, created_at desc)` e índice en `pedido_id`, RLS y el `insert … on conflict do nothing` de la clave de configuración.
- [ ] **Step 3: Aplicar** migración y smoke en el SQL Editor de un proyecto Supabase de prueba. Esperado: todas las comprobaciones del smoke dan el resultado descrito en el Step 1.
- [ ] **Step 4: Commit** `feat(whatsapp): tablas de mensajes y consentimientos`.

---

### Task 2: Teléfono, plantillas y decisión de envío (lógica pura)

**Files:**
- Create: `lib/whatsapp/telefono.ts`, `lib/whatsapp/plantillas.ts`, `lib/whatsapp/decision.ts`
- Test: `lib/whatsapp/tests/telefono.test.ts`, `plantillas.test.ts`, `decision.test.ts`

**Interfaces:**
- Produces:
  - `normalizarTelefonoHN(raw: string): string | null` — devuelve `'504XXXXXXXX'` o `null`.
  - `interface PlantillaPayload { name: string; language: { code: 'es' }; components: { type: 'body'; parameters: { type: 'text'; text: string }[] }[] }`
  - `plantillaPedidoRecibido(p: { nombre: string; numero: number; total: number }): PlantillaPayload`
  - `plantillaPedidoEstado(p: { nombre: string; numero: number; estado: EstadoPedido }): PlantillaPayload | null` — `null` para `'recibido'`.
  - `debeNotificar(i: { activo: boolean; consentimiento: boolean; telefonoE164: string | null; estadoAnterior: EstadoPedido | null; estadoNuevo: EstadoPedido }): boolean`
  - `numeroWaMe(config: Record<string, string | undefined>): string` — `''` si `whatsapp_api_activo === '1'`, si no `whatsapp_principal ?? ''`.
- Consumes: `EstadoPedido` de `@/types`, `formatPrice` de `lib/store/format`.

- [ ] **Step 1: Tests de `normalizarTelefonoHN`:** `'9999-9999'`, `'+504 9999 9999'`, `'(504)99999999'`, `'99999999'`, `'50499999999'` → `'50499999999'`; `'2234-5678'` (fijo), `'9999999'`, `'abc'`, `''`, `'+52 55 1234 5678'`, `'5049999999'` (9 dígitos) → `null`.
- [ ] **Step 2: Tests de plantillas:** `plantillaPedidoRecibido({nombre:'Ana', numero:42, total:1250})` produce `name: 'pedido_recibido'` y parámetros `['Ana','42', formatPrice(1250)]`; `plantillaPedidoEstado` con `'enviado'` produce `name: 'pedido_estado'` y el texto de estado en español (`preparando`→«en preparación», `enviado`→«enviado», `entregado`→«entregado», `cancelado`→«cancelado»); con `'recibido'` devuelve `null`.
- [ ] **Step 3: Tests de `debeNotificar`:** verdadero en el caso feliz; falso si `activo` es falso, si no hay consentimiento, si `telefonoE164` es `null`, si `estadoAnterior === estadoNuevo`, o si `estadoNuevo === 'recibido'` con `estadoAnterior` no nulo. Verdadero para creación (`estadoAnterior: null`, `estadoNuevo: 'recibido'`). Tests de `numeroWaMe` con la bandera `'1'`, `'0'` y ausente.
- [ ] **Step 4: Ejecutar** `npx vitest run lib/whatsapp` — esperado: FAIL (módulos inexistentes).
- [ ] **Step 5: Implementar** los tres módulos con las firmas de Interfaces. `normalizarTelefonoHN`: quitar todo lo no numérico, quitar prefijo `504` si deja 8 dígitos, validar `/^[389]\d{7}$/`.
- [ ] **Step 6: Ejecutar** `npx vitest run lib/whatsapp` — esperado: PASS.
- [ ] **Step 7: Commit** `feat(whatsapp): normalizacion de telefono, plantillas y reglas de envio`.

---

### Task 3: Firma y parser del webhook (lógica pura)

**Files:**
- Create: `lib/whatsapp/firma.ts`, `lib/whatsapp/eventos.ts`
- Test: `lib/whatsapp/tests/firma.test.ts`, `eventos.test.ts`, fixtures en `lib/whatsapp/tests/fixtures/` (un JSON por tipo de evento)

**Interfaces:**
- Produces:
  - `verificarFirmaMeta(rawBody: string, header: string | null, appSecret: string): boolean` — header con forma `sha256=<hex>`; comparación en tiempo constante.
  - `type EventoWhatsapp = { tipo: 'entrante' | 'eco'; wamid: string; telefono: string; tipoMensaje: string; cuerpo: string | null; fecha: Date } | { tipo: 'estado'; wamid: string; estado: 'enviado' | 'entregado' | 'leido' | 'fallido'; fecha: Date }`
  - `parsearWebhook(payload: unknown): EventoWhatsapp[]` — nunca lanza; entradas ajenas o malformadas se ignoran.

- [ ] **Step 1: Tests de firma:** firma correcta calculada en el test con `crypto.createHmac('sha256', secret).update(body)` → `true`; cuerpo alterado → `false`; header `null`, vacío o sin prefijo `sha256=` → `false`; secreto distinto → `false`; header de longitud distinta no lanza (devuelve `false`).
- [ ] **Step 2: Fixtures y tests del parser.** Crear fixtures con payloads de ejemplo copiados de la documentación/herramienta de pruebas de Meta para: mensaje entrante de texto, mensaje entrante de imagen (cuerpo `null`), eco de mensaje enviado desde la app (`smb_message_echoes`), actualización de estado `delivered`/`read`/`failed`, evento de campo desconocido, y JSON malformado (`null`, `{}`, `[]`). Afirmar el arreglo de eventos esperado para cada uno, con `telefono` normalizado solo a dígitos.
- [ ] **Step 3: Ejecutar** `npx vitest run lib/whatsapp/tests/firma.test.ts lib/whatsapp/tests/eventos.test.ts` — esperado: FAIL.
- [ ] **Step 4: Implementar** ambos módulos. `verificarFirmaMeta` usa `crypto.timingSafeEqual` tras comprobar longitudes iguales; `parsearWebhook` navega `entry[].changes[].value` y despacha por `field`.
- [ ] **Step 5: Ejecutar** los mismos tests — esperado: PASS.
- [ ] **Step 6: Commit** `feat(whatsapp): verificacion de firma y parser de webhook`.

---

### Task 4: Cliente de la Graph API y cliente admin de Supabase

**Files:**
- Create: `lib/whatsapp/cliente.ts`, `lib/supabase-admin.ts`
- Test: `lib/whatsapp/tests/cliente.test.ts`

**Interfaces:**
- Produces:
  - `interface EnvioResultado { ok: boolean; wamid?: string; error?: string }`
  - `enviarPlantilla(to: string, plantilla: PlantillaPayload, deps?: { fetchImpl?: typeof fetch; phoneNumberId?: string; token?: string; version?: string }): Promise<EnvioResultado>` — nunca lanza; `POST https://graph.facebook.com/{version}/{phoneNumberId}/messages` con `messaging_product: 'whatsapp'`, `to`, `type: 'template'`, `template`.
  - `crearClienteAdmin(): SupabaseClient` en `lib/supabase-admin.ts`, usa `SUPABASE_SERVICE_ROLE_KEY`; lanza si falta la variable.
- Consumes: `PlantillaPayload` (Task 2).

- [ ] **Step 1: Tests de `enviarPlantilla`** con `fetchImpl` simulado: respuesta 200 `{ messages: [{ id: 'wamid.X' }] }` → `{ ok: true, wamid: 'wamid.X' }` y el cuerpo enviado contiene `type: 'template'` y el `to` dado; respuesta 401 con `{ error: { message: 'Invalid token' } }` → `{ ok: false, error: 'Invalid token' }`; `fetchImpl` que lanza (red) → `{ ok: false, error }` sin propagar; respuesta 200 sin `messages` → `ok: false`; sin token configurado → `ok: false` sin llamar a `fetch`.
- [ ] **Step 2: Ejecutar** `npx vitest run lib/whatsapp/tests/cliente.test.ts` — esperado: FAIL.
- [ ] **Step 3: Implementar** `enviarPlantilla` (timeout de 8 s con `AbortSignal.timeout`) y `lib/supabase-admin.ts` (`@supabase/supabase-js` `createClient` con service role, `auth: { persistSession: false }`).
- [ ] **Step 4: Ejecutar** el test — esperado: PASS; `npx tsc --noEmit` sin errores.
- [ ] **Step 5: Commit** `feat(whatsapp): cliente de la Graph API y cliente admin de Supabase`.

---

### Task 5: Webhook (núcleo testeable + ruta)

**Files:**
- Create: `lib/whatsapp/webhook.ts`, `app/api/whatsapp/webhook/route.ts`
- Test: `lib/whatsapp/tests/webhook.test.ts`

**Interfaces:**
- Produces:
  - `interface DepsWebhook { appSecret: string; guardarMensaje(e: Extract<EventoWhatsapp, { tipo: 'entrante' | 'eco' }>): Promise<void>; actualizarEstado(e: Extract<EventoWhatsapp, { tipo: 'estado' }>): Promise<void> }`
  - `procesarWebhook(rawBody: string, signature: string | null, deps: DepsWebhook): Promise<{ status: 200 | 400 | 401 }>`
  - `verificarSuscripcion(params: URLSearchParams, verifyToken: string): { status: 200; body: string } | { status: 403 }` — responde con `hub.challenge` solo si `hub.mode === 'subscribe'` y el token coincide.
- Consumes: `verificarFirmaMeta`, `parsearWebhook` (Task 3), `crearClienteAdmin` (Task 4).

- [ ] **Step 1: Tests:** firma inválida → `{status: 401}` y ninguna dependencia llamada; firma válida + JSON inválido → `400`; firma válida + payload con un entrante, un eco y un estado → `200` y cada dependencia llamada con el evento correcto; `guardarMensaje` que lanza → `200` igualmente (Meta no debe reintentar en bucle por un fallo nuestro; el error se registra con `console.error`); `verificarSuscripcion` con token correcto devuelve el challenge, con token incorrecto o modo distinto → `403`.
- [ ] **Step 2: Ejecutar** `npx vitest run lib/whatsapp/tests/webhook.test.ts` — esperado: FAIL.
- [ ] **Step 3: Implementar** `lib/whatsapp/webhook.ts`.
- [ ] **Step 4: Implementar la ruta** `route.ts`: `GET` llama a `verificarSuscripcion`; `POST` lee `await request.text()` (cuerpo crudo, **no** `request.json()`), arma `DepsWebhook` con el cliente admin — `guardarMensaje` hace `upsert` en `whatsapp_mensajes` con `onConflict: 'wamid'` (entrante → `estado: 'recibido'`; eco → `direccion: 'eco'`, `estado: 'enviado'`); `actualizarEstado` hace `update … where wamid = e.wamid` — y devuelve el `status` de `procesarWebhook`. El `matcher` de `middleware.ts` ya excluye `/api`, no hay que tocarlo.
- [ ] **Step 5: Ejecutar** el test y `npx tsc --noEmit` — esperado: PASS / sin errores.
- [ ] **Step 6: Verificación manual** con la herramienta de pruebas de webhook de Meta en un despliegue preview: el GET de verificación responde 200 y un evento de prueba crea una fila en `whatsapp_mensajes`; reenviarlo no crea una segunda.
- [ ] **Step 7: Commit** `feat(whatsapp): webhook de mensajes, ecos y estados`.

---

### Task 6: Notificar al crear el pedido (con consentimiento en el checkout)

**Files:**
- Create: `lib/whatsapp/notificar.ts` (parte `notificarPedidoCreado`)
- Modify: `app/(store)/checkout/actions.ts` (schema y llamada tras la RPC), `components/store/CheckoutModal.tsx` (casilla y valor enviado; la apertura de `wa.me` en las líneas 224–238 queda condicionada), `components/store/ProductPageShell.tsx:85` y `app/(store)/StoreClient.tsx:236` (usar `numeroWaMe(config)`)
- Test: añadir a `lib/whatsapp/tests/decision.test.ts` si se agrega lógica nueva; el cableado se verifica manualmente (los Server Actions no tienen tests por convención)

**Interfaces:**
- Produces: `notificarPedidoCreado(input: { pedidoId: string; whatsappOptin: boolean }): Promise<void>` — nunca lanza. Pasos: leer `configuracion` (`whatsapp_api_activo`); leer el pedido (`nombre_cliente`, `telefono`, `numero`, `total`) con el cliente admin; si `whatsappOptin`, `upsert` en `whatsapp_consentimientos`; calcular `debeNotificar`; construir `plantillaPedidoRecibido`; `enviarPlantilla`; insertar en `whatsapp_mensajes` (`direccion: 'saliente'`, `plantilla`, `pedido_id`, `estado: 'enviado'` con `wamid`, o `'fallido'` con `error`).
- `crearPedidoSchema` gana `whatsappOptin: z.boolean().optional().default(false)`.
- Consumes: Tasks 2, 4.

- [ ] **Step 1: Implementar `notificarPedidoCreado`** con envoltorio `try/catch` total que solo hace `console.error`.
- [ ] **Step 2: En `crearPedido`,** tras la RPC exitosa: `after(() => notificarPedidoCreado({ pedidoId: data.id, whatsappOptin }))` con `after` de `next/server`. La respuesta `{ pedidoId, numero }` no cambia.
- [ ] **Step 3: En `CheckoutModal`,** añadir una casilla sin marcar por defecto: «Quiero recibir actualizaciones de mi pedido por WhatsApp», enviar su valor como `whatsappOptin`, y mostrarla solo cuando el número de `wa.me` esté vacío por bandera activa (es decir, cuando la API está activa). Con la API activa el modal ya no abre `wa.me`; con la API apagada se comporta como hoy.
- [ ] **Step 4: Verificación** `npm test`, `npx tsc --noEmit`, `npm run lint` — esperado: sin errores.
- [ ] **Step 5: Verificación manual con la bandera en `'1'` y un número de prueba:** pedido con la casilla marcada → llega la plantilla y hay fila `enviado` en `whatsapp_mensajes` y fila en `whatsapp_consentimientos`; sin marcar → no llega nada y el pedido se crea; con token inválido a propósito → el pedido se crea y la fila queda `fallido` con el error.
- [ ] **Step 6: Commit** `feat(whatsapp): confirmacion de pedido por WhatsApp con consentimiento`.

---

### Task 7: Notificar cambios de estado del pedido

**Files:**
- Modify: `lib/whatsapp/notificar.ts` (añadir `notificarCambioEstado`), `app/admin/pedidos/actions.ts`

**Interfaces:**
- Produces: `notificarCambioEstado(input: { pedidoId: string; estadoAnterior: EstadoPedido; estadoNuevo: EstadoPedido }): Promise<void>` — nunca lanza; misma secuencia que en Task 6 pero leyendo el consentimiento existente (por teléfono normalizado) y usando `plantillaPedidoEstado`.
- Consumes: `debeNotificar`, `plantillaPedidoEstado` (Task 2), `enviarPlantilla` (Task 4).

- [ ] **Step 1: En `cambiarEstado`,** leer el estado actual del pedido antes de llamar a la RPC; tras éxito, `after(() => notificarCambioEstado({ pedidoId: id, estadoAnterior, estadoNuevo: estado }))`. El resultado `ActionResult` no cambia.
- [ ] **Step 2: Implementar `notificarCambioEstado`.** Un pedido ya cancelado que se vuelve a marcar `cancelado` no genera mensaje (lo cubre `debeNotificar`, ya testeado en Task 2).
- [ ] **Step 3: Verificación** `npm test`, `npx tsc --noEmit`.
- [ ] **Step 4: Verificación manual:** `recibido → enviado` con consentimiento envía; repetir `enviado` no envía; pedido sin consentimiento no envía; el cambio de estado y el ajuste de stock de la RPC funcionan igual aunque la API falle.
- [ ] **Step 5: Commit** `feat(whatsapp): aviso de cambios de estado de pedido`.

---

### Task 8: Bandera de activación, documentación y salida a producción

**Files:**
- Modify: `app/admin/configuracion/ConfigClient.tsx` (junto al campo «WhatsApp principal», ~línea 215), `CLAUDE.md`, `README.md`

- [ ] **Step 1: Añadir en Configuración** un interruptor «Notificaciones por WhatsApp (API)» ligado a la clave `whatsapp_api_activo` (`'1'`/`'0'`) con el mismo patrón que los demás ajustes (`set(...)`, `toConfigMap`), con texto de ayuda que indique que requiere la integración con Meta completada.
- [ ] **Step 2: Actualizar `CLAUDE.md`:** corregir el párrafo de `SUPABASE_SERVICE_ROLE_KEY` (ahora la usan `lib/supabase-admin.ts` para el webhook y las notificaciones, solo en servidor); añadir una viñeta de convención: «WhatsApp: lógica pura en `lib/whatsapp/`, plantillas aprobadas por Meta, solo con consentimiento; la bandera `whatsapp_api_activo` apaga todo».
- [ ] **Step 3: Actualizar `README.md`** con las variables de entorno, la URL del webhook y los nombres de las plantillas.
- [ ] **Step 4: Verificación final** `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run build` — esperado: todo en verde.
- [ ] **Step 5: Salida por etapas:** preview con número de prueba → producción con la bandera en `'0'` → encender la bandera con pedidos reales y revisar `whatsapp_mensajes` durante una semana (tasa de `fallido`, entregas).
- [ ] **Step 6: Commit** `feat(whatsapp): bandera de activacion y documentacion`.

---

## Fuera de alcance (a propósito)

- Bandeja de conversaciones en `/admin` (el equipo sigue respondiendo desde la app; los mensajes quedan registrados para una fase posterior).
- Envío de texto libre desde Hondusport, difusiones, carrito abandonado, bots.
- Cola de reintentos de envíos fallidos (por ahora quedan registrados como `fallido`).

## Self-review

- **Cobertura:** confirmación de pedido (Task 6), cambios de estado (7), registro de entrantes, ecos y estados (3, 5), consentimiento (1, 6), bandera y rollout (8), requisito de Honduras y plantillas (0). Sin huecos contra el objetivo.
- **Consistencia de tipos:** `PlantillaPayload`, `EventoWhatsapp`, `EnvioResultado`, `debeNotificar` y `numeroWaMe` se definen en Tasks 2–4 y se consumen con los mismos nombres en 5–7.
- **Riesgo conocido:** la forma exacta del payload de ecos (`smb_message_echoes`) y los nombres de campos del webhook hay que contrastarlos con la documentación vigente de Meta al implementar la Task 3 (por eso los fixtures salen de la herramienta de pruebas de Meta, no de este plan).
