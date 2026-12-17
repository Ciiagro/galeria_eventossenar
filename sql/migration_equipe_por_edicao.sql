-- Municípios da equipe de apoio separados por edição.
-- Cole TUDO no SQL Editor do Supabase (sem selecionar só um trecho) e clique em Run.
--  * guarda os municípios da edição anterior (2026)
--  * deixa a edição ativa (2027) sem municípios para os apoiadores
--  * edição nova começa vazia; ao voltar para uma edição, volta a equipe dela
-- É um comando só: se der erro, nada é alterado. Rodar de novo não apaga o que você marcar depois.
do $mig$
declare primeira_vez boolean; atual record; anterior uuid;
begin
  select not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'trab_divulgados' and p.proname = 'iniciar_historico_equipe'
       and p.prosrc like '%equipe_por_edicao%') into primeira_vez;

  select * into atual from trab_divulgados.ciclos where ativo limit 1;
  if atual.id is null then raise exception 'Nenhuma edição ativa.'; end if;
  select id into anterior from trab_divulgados.ciclos
   where data_inicio < atual.data_inicio order by data_inicio desc limit 1;
  if anterior is null then raise exception 'A edição ativa não tem edição anterior. Ative a de 2027 antes.'; end if;

  create table if not exists trab_divulgados.equipe_historico (
    ciclo_id     uuid   not null references trab_divulgados.ciclos(id) on delete cascade,
    perfil_id    uuid   not null,
    municipio_id bigint not null,
    nome         text,
    papel        text,
    primary key (ciclo_id, perfil_id, municipio_id)
  );
  alter table trab_divulgados.equipe_historico enable row level security;
  grant all on trab_divulgados.equipe_historico to service_role;

  -- guarda a equipe na edição anterior, caso ainda não esteja guardada
  if primeira_vez and not exists (select 1 from trab_divulgados.equipe_historico where ciclo_id = anterior) then
    insert into trab_divulgados.equipe_historico (ciclo_id, perfil_id, municipio_id, nome, papel)
    select anterior, pm.perfil_id, pm.municipio_id, p.nome, p.role
      from trab_divulgados.perfil_municipios pm
      join trab_divulgados.perfis p on p.id = pm.perfil_id;
  end if;

  execute $fn$
create or replace function trab_divulgados.registrar_historico_equipe()
returns trigger language plpgsql security definer set search_path = trab_divulgados, public as $$
declare edicao uuid;
begin
  select id into edicao from ciclos where ativo limit 1;
  if edicao is null then return null; end if;
  if tg_op in ('DELETE', 'UPDATE') then
    delete from equipe_historico
     where ciclo_id = edicao and perfil_id = old.perfil_id and municipio_id = old.municipio_id;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    insert into equipe_historico (ciclo_id, perfil_id, municipio_id, nome, papel)
    select edicao, new.perfil_id, new.municipio_id, p.nome, p.role from perfis p where p.id = new.perfil_id
    on conflict (ciclo_id, perfil_id, municipio_id) do update set nome = excluded.nome, papel = excluded.papel;
  end if;
  return null;
end $$
  $fn$;
  drop trigger if exists historico_equipe on trab_divulgados.perfil_municipios;
  create trigger historico_equipe after insert or update or delete on trab_divulgados.perfil_municipios
    for each row execute function trab_divulgados.registrar_historico_equipe();
  execute $fn$
create or replace function trab_divulgados.iniciar_historico_equipe()
returns trigger language plpgsql security definer set search_path = trab_divulgados, public as $$
declare guardada jsonb;
begin
  -- marca: equipe_por_edicao (usada acima para não esvaziar de novo)
  if not new.ativo then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object('p', h.perfil_id, 'm', h.municipio_id)), '[]'::jsonb)
    into guardada
    from equipe_historico h join perfis p on p.id = h.perfil_id
   where h.ciclo_id = new.id;
  delete from perfil_municipios where true;
  insert into perfil_municipios (perfil_id, municipio_id)
  select (x->>'p')::uuid, (x->>'m')::bigint from jsonb_array_elements(guardada) x;
  return null;
end $$
  $fn$;
  drop trigger if exists historico_equipe_edicao on trab_divulgados.ciclos;
  create trigger historico_equipe_edicao after insert or update of ativo on trab_divulgados.ciclos
    for each row execute function trab_divulgados.iniciar_historico_equipe();

  -- só na primeira vez: 2027 começa sem municípios
  if primeira_vez then
    delete from trab_divulgados.perfil_municipios where true;
  end if;
end $mig$;

notify pgrst, 'reload schema';

-- conferência: quantos municípios cada apoiador tem guardado em cada edição
select c.data_inicio, h.nome, h.papel, count(*) as municipios
  from trab_divulgados.equipe_historico h
  join trab_divulgados.ciclos c on c.id = h.ciclo_id
 group by 1, 2, 3 order by 1, 2;
