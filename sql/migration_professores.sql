-- Pesquisa de satisfação dos professores (formulário público, sem login). Uma linha por resposta enviada.
-- Rode no SQL Editor do Supabase (projeto do painel). Sem esta tabela o formulário mostra erro ao enviar.
create table if not exists trab_divulgados.avaliacoes_professores (
  id uuid primary key default gen_random_uuid(),
  ciclo_id uuid not null references trab_divulgados.ciclos(id) on delete cascade,
  municipio_id bigint,
  escola_id uuid not null references trab_divulgados.escolas(id) on delete cascade,
  respostas jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists avaliacoes_professores_ciclo_escola on trab_divulgados.avaliacoes_professores (ciclo_id, escola_id);
alter table trab_divulgados.avaliacoes_professores enable row level security;
grant all on trab_divulgados.avaliacoes_professores to service_role;
