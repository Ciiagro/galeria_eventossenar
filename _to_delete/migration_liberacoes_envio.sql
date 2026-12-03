-- ============================================================
-- Liberação de envio fora do prazo
-- Rode UMA VEZ no SQL Editor do Supabase.
--
-- Passou o prazo do Relatório / Lista de Presença, o coordenador não consegue
-- mais enviar. Ele pede a liberação ao Gestor; o Gestor libera (por alguns dias)
-- ou nega. A liberação vale para o município inteiro naquele documento.
-- ============================================================

create table if not exists trab_divulgados.liberacoes_envio (
  id                uuid primary key default gen_random_uuid(),
  municipio_id      integer not null,
  documento         text not null,                       -- nome do documento do projeto (ex.: "Relatório de Formação - 1ª Formação")
  motivo            text,
  status            text not null default 'pendente',    -- pendente | liberado | negado
  pedido_por        uuid,
  pedido_por_nome   text,
  pedido_em         timestamptz not null default now(),
  decidido_por      uuid,
  decidido_por_nome text,
  decidido_em       timestamptz,
  valido_ate        date,                                -- até quando o envio fica liberado
  resposta          text
);

create index if not exists idx_liberacoes_municipio_doc on trab_divulgados.liberacoes_envio(municipio_id, documento);
create index if not exists idx_liberacoes_status on trab_divulgados.liberacoes_envio(status);

-- O backend usa a chave de serviço; ninguém acessa esta tabela direto pelo navegador.
alter table trab_divulgados.liberacoes_envio enable row level security;
