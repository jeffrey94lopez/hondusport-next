-- Smoke WhatsApp: ejecutar en el SQL Editor DESPUÉS de aplicar
-- migrations/2026-11-30-whatsapp.sql. Todo corre en una transacción que se
-- revierte (rollback): no deja datos. Cualquier fallo lanza excepción.
begin;

do $$
declare
  v_n integer;
begin
  if to_regclass('public.whatsapp_mensajes') is null then raise exception 'FALLO: falta whatsapp_mensajes'; end if;
  if to_regclass('public.whatsapp_consentimientos') is null then raise exception 'FALLO: falta whatsapp_consentimientos'; end if;
  if not exists (select 1 from configuracion where key = 'whatsapp_api_activo' and value = '0') then
    raise exception 'FALLO: falta config whatsapp_api_activo = 0';
  end if;

  -- 1) wamid duplicado falla por unicidad
  insert into whatsapp_mensajes (wamid, direccion, telefono) values ('wamid.smoke1', 'entrante', '50499999999');
  begin
    insert into whatsapp_mensajes (wamid, direccion, telefono) values ('wamid.smoke1', 'entrante', '50499999999');
    raise exception 'FALLO: wamid duplicado fue aceptado';
  exception when unique_violation then
    null; -- esperado
  end;

  -- 2) dos filas con wamid nulo son válidas
  insert into whatsapp_mensajes (wamid, direccion, telefono) values (null, 'saliente', '50499999999');
  insert into whatsapp_mensajes (wamid, direccion, telefono) values (null, 'eco', '50499999999');

  -- 3) direccion fuera del check falla
  begin
    insert into whatsapp_mensajes (wamid, direccion, telefono) values ('wamid.smoke2', 'otro', '50499999999');
    raise exception 'FALLO: direccion otro fue aceptada';
  exception when check_violation then
    null; -- esperado
  end;

  -- 4) estado fuera del check falla
  begin
    insert into whatsapp_mensajes (wamid, direccion, telefono, estado) values ('wamid.smoke3', 'entrante', '50499999999', 'raro');
    raise exception 'FALLO: estado raro fue aceptado';
  exception when check_violation then
    null; -- esperado
  end;

  insert into whatsapp_consentimientos (telefono) values ('50499999999');

  -- 5) como anon, select en ambas tablas devuelve 0 filas (RLS)
  set local role anon;
  select count(*) into v_n from whatsapp_mensajes;
  if v_n <> 0 then raise exception 'FALLO: anon ve % mensajes', v_n; end if;
  select count(*) into v_n from whatsapp_consentimientos;
  if v_n <> 0 then raise exception 'FALLO: anon ve % consentimientos', v_n; end if;
  reset role;

  raise notice 'Smoke WhatsApp: OK';
end $$;

rollback;
select 'Success: migracion WhatsApp OK' as resultado;
