-- Anexo no comunicado (opcional): o arquivo fica no Google Drive; aqui só o nome, o tipo e o id do arquivo.
-- Rode uma vez no SQL Editor do Supabase.
alter table trab_divulgados.comunicados add column if not exists anexo_nome text;
alter table trab_divulgados.comunicados add column if not exists anexo_mime text;
alter table trab_divulgados.comunicados add column if not exists anexo_drive_id text;
