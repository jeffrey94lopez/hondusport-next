-- WhatsApp Cloud API (coexistencia): bitácora de mensajes y consentimientos.
-- Solo el service role escribe (webhook / envíos); el admin autenticado lee.
-- Aplicar en el SQL Editor de Supabase ANTES del push a main.

create table if not exists whatsapp_mensajes (
  id         uuid primary key default gen_random_uuid(),
  wamid      text unique,
  direccion  text not null check (direccion in ('entrante', 'saliente', 'eco')),
  telefono   text not null,
  tipo       text,
  cuerpo     text,
  plantilla  text,
  estado     text check (estado in ('recibido', 'enviado', 'entregado', 'leido', 'fallido')),
  error      text,
  pedido_id  uuid references pedidos(id) on delete set null,
  created_at timestamptz default now()
);

create table if not exists whatsapp_consentimientos (
  telefono    text primary key,
  pedido_id   uuid references pedidos(id) on delete set null,
  aceptado_at timestamptz default now()
);

create index if not exists whatsapp_mensajes_telefono_idx
  on whatsapp_mensajes (telefono, created_at desc);
create index if not exists whatsapp_mensajes_pedido_idx
  on whatsapp_mensajes (pedido_id);
create index if not exists whatsapp_consentimientos_pedido_idx
  on whatsapp_consentimientos (pedido_id);

alter table whatsapp_mensajes enable row level security;
alter table whatsapp_consentimientos enable row level security;

-- Solo lectura para el admin; sin políticas de escritura (service role las salta).
drop policy if exists "admin_select_whatsapp_mensajes" on whatsapp_mensajes;
create policy "admin_select_whatsapp_mensajes" on whatsapp_mensajes
  for select to authenticated using (true);
drop policy if exists "admin_select_whatsapp_consentimientos" on whatsapp_consentimientos;
create policy "admin_select_whatsapp_consentimientos" on whatsapp_consentimientos
  for select to authenticated using (true);

-- Interruptor de la API (apagado por defecto).
insert into configuracion (key, value) values ('whatsapp_api_activo', '0')
on conflict (key) do nothing;
