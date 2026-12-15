-- Lista de frequência das 4 formações (professores + presença).
-- Rode no SQL Editor do Supabase. Só CRIA tabelas novas; não altera nem apaga nada que já existe.

create table if not exists trab_divulgados.frequencia_professores (
  id uuid primary key default gen_random_uuid(),
  ciclo_id uuid not null references trab_divulgados.ciclos(id) on delete cascade,
  municipio_id bigint not null,
  escola_id uuid not null references trab_divulgados.escolas(id),
  nome text not null,
  cpf text not null,
  email text,
  contato text,
  created_at timestamptz not null default now(),
  unique (ciclo_id, municipio_id, cpf)
);

-- Data e instrutor de cada formação, por município
create table if not exists trab_divulgados.frequencia_formacoes (
  ciclo_id uuid not null references trab_divulgados.ciclos(id) on delete cascade,
  municipio_id bigint not null,
  formacao smallint not null check (formacao between 1 and 4),
  data date,
  instrutor text,
  primary key (ciclo_id, municipio_id, formacao)
);

-- Uma linha = o professor esteve presente naquela formação
create table if not exists trab_divulgados.frequencia_presencas (
  professor_id uuid not null references trab_divulgados.frequencia_professores(id) on delete cascade,
  formacao smallint not null check (formacao between 1 and 4),
  marcado_em timestamptz not null default now(),
  primary key (professor_id, formacao)
);

alter table trab_divulgados.frequencia_professores enable row level security;
alter table trab_divulgados.frequencia_formacoes enable row level security;
alter table trab_divulgados.frequencia_presencas enable row level security;
grant all on trab_divulgados.frequencia_professores, trab_divulgados.frequencia_formacoes, trab_divulgados.frequencia_presencas to service_role;
