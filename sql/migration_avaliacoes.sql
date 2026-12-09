-- Avaliação do Projeto Valores respondida pelo coordenador (uma por escola em cada edição).
-- Rode no SQL Editor do Supabase. Sem esta tabela a tela de Avaliação mostra erro ao salvar.
create table if not exists trab_divulgados.avaliacoes_coordenador (
  id uuid primary key default gen_random_uuid(),
  ciclo_id uuid not null references trab_divulgados.ciclos(id) on delete cascade,
  coordenador_id uuid not null references auth.users(id) on delete cascade,
  municipio_id bigint,
  escola_id uuid not null references trab_divulgados.escolas(id) on delete cascade,
  respostas jsonb not null default '{}'::jsonb,
  concluida_em timestamptz,            -- vazio = rascunho
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (ciclo_id, coordenador_id, escola_id)
);
alter table trab_divulgados.avaliacoes_coordenador enable row level security;
grant all on trab_divulgados.avaliacoes_coordenador to service_role;
