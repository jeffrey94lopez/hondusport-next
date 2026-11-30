# Hondusport

Tienda e-commerce (ropa y artículos deportivos) para Honduras, construida con
**Next.js 16 (App Router)** y **Supabase**. Incluye una tienda pública y un panel
de administración. El cierre de venta se realiza por **WhatsApp** (no hay pasarela
de pago en línea): el pedido se registra en la base de datos y se genera un mensaje
de WhatsApp con el resumen.

## Stack

| Área | Tecnología |
|------|-----------|
| Framework | Next.js 16.2 (App Router, React 19) |
| Lenguaje | TypeScript |
| Backend / BD | Supabase (Postgres + Auth + Storage) |
| Búsqueda | fuse.js (fuzzy search en cliente) |
| Import de productos | xlsx (carga masiva desde Excel) |
| Validación | zod |
| Tests | Vitest + Testing Library |
| Deploy | Vercel |

## Requisitos

- Node.js 20+
- Un proyecto de Supabase (con la BD del `supabase/schema.sql` aplicada)

## Puesta en marcha

```bash
npm install
npm run dev        # http://localhost:3000
```

### Variables de entorno

Crea un `.env.local` en la raíz con:

```bash
NEXT_PUBLIC_SUPABASE_URL=https://<tu-proyecto>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon key>
SUPABASE_SERVICE_ROLE_KEY=<service role key>   # solo servidor (WhatsApp)

# WhatsApp Cloud API (opcionales mientras la bandera esté apagada)
WHATSAPP_ACCESS_TOKEN=<token de acceso permanente>
WHATSAPP_PHONE_NUMBER_ID=<id del número>
WHATSAPP_APP_SECRET=<app secret de Meta>        # verifica la firma del webhook
WHATSAPP_VERIFY_TOKEN=<token propio para el handshake del webhook>
WHATSAPP_GRAPH_VERSION=v23.0                    # opcional; por defecto v23.0
```

- Las dos `NEXT_PUBLIC_*` se usan en cliente y servidor (tienda + auth admin).
- `SUPABASE_SERVICE_ROLE_KEY` es **secreta** y solo de servidor: la usa únicamente
  `lib/supabase-admin.ts` (webhook y notificaciones de WhatsApp). Nunca la
  expongas al cliente ni a rutas sin auth (salvo el webhook, que se autentica por
  la firma de Meta).
- Las variables `WHATSAPP_*` son secretas y solo de servidor.

### Base de datos

Aplica el esquema y las migraciones en el SQL editor de Supabase (o vía CLI):

```
supabase/schema.sql                              # tablas, RLS, config inicial
supabase/migrations/2026-06-10-add-producto-subcategoria.sql
supabase/migrations/2026-06-11-crear-pedido-rpc.sql   # RPC crear_pedido (checkout)
supabase/migrations/2026-06-12-storage-policies.sql   # políticas de Storage
```

Además, crea en Supabase Storage los buckets **públicos** `productos` y `banners`
(las políticas están en la migración de storage).

### Usuario admin

El panel `/admin` está protegido por `middleware.ts` con **Supabase Auth**
(email + contraseña). Crea un usuario en Authentication → Users en el dashboard de
Supabase; con eso podrás iniciar sesión en `/admin/login`.

## Scripts

```bash
npm run dev      # servidor de desarrollo
npm run build    # build de producción
npm run start    # servir el build
npm run lint     # ESLint
npm test         # Vitest (suite de lógica de negocio)
```

## Estructura

```
app/
  (store)/              Tienda pública (route group)
    page.tsx            Home (SSR) + StoreClient
    producto/[id]/      Detalle de producto
    checkout/actions.ts Server Action: crea el pedido (RPC crear_pedido)
    layout.tsx          Providers: Theme, Cart, Wishlist
  admin/                Panel de administración (protegido por middleware)
    productos/ categorias/ banners/ cupones/ envios/ pedidos/ configuracion/
    login/              Inicio de sesión (Supabase Auth)
  api/inventario/
    plantilla/importar/ Import de plantillas externas (mapeo de columnas)
    import/              Round-trip de inventario vía Excel (.xlsx)
components/
  store/                UI de la tienda (drawers, carrusel, cards, nav…)
  admin/                UI del panel
lib/
  store/                Lógica de negocio pura + tests (carrito, totales, filtros…)
  supabase-client.ts    Cliente de navegador
  supabase-server.ts    Cliente de servidor (cookies/SSR)
types/                  Tipos compartidos (types/index.ts, types/store.ts)
supabase/               schema.sql + migraciones
middleware.ts           Protege /admin con Supabase Auth
```

## Modelo de datos (Supabase)

- **productos** — catálogo. Campos clave: `precio`, `precio_original`, `tallas[]`,
  `imagenes[]`, `categoria_id`, `subcategoria_id`, `personalizable`, `stock`, `activo`.
- **categorias** — polimórfica por `tipo`: `cat` | `subcat` | `talla` | `genero`.
- **pedidos** / **pedido_items** — pedidos y sus líneas. Se crean vía la RPC
  `crear_pedido` (transacción atómica de cabecera + items).
- **envios** — métodos de envío (`delivery` | `pickup`, con costo/descuento).
- **cupones** — códigos de descuento por porcentaje.
- **banners** — banners del hero.
- **configuracion** — clave/valor global (nombre del sitio, colores, WhatsApp,
  envío gratis, redes sociales, modo mantenimiento, etc.).

**RLS:** lectura pública de catálogo/config (solo filas `activo`), inserción
pública de pedidos, y acceso total para usuarios autenticados (admin).

## Flujo de compra

1. El cliente arma el carrito (persistido en `localStorage`).
2. En checkout, el **Server Action** `crearPedido` **vuelve a leer los productos
   de la BD** como frontera de confianza: recalcula precios y totales, y descarta
   cualquier personalización enviada para productos no personalizables.
3. Se registra el pedido con la RPC `crear_pedido` y se genera el mensaje de
   WhatsApp con el resumen.

## Notificaciones por WhatsApp (Cloud API, Coexistence)

Confirmación de pedido y cambios de estado se envían por la Cloud API de Meta,
solo a clientes que marcaron el consentimiento en el checkout. El equipo sigue
respondiendo desde la app de WhatsApp Business (Coexistence). Todo se apaga con la
clave `whatsapp_api_activo` (`'0'`/`'1'`) en Admin → Configuración → Empresa
(«Notificaciones por WhatsApp (API)»). Cada envío y evento queda en
`whatsapp_mensajes` (estados `enviado`, `fallido`, etc.).

**Consentimiento:** se guarda una fila por pedido en `whatsapp_consentimientos`
(teléfono normalizado `504XXXXXXXX`, `pedido_id`); los avisos de estado solo salen si
ESE pedido tiene consentimiento con `revocado_at` nulo. Si el cliente escribe
exactamente «baja», «stop», «detener», «cancelar suscripción» o «no quiero más
mensajes», el webhook revoca todos sus consentimientos vigentes.

**Webhook:** `https://<dominio>/api/whatsapp/webhook` (GET para el handshake con
`WHATSAPP_VERIFY_TOKEN`; POST con firma `X-Hub-Signature-256` verificada con
`WHATSAPP_APP_SECRET`). Campos a suscribir: `messages`, `smb_message_echoes`,
`history`, `smb_app_state_sync` (verificar contra la documentación vigente de Meta).
Los payloads de `history` y `smb_app_state_sync` se suscriben pero, por ahora, el
parser (`lib/whatsapp/eventos.ts`) los ignora.

**Plantillas** (categoría Utility, idioma `es`, aprobadas en Meta):

| Nombre | Cuerpo |
|--------|--------|
| `pedido_recibido` | Hola {{1}}, recibimos tu pedido #{{2}} por {{3}}. Te avisaremos por aquí cuando avance. — Hondusport |
| `pedido_estado` | Hola {{1}}, tu pedido #{{2}} ahora está: {{3}}. — Hondusport |

**Antes de encender la bandera** (si algo falta, los envíos fallan en silencio salvo
por una línea en los logs de Vercel):

- [ ] `SUPABASE_SERVICE_ROLE_KEY` (y `NEXT_PUBLIC_SUPABASE_URL`) configuradas en Vercel
      para **Production y Preview**.
- [ ] Ambas migraciones aplicadas en orden (`2026-11-30-whatsapp.sql` y
      `2026-11-30-whatsapp-consentimiento-por-pedido.sql`) y `supabase/smoke-whatsapp.sql`
      ejecutado con «Smoke WhatsApp: OK».
- [ ] Variables `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`
      y `WHATSAPP_VERIFY_TOKEN` configuradas (y `WHATSAPP_GRAPH_VERSION` si no es la por defecto).
- [ ] Plantillas `pedido_recibido` y `pedido_estado` **aprobadas** en Meta.
- [ ] Webhook verificado en Meta (handshake GET correcto y un evento real registrado).
- [ ] El equipo sabe que, con la bandera encendida, **la tienda deja de recibir el aviso
      por wa.me** del checkout: los pedidos nuevos se vigilan en `/admin/pedidos`.
- [ ] Riesgo residual aceptado: el checkout es público y no verifica el teléfono, así
      que cualquiera puede provocar hasta **5 confirmaciones por teléfono cada 24 h**
      hacia un número ajeno (el nombre va saneado: sin enlaces ni saltos de línea). Si
      alguien pide no recibir más mensajes y no escribió «baja», revócalo a mano en el
      SQL Editor:

      ```sql
      update whatsapp_consentimientos set revocado_at = now() where telefono = '504XXXXXXXX' and revocado_at is null;
      ```

**Salida por etapas:**

1. Preview de Vercel con un número de prueba.
2. Producción con la bandera en `'0'` (variables y webhook configurados).
3. Encender la bandera con pedidos reales y revisar `whatsapp_mensajes` durante una
   semana (tasa de `fallido`, entregas).

**Verificaciones manuales pendientes:**

- Aplicar, en este orden, `supabase/migrations/2026-11-30-whatsapp.sql` y
  `supabase/migrations/2026-11-30-whatsapp-consentimiento-por-pedido.sql`, y correr
  `supabase/smoke-whatsapp.sql`.
- Probar el webhook con la herramienta de pruebas de Meta en un preview: challenge GET,
  un evento → una fila, reenvío → sigue una fila, firma inválida → 401. Confirmar la
  forma real del payload de `smb_message_echoes` (los fixtures de `lib/whatsapp/tests`
  no están verificados).
- Checkout con credenciales: con consentimiento llega la plantilla y hay fila `enviado`;
  sin consentimiento no se envía nada; con token inválido el pedido se crea igual y
  queda fila `fallido`.
- Cambio de estado de un pedido: llega `pedido_estado`.
- Confirmar la disponibilidad de Coexistence en Honduras.

## Tests

La lógica de negocio de `lib/store` (carrito, totales, cupones, envío gratis,
filtros, búsqueda, tallas, personalización) está cubierta con Vitest:

```bash
npm test
```

> No hay tests E2E/integración todavía: los Server Actions y la UI se validan
> manualmente.

## Deploy

Configurado para **Vercel** (`vercel.json`, framework Next.js). Define las tres
variables de entorno en el proyecto de Vercel antes de desplegar.
