"""
Passo 1 da troca de conta do Google Drive: autoriza projetovalores@senarce.org.br.

    python conectar_drive_novo.py

Abre o navegador para entrar na conta, cria a pasta principal nela e guarda a autorização em
.env.drive_novo (arquivo secreto, fora do git). NÃO altera o .env nem o sistema que está no ar.
"""
import glob
import json
import os
import secrets
import urllib.parse
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, HTTPServer

from dotenv import load_dotenv

load_dotenv()

CONTA = "projetovalores@senarce.org.br"
NOME_PASTA = "Projeto Valores - Sistema"
ESCOPO = "https://www.googleapis.com/auth/drive.file"
PORTA = 8765
VOLTA = f"http://localhost:{PORTA}/"


def autorizar(client_id, client_secret):
    estado = secrets.token_urlsafe(16)
    recebido = {}

    class Retorno(BaseHTTPRequestHandler):
        def do_GET(self):
            q = dict(urllib.parse.parse_qsl(urllib.parse.urlparse(self.path).query))
            if q.get("state") == estado:
                recebido.update(q)
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            self.wfile.write("<h2>Pronto. Volte ao terminal.</h2>".encode("utf-8"))

        def log_message(self, *args):
            pass

    url = "https://accounts.google.com/o/oauth2/v2/auth?" + urllib.parse.urlencode({
        "client_id": client_id, "redirect_uri": VOLTA, "response_type": "code", "scope": ESCOPO,
        "access_type": "offline", "prompt": "consent select_account", "login_hint": CONTA, "state": estado,
    })
    servidor = HTTPServer(("localhost", PORTA), Retorno)
    print(f"\nEntre com {CONTA}. Se o navegador não abrir, copie este endereço:\n\n{url}\n")
    webbrowser.open(url)
    while not recebido:
        servidor.handle_request()
    servidor.server_close()
    if "code" not in recebido:
        raise SystemExit("Autorização não concluída: " + recebido.get("error", "sem código"))
    dados = urllib.parse.urlencode({
        "code": recebido["code"], "client_id": client_id, "client_secret": client_secret,
        "redirect_uri": VOLTA, "grant_type": "authorization_code",
    }).encode()
    with urllib.request.urlopen("https://oauth2.googleapis.com/token", data=dados) as r:
        token = json.load(r).get("refresh_token")
    if not token:
        raise SystemExit("O Google não devolveu a autorização permanente. Rode de novo.")
    return token


def main():
    # se houver um client_secret_*.json baixado do Google Cloud (acesso novo), usa ele
    arquivos = glob.glob("client_secret*.json")
    if len(arquivos) > 1:
        raise SystemExit("Há mais de um client_secret*.json na pasta. Deixe só o novo.")
    if arquivos:
        with open(arquivos[0], encoding="utf-8") as f:
            dados = json.load(f)
        if "installed" not in dados:
            raise SystemExit("O ID do cliente precisa ser do tipo 'App para computador'.")
        client_id, client_secret = dados["installed"]["client_id"], dados["installed"]["client_secret"]
        os.environ["GOOGLE_OAUTH_CLIENT_ID"], os.environ["GOOGLE_OAUTH_CLIENT_SECRET"] = client_id, client_secret
        print("Usando o acesso novo:", arquivos[0])
    else:
        client_id = os.environ.get("GOOGLE_OAUTH_CLIENT_ID")
        client_secret = os.environ.get("GOOGLE_OAUTH_CLIENT_SECRET")
    if not (client_id and client_secret):
        raise SystemExit("Não achei GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET no .env.")

    os.environ["GOOGLE_OAUTH_REFRESH_TOKEN"] = autorizar(client_id, client_secret)

    from lib.drive_client import get_drive_service, get_or_create_subfolder

    service = get_drive_service()
    email = service.about().get(fields="user(emailAddress)").execute()["user"]["emailAddress"]
    if email.lower() != CONTA:
        raise SystemExit(f"Você entrou com {email}, e não com {CONTA}. Rode de novo e escolha a conta certa.")

    pasta = get_or_create_subfolder(service, "root", NOME_PASTA)
    with open(".env.drive_novo", "w", encoding="utf-8") as f:
        f.write(f"GOOGLE_OAUTH_CLIENT_ID={client_id}\nGOOGLE_OAUTH_CLIENT_SECRET={client_secret}\nGOOGLE_OAUTH_REFRESH_TOKEN={os.environ['GOOGLE_OAUTH_REFRESH_TOKEN']}\nDRIVE_ROOT_FOLDER_ID={pasta}\n")
    print(f"\n=== FUNCIONOU ===\nConta: {email}\nPasta criada: {NOME_PASTA}")


if __name__ == "__main__":
    main()
