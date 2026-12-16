"""
Organização das pastas do Drive por escola e ação:

    <Município>/<Escola>/Relatórios/<tipo>/arquivo
    <Município>/<Escola>/Ações Pedagógicas/<ação>/arquivo

Envio que vale para várias escolas (ou sem escola) fica em "Geral do município".
Só muda o arquivo de pasta: o id e o link continuam os mesmos.
"""
from lib.drive_client import get_or_create_subfolder

GERAL = "Geral do município"


def caminho_do_documento(db, doc):
    """Pastas (abaixo do município) onde o arquivo de um registro de `documentos` deve ficar."""
    escolas = {str(i) for i in (doc.get("escolas_ids") or []) if i}
    if doc.get("escola_id"):
        escolas.add(str(doc["escola_id"]))
    escola = GERAL
    if len(escolas) == 1:
        linhas = db.table("escolas").select("nome").eq("id", escolas.pop()).limit(1).execute().data or []
        escola = (linhas[0].get("nome") or "").strip() if linhas else ""
        escola = escola or GERAL

    acao = {}
    if doc.get("acao_pedagogica_id"):
        linhas = db.table("acoes_pedagogicas").select("nome, exige_pdf").eq("id", doc["acao_pedagogica_id"]).limit(1).execute().data or []
        acao = linhas[0] if linhas else {}

    if acao.get("exige_pdf"):
        partes = [escola, "Relatórios", doc.get("subtipo") or "Relatório"]
    else:
        partes = [escola, "Ações Pedagógicas", acao.get("nome") or "Outros"]
    return [p.strip() for p in partes]


def mover_para(service, file_id, pasta_municipio_id, partes):
    """Move o arquivo para <pasta do município>/<partes...>, criando o que faltar."""
    destino = pasta_municipio_id
    for nome in partes:
        destino = get_or_create_subfolder(service, destino, nome)
    atuais = service.files().get(fileId=file_id, fields="parents", supportsAllDrives=True).execute().get("parents", [])
    if atuais == [destino]:
        return False
    service.files().update(
        fileId=file_id, addParents=destino, removeParents=",".join(atuais), fields="id", supportsAllDrives=True
    ).execute()
    return True
