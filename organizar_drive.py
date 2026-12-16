"""
Passo 3 da troca de conta: organiza os arquivos já copiados na conta NOVA por escola e ação.
Rodar depois que o copia_drive.py terminar.

    python organizar_drive.py           só mostra como vai ficar (não mexe em nada)
    python organizar_drive.py --mover   move de verdade (pode rodar de novo)

Não altera o banco de dados nem a conta antiga. Termos, compromissos e fotos ficam onde estão.
"""
import json
import os
import sys

from dotenv import dotenv_values, load_dotenv

load_dotenv()

from copia_drive import MAPA, PASTA, filhos, servico
from lib.drive_client import get_or_create_subfolder
from lib.drive_organizar import caminho_do_documento, mover_para
from lib.supabase_client import get_client


def ler(db, tabela, colunas):
    todas, inicio = [], 0
    while True:
        linhas = db.table(tabela).select(colunas).range(inicio, inicio + 999).execute().data or []
        todas += linhas
        if len(linhas) < 1000:
            return todas
        inicio += 1000


def main():
    mover = "--mover" in sys.argv
    env = dotenv_values(".env.drive_novo")
    novo, raiz = servico(env), env["DRIVE_ROOT_FOLDER_ID"]
    db = get_client()
    with open(MAPA, encoding="utf-8") as f:
        mapa = json.load(f)

    municipios = {m["id"]: m["nome"] for m in ler(db, "municipios", "id, nome")}
    por_arquivo = {}
    for doc in ler(db, "documentos", "*"):
        if doc.get("drive_file_id"):
            por_arquivo.setdefault(doc["drive_file_id"], []).append(doc)

    pastas_municipio, faltando, erros = {}, 0, []
    for antigo_id, docs in por_arquivo.items():
        if antigo_id not in mapa:
            faltando += 1
            continue
        doc = dict(docs[0])
        # o mesmo arquivo registrado para várias escolas vale para o município
        escolas = {str(e) for d in docs for e in [d.get("escola_id"), *(d.get("escolas_ids") or [])] if e}
        doc["escolas_ids"] = sorted(escolas)
        nome = municipios.get(doc.get("municipio_id"))
        if not nome:
            continue
        try:
            partes = caminho_do_documento(db, doc)
            print(f"{nome}/{'/'.join(partes)}")
            if mover:
                if nome not in pastas_municipio:
                    pastas_municipio[nome] = get_or_create_subfolder(novo, raiz, nome)
                mover_para(novo, mapa[antigo_id], pastas_municipio[nome], partes)
        except Exception as e:  # noqa: BLE001
            erros.append(f"{nome}: {str(e)[:150]}")

    if mover and not erros:
        # manda para a lixeira as pastas Imagem/Vídeo/PDF que ficaram vazias
        for municipio in [i for i in filhos(novo, raiz) if i["mimeType"] == PASTA]:
            for sub in list(filhos(novo, municipio["id"])):
                if sub["mimeType"] == PASTA and sub["name"] in ("Imagem", "Imagens", "Vídeo", "PDF", "Outros"):
                    if next(filhos(novo, sub["id"]), None) is None:
                        novo.files().update(fileId=sub["id"], body={"trashed": True}).execute()

    print(f"\nArquivos: {len(por_arquivo)}   Ainda não copiados: {faltando}   Erros: {len(erros)}")
    for linha in erros:
        print("  ", linha)
    print("=== ARQUIVOS ORGANIZADOS ===" if mover else "=== SÓ CONFERÊNCIA (nada foi movido) ===")


if __name__ == "__main__":
    main()
