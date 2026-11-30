-- WhatsApp: consentimiento POR PEDIDO (aditiva). Aplicar en el SQL Editor DESPUÉS de
-- migrations/2026-11-30-whatsapp.sql y antes de encender `whatsapp_api_activo`.
--
-- Antes: una fila por teléfono (PK telefono), sobrescrita en cada pedido y sin revocación.
-- Ahora: una fila por pedido que marcó la casilla (evidencia que no se sobrescribe);
-- los avisos de estado exigen una fila de ESE pedido con revocado_at nulo; un «baja»
-- por WhatsApp revoca todas las filas del teléfono. Idempotente: se puede re-ejecutar.
-- RLS no cambia (lectura solo admin autenticado; escribe el service role).

-- 1) Quitar la PK sobre telefono (solo si sigue siendo la PK).
do $$
begin
  if exists (
    select 1
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
    where c.conrelid = 'public.whatsapp_consentimientos'::regclass
      and c.contype = 'p'
      and a.attname = 'telefono'
  ) then
    execute (
      select format('alter table whatsapp_consentimientos drop constraint %I', conname)
      from pg_constraint
      where conrelid = 'public.whatsapp_consentimientos'::regclass and contype = 'p'
    );
  end if;
end $$;

alter table whatsapp_consentimientos alter column telefono set not null;

-- 2) Nueva PK id (las filas existentes reciben un uuid por el default).
alter table whatsapp_consentimientos add column if not exists id uuid default gen_random_uuid();
update whatsapp_consentimientos set id = gen_random_uuid() where id is null;
alter table whatsapp_consentimientos alter column id set not null;
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.whatsapp_consentimientos'::regclass and contype = 'p'
  ) then
    alter table whatsapp_consentimientos add constraint whatsapp_consentimientos_pkey primary key (id);
  end if;
end $$;

-- 3) Revocación (null = vigente).
alter table whatsapp_consentimientos add column if not exists revocado_at timestamptz;

-- 4) Un consentimiento por pedido; búsqueda por teléfono para revocar.
create unique index if not exists whatsapp_consentimientos_pedido_uidx
  on whatsapp_consentimientos (pedido_id) where pedido_id is not null;
create index if not exists whatsapp_consentimientos_telefono_idx
  on whatsapp_consentimientos (telefono);
-- El índice no único anterior queda cubierto por el único parcial.
drop index if exists whatsapp_consentimientos_pedido_idx;
