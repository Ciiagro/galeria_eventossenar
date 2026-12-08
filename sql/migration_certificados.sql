-- Certificado do coordenador: o administrador libera (um registro por coordenador em cada edição).
-- Rode no SQL Editor do Supabase. Sem esta tabela nenhum certificado fica liberado.
create table if not exists trab_divulgados.certificados_liberados (
  ciclo_id uuid not null references trab_divulgados.ciclos(id) on delete cascade,
  coordenador_id uuid not null references auth.users(id) on delete cascade,
  liberado_em timestamptz not null default now(),
  liberado_por uuid,
  primary key (ciclo_id, coordenador_id)
);
alter table trab_divulgados.certificados_liberados enable row level security;
grant all on trab_divulgados.certificados_liberados to service_role;
