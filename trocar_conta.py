"""
Passo 4: faz o sistema passar a usar os arquivos da conta NOVA.
Rodar só depois do copia_drive.py e do organizar_drive.py.

    python trocar_conta.py              só conta o que vai mudar
    python trocar_conta.py --trocar     troca os ids no banco e o .env
    python trocar_conta.py --desfazer   volta para a conta antiga

ATENÇÃO: o banco é o mesmo do site no ar. Logo depois de trocar, atualize as 4 variáveis
do Google na Vercel e faça o redeploy.
"""
import json
import shutil
import sys

from dotenv import dotenv_values, load_dotenv

load_dotenv()

from lib.supabase_client import get_client

CHAVES = ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "GOOGLE_OAUTH_REFRESH_TOKEN", "DRIVE_ROOT_FOLDER_ID"]
TABELAS = [  # tabela, coluna-chave, colunas que guardam id ou link do Drive
    ("documentos", "id", ["drive_file_id", "drive_file_link", "link_externo"]),
    ("adesoes", "id", ["termo_assinado_drive_id"]),
    ("compromissos", "id", ["pdf_drive_id"]),
    ("assinatura_pedidos", "id", ["pdf_drive_id"]),
    ("comunicados", "id", ["anexo_drive_id"]),
    ("municipios_extra", "municipio_id", ["drive_folder_id"]),
]


def novo_valor(valor, mapa):
    if not valor:
        return valor
    for antigo, novo in mapa.items():
        if antigo in valor:
            return valor.replace(antigo, novo)
    return valor


def trocar_banco(mapa, gravar):
    db = get_client()
    for tabela, chave, colunas in TABELAS:
        for coluna in colunas:
            linhas, inicio = [], 0
            try:
                while True:
                    parte = db.table(tabela).select(f"{chave}, {coluna}").order(chave).range(inicio, inicio + 999).execute().data or []
                    linhas += parte
                    if len(parte) < 1000:
                        break
                    inicio += 1000
            except Exception as e:  # noqa: BLE001
                if "42703" in str(e):  # coluna que ainda não existe no banco
                    continue
                raise
            mudar = [(l[chave], novo_valor(l[coluna], mapa)) for l in linhas if novo_valor(l[coluna], mapa) != l[coluna]]
            if gravar:
                for ident, valor in mudar:
                    db.table(tabela).update({coluna: valor}).eq(chave, ident).execute()
            print(f"  {tabela}.{coluna}: {len(mudar)}")


def trocar_env(valores):
    with open(".env", encoding="utf-8", newline="") as f:
        texto = f.read()
    fim = "\r\n" if "\r\n" in texto else "\n"
    linhas = [l for l in texto.splitlines() if l.split("=")[0].strip() not in CHAVES]
    linhas += [f"{c}={valores[c]}" for c in CHAVES]
    with open(".env", "w", encoding="utf-8", newline="") as f:
        f.write(fim.join(linhas) + fim)


def main():
    with open("copia_drive_mapa.json", encoding="utf-8") as f:
        mapa = json.load(f)
    if "--desfazer" in sys.argv:
        trocar_banco({novo: antigo for antigo, novo in mapa.items()}, True)
        shutil.copyfile(".env.conta_antiga", ".env")
        print("=== VOLTOU PARA A CONTA ANTIGA ===")
        return
    gravar = "--trocar" in sys.argv
    novos = dotenv_values(".env.drive_novo")
    if gravar and dotenv_values(".env").get("DRIVE_ROOT_FOLDER_ID") != novos["DRIVE_ROOT_FOLDER_ID"]:
        shutil.copyfile(".env", ".env.conta_antiga")  # guarda o .env antigo antes de mexer
    trocar_banco(mapa, gravar)
    if gravar:
        trocar_env(novos)
        print("=== TROCADO. Agora atualize a Vercel e faça o redeploy. ===")
    else:
        print("=== SÓ CONFERÊNCIA (nada foi alterado) ===")


if __name__ == "__main__":
    main()
