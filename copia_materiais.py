"""
Passa os vídeos do projeto e os materiais pedagógicos para o Drive NOVO e atualiza os links no código.

    python copia_materiais.py

Baixa cada arquivo pelo link público (a conta antiga não é alterada), sobe na conta do .env
(pasta "Material do Projeto") e troca o endereço nos 3 arquivos do código. Pode rodar de novo.
"""
import os
import re
import tempfile
import urllib.parse

import httpx
from dotenv import dotenv_values, load_dotenv

load_dotenv()

from google.oauth2.credentials import Credentials
from googleapiclient.discovery import build
from googleapiclient.http import MediaFileUpload, MediaIoBaseDownload

from lib.drive_client import get_drive_service, get_or_create_subfolder, liberar_link_publico

ARQUIVOS = ["app.py", "src/lib/videosProjeto.ts", "src/lib/materialInstrucional.ts"]


def ids_antigos():
    achados = {}  # id -> pasta de destino
    for caminho in ARQUIVOS:
        with open(caminho, encoding="utf-8") as f:
            texto = f.read()
        ids = re.findall(r"drive\.google\.com/file/d/([\w-]{25,})", texto)
        bloco = re.search(r"IDS_VIDEOS_PROJETO = \{(.*?)\}", texto, re.S)
        if bloco:
            ids += re.findall(r'"([\w-]{25,})"', bloco.group(1))
        for i in ids:
            achados.setdefault(i, "Materiais Pedagógicos" if "material" in caminho else "Vídeos do Projeto")
    return achados


def baixar(file_id, destino):
    url = f"https://drive.usercontent.google.com/download?id={file_id}&export=download&confirm=t"
    with httpx.stream("GET", url, follow_redirects=True, timeout=120) as r:
        r.raise_for_status()
        cabecalho = r.headers.get("content-disposition", "")
        if "attachment" not in cabecalho:
            raise RuntimeError("o Google não liberou o download (o arquivo está público?)")
        with open(destino, "wb") as saida:
            for pedaco in r.iter_bytes(1024 * 1024):
                saida.write(pedaco)
        tipo = r.headers.get("content-type", "application/octet-stream").split(";")[0]
    estendido = re.search(r"filename\*=UTF-8''([^;]+)", cabecalho, re.I)
    simples = re.search(r'filename="([^"]*)"', cabecalho)
    if estendido:
        nome = urllib.parse.unquote(estendido.group(1))
    else:
        nome = simples.group(1) if simples else file_id
        try:
            nome = nome.encode("latin-1").decode("utf-8")
        except UnicodeError:
            pass
    return nome, tipo


def baixar_pela_conta_antiga(file_id, destino):
    """Para o que não está liberado por link: tenta com a autorização antiga (.env.conta_antiga)."""
    env = dotenv_values(".env.conta_antiga")
    cred = Credentials(
        token=None, refresh_token=env["GOOGLE_OAUTH_REFRESH_TOKEN"], client_id=env["GOOGLE_OAUTH_CLIENT_ID"],
        client_secret=env["GOOGLE_OAUTH_CLIENT_SECRET"], token_uri="https://oauth2.googleapis.com/token",
    )
    antigo = build("drive", "v3", credentials=cred, cache_discovery=False)
    info = antigo.files().get(fileId=file_id, fields="name, mimeType", supportsAllDrives=True).execute()
    with open(destino, "wb") as saida:
        download = MediaIoBaseDownload(saida, antigo.files().get_media(fileId=file_id), chunksize=8 * 1024 * 1024)
        pronto = False
        while not pronto:
            _, pronto = download.next_chunk(num_retries=3)
    return info["name"], info["mimeType"]


def main():
    service = get_drive_service()
    email = service.about().get(fields="user(emailAddress)").execute()["user"]["emailAddress"]
    print("Conta de destino:", email)
    if email.lower() != "projetovalores@senarce.org.br":
        raise SystemExit("O .env não está apontando para a conta do Projeto Valores.")

    geral = get_or_create_subfolder(service, os.environ["DRIVE_ROOT_FOLDER_ID"], "Material do Projeto")
    ja = service.files().list(
        q="trashed = false and mimeType != 'application/vnd.google-apps.folder'",
        fields="files(id, appProperties)", pageSize=1000,
    ).execute().get("files", [])
    ja = {f["appProperties"]["origem"]: f["id"] for f in ja if f.get("appProperties", {}).get("origem")}

    mapa, falhas, pastas = {}, [], {}
    lista = ids_antigos()
    novos_ids = set(ja.values())
    for n, (antigo, pasta) in enumerate(lista.items(), 1):
        if antigo in novos_ids:  # já é o endereço novo
            continue
        try:
            novo = ja.get(antigo)
            if not novo:
                if pasta not in pastas:
                    pastas[pasta] = get_or_create_subfolder(service, geral, pasta)
                with tempfile.TemporaryDirectory() as tmp:
                    local = os.path.join(tmp, "arquivo")
                    try:
                        nome, tipo = baixar(antigo, local)
                    except Exception:  # noqa: BLE001
                        nome, tipo = baixar_pela_conta_antiga(antigo, local)
                    print(f"[{n}/{len(lista)}] {pasta}/{nome}")
                    media = MediaFileUpload(local, mimetype=tipo, resumable=True)
                    corpo = {"name": nome, "parents": [pastas[pasta]], "appProperties": {"origem": antigo}}
                    novo = service.files().create(body=corpo, media_body=media, fields="id").execute(num_retries=3)["id"]
                    media.stream().close()
            if not liberar_link_publico(novo):
                raise RuntimeError("não consegui liberar o link público")
            mapa[antigo] = novo
        except Exception as e:  # noqa: BLE001
            falhas.append(f"{antigo}: {str(e)[:150]}")

    for caminho in ARQUIVOS:
        with open(caminho, encoding="utf-8", newline="") as f:
            texto = f.read()
        novo_texto = texto
        for antigo, novo in mapa.items():
            novo_texto = novo_texto.replace(antigo, novo)
        if novo_texto != texto:
            with open(caminho, "w", encoding="utf-8", newline="") as f:
                f.write(novo_texto)
            print("Links atualizados em", caminho)

    print(f"\nPassados: {len(mapa)}   Falhas: {len(falhas)}")
    for linha in falhas:
        print("  ", linha)
    print("=== MATERIAIS NO DRIVE NOVO ===" if not falhas else "=== TERMINOU COM FALHAS: me mande as linhas acima ===")


if __name__ == "__main__":
    main()
