"""
Passo 2 da troca de conta do Google Drive: copia os arquivos da conta antiga para a nova.

    python copia_drive.py            só confere: conta os arquivos e testa o link público (não copia)
    python copia_drive.py --copiar   copia de verdade (pode rodar de novo: pula o que já foi)

A conta antiga (.env) só é LIDA. O banco de dados e o sistema no ar NÃO são alterados.
A lista "id antigo -> id novo" fica em copia_drive_mapa.json (usada na hora da troca).
"""
import io
import json
import os

import sys
import tempfile

from dotenv import dotenv_values, load_dotenv

load_dotenv()

from google.oauth2.credentials import Credentials
from googleapiclient.discovery import build
from googleapiclient.http import MediaFileUpload, MediaIoBaseDownload, MediaIoBaseUpload

from lib.drive_client import get_or_create_subfolder
from lib.supabase_client import get_client

PASTA = "application/vnd.google-apps.folder"
MAPA = "copia_drive_mapa.json"


def servico(env):
    cred = Credentials(
        token=None,
        refresh_token=env["GOOGLE_OAUTH_REFRESH_TOKEN"],
        client_id=env["GOOGLE_OAUTH_CLIENT_ID"],
        client_secret=env["GOOGLE_OAUTH_CLIENT_SECRET"],
        token_uri="https://oauth2.googleapis.com/token",
    )
    return build("drive", "v3", credentials=cred, cache_discovery=False)


def filhos(drive, pasta_id):
    pagina = None
    while True:
        r = drive.files().list(
            q=f"'{pasta_id}' in parents and trashed = false",
            fields="nextPageToken, files(id, name, mimeType, size, permissionIds, appProperties)",
            pageSize=1000, pageToken=pagina, supportsAllDrives=True, includeItemsFromAllDrives=True,
        ).execute(num_retries=3)
        yield from r.get("files", [])
        pagina = r.get("nextPageToken")
        if not pagina:
            return


def arvore(drive, pasta_id, caminho=()):
    for item in filhos(drive, pasta_id):
        yield caminho, item
        if item["mimeType"] == PASTA:
            yield from arvore(drive, item["id"], caminho + (item["name"],))


def testar_link_publico(novo, raiz_nova):
    media = MediaIoBaseUpload(io.BytesIO(b"teste"), mimetype="text/plain")
    f = novo.files().create(body={"name": "teste-link.txt", "parents": [raiz_nova]}, media_body=media, fields="id").execute()
    try:
        novo.permissions().create(fileId=f["id"], body={"role": "reader", "type": "anyone"}).execute()
        return True
    except Exception as e:  # noqa: BLE001
        print("  motivo:", str(e)[:200])
        return False
    finally:
        novo.files().delete(fileId=f["id"]).execute()  # apaga só o arquivo de teste que acabou de ser criado


def ids_usados_no_banco():
    colunas = [
        ("documentos", "drive_file_id"), ("adesoes", "termo_assinado_drive_id"), ("compromissos", "pdf_drive_id"),
        ("assinatura_pedidos", "pdf_drive_id"), ("comunicados", "anexo_drive_id"), ("municipios_extra", "drive_folder_id"),
    ]
    db = get_client()
    usados = {}
    for tabela, coluna in colunas:
        inicio = 0
        try:
            while True:
                linhas = db.table(tabela).select(coluna).range(inicio, inicio + 999).execute().data or []
                for linha in linhas:
                    valor = linha.get(coluna)
                    if valor and not str(valor).startswith("teste:"):
                        usados[valor] = f"{tabela}.{coluna}"
                if len(linhas) < 1000:
                    break
                inicio += 1000
        except Exception as e:  # noqa: BLE001
            print(f"  (não consegui ler {tabela}.{coluna}: {str(e)[:120]})")
    return usados


def copiar_arquivo(antigo, novo, item, destino):
    with tempfile.TemporaryDirectory() as tmp:
        local = os.path.join(tmp, "arquivo")
        with open(local, "wb") as saida:
            baixar = MediaIoBaseDownload(saida, antigo.files().get_media(fileId=item["id"]), chunksize=8 * 1024 * 1024)
            pronto = False
            while not pronto:
                _, pronto = baixar.next_chunk(num_retries=3)
        media = MediaFileUpload(local, mimetype=item["mimeType"], resumable=os.path.getsize(local) > 0)
        corpo = {"name": item["name"], "parents": [destino], "appProperties": {"origem": item["id"]}}
        criado = novo.files().create(body=corpo, media_body=media, fields="id").execute(num_retries=3)
        media.stream().close()
    return criado["id"]


def main():
    copiar = "--copiar" in sys.argv
    env_novo = dotenv_values(".env.drive_novo")
    antigo, novo = servico(os.environ), servico(env_novo)
    raiz_antiga, raiz_nova = os.environ["DRIVE_ROOT_FOLDER_ID"], env_novo["DRIVE_ROOT_FOLDER_ID"]

    if raiz_antiga == raiz_nova:
        raise SystemExit("O .env já aponta para a conta nova: não há o que copiar.")

    print("Lendo a pasta da conta antiga (pode demorar)...")
    itens = list(arvore(antigo, raiz_antiga))
    arquivos = [(c, i) for c, i in itens if i["mimeType"] != PASTA]
    total_mb = sum(int(i.get("size", 0)) for _, i in arquivos) / 1024 / 1024
    print(f"\nPastas: {len(itens) - len(arquivos)}   Arquivos: {len(arquivos)}   Tamanho: {total_mb:.0f} MB")

    na_arvore = {i["id"] for _, i in itens}
    fora = {k: v for k, v in ids_usados_no_banco().items() if k not in na_arvore}
    print(f"Arquivos citados no banco que estão FORA dessa pasta: {len(fora)}")
    for file_id, onde in list(fora.items())[:20]:
        print(f"  {onde}: {file_id}")

    print("\nTestando link público na conta nova...")
    print("Link público:", "LIBERADO" if testar_link_publico(novo, raiz_nova) else "BLOQUEADO (falar com a TI antes de copiar)")

    if not copiar:
        print("\n=== CONFERÊNCIA PRONTA (nada foi copiado) ===")
        return

    ja = {i["appProperties"]["origem"]: i["id"] for _, i in arvore(novo, raiz_nova)
          if i.get("appProperties", {}).get("origem")}
    mapa = {raiz_antiga: raiz_nova}
    pastas = {(): raiz_nova}
    falhas, sem_link, n = [], [], 0
    for caminho, item in itens:
        try:
            destino = pastas[caminho]
            if item["mimeType"] == PASTA:
                nova_pasta = get_or_create_subfolder(novo, destino, item["name"])
                pastas[caminho + (item["name"],)] = nova_pasta
                mapa[item["id"]] = nova_pasta
                continue
            n += 1
            print(f"[{n}/{len(arquivos)}] {'/'.join(caminho)}/{item['name']}")
            novo_id = ja.get(item["id"]) or copiar_arquivo(antigo, novo, item, destino)
            mapa[item["id"]] = novo_id
            if "anyoneWithLink" in item.get("permissionIds", []):
                try:
                    novo.permissions().create(fileId=novo_id, body={"role": "reader", "type": "anyone"}).execute(num_retries=3)
                except Exception:  # noqa: BLE001
                    sem_link.append(item["name"])
            with open(MAPA, "w", encoding="utf-8") as f:
                json.dump(mapa, f, indent=1)
        except Exception as e:  # noqa: BLE001
            falhas.append(f"{'/'.join(caminho)}/{item['name']}: {str(e)[:150]}")
    with open(MAPA, "w", encoding="utf-8") as f:
        json.dump(mapa, f, indent=1)
    print(f"\nFalhas: {len(falhas)}   Sem link público: {len(sem_link)}")
    for linha in falhas:
        print("  ", linha)
    print("=== CÓPIA TERMINADA ===" if not falhas else "=== TERMINOU COM FALHAS: rode de novo ===")


if __name__ == "__main__":
    main()
