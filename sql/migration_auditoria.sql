-- Registro de atividades (auditoria): quem fez o quê, em qual item e quando.
-- Só se inclui; o próprio banco bloqueia alterar ou apagar registros.
create table if not exists trab_divulgados.auditoria (
  id bigserial primary key,
  criado_em timestamptz not null default now(),
  usuario_id uuid,
  usuario_nome text,
  acao text not null,
  entidade text,
  entidade_id text,
  detalhes jsonb,
  ip text
);

create index if not exists idx_auditoria_criado_em on trab_divulgados.auditoria (criado_em desc);
create index if not exists idx_auditoria_usuario on trab_divulgados.auditoria (usuario_id);

create or replace function trab_divulgados.auditoria_somente_inclusao() returns trigger as $$
begin
  raise exception 'O registro de atividades não pode ser alterado nem apagado.';
end;
$$ language plpgsql;

drop trigger if exists trg_auditoria_imutavel on trab_divulgados.auditoria;
create trigger trg_auditoria_imutavel
  before update or delete on trab_divulgados.auditoria
  for each row execute function trab_divulgados.auditoria_somente_inclusao();
