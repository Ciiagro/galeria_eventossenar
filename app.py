"""
Backend Flask — FAEC SENAR CE, Documentação Municipal.

Rodar local:
    pip install -r requirements.txt
    python app.py

Sobe em http://localhost:5000 por padrão.
Todas as rotas exigem o header: Authorization: Bearer <jwt do usuário logado>
(o mesmo JWT que o Supabase Auth devolve no login do frontend).
"""

import os
import hashlib
import hmac
import secrets
import smtplib
import re
import urllib.parse
import time
import threading
import json
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from dotenv import load_dotenv
from flask import Flask, request, jsonify, render_template, Response
from flask_cors import CORS

load_dotenv()

from lib.supabase_client import get_client, get_client_as_user, get_user_from_jwt
from lib.drive_client import upload_arquivo_privado, baixar_arquivo, apagar_arquivo, get_drive_service, upload_file, create_municipio_folder, get_or_create_subfolder, iniciar_upload_resumavel, enviar_pedaco_resumavel, liberar_link_publico, baixar_miniatura
from lib.video_compress import comprimir_video_se_necessario
from lib.drive_organizar import caminho_do_documento, mover_para
from lib.email_client import enviar_email, email_configurado, montar_convite, montar_codigo, montar_concluido, montar_comunicado, url_base, montar_compromisso_assinado, montar_convite_compromisso, montar_redefinicao_senha, montar_lembrete
from lib.termo_pdf import gerar_pdf_termo
from lib.relatorio_pdf import gerar_pdf_relatorio
from lib.termo_compromisso import montar_texto as montar_texto_compromisso, hash_texto as hash_texto_compromisso, gerar_pdf_compromisso

app = Flask(__name__)
CORS(app)  # em produção, restrinja origins conforme necessário


@app.get("/")
def index():
    return render_template("index.html")

# ------------------------------------------------------------
# MODO DEV: pula a exigência de login enquanto você ainda não
# configurou usuários no Supabase Auth. NÃO deixe True em produção —
# nesse modo, qualquer um que acesse a API consegue ler/escrever tudo,
# porque as consultas passam a usar a service key (ignora RLS).
# Ligar/desligar no .env: DEV_SKIP_AUTH=true
# ------------------------------------------------------------
DEV_SKIP_AUTH = os.environ.get("DEV_SKIP_AUTH", "false").lower() == "true"

# Cache simples em memória pra /api/municipios (evita bater no Supabase
# de novo a cada F5 — município não muda com frequência).
# Chaveado por jwt pra não vazar dados entre usuários diferentes; some
# sozinho depois de MUNICIPIOS_CACHE_TTL segundos, ou some se você
# reiniciar o servidor (python app.py de novo).
_municipios_cache: dict[str, tuple[float, list]] = {}
MUNICIPIOS_CACHE_TTL = 30  # segundos (na Vercel há várias instâncias, cache longo mostrava lista velha)

# Cache do resumo do painel (admin): a função SQL agrega tudo, mas rodar a cada abertura pesa.
# Some sozinho em RESUMO_CACHE_TTL segundos e é limpo sempre que algo é gravado (veja os
# pontos que chamam _municipios_cache.clear()).
_CACHE_RESUMO: dict[str, tuple[float, dict]] = {}
RESUMO_CACHE_TTL = 60
_CACHE_NOMES_PERFIS: dict[str, tuple[str, float]] = {}  # id -> (nome, expira_em)
_CACHE_APOIO_REL = {"mapa": {}, "exp": 0.0}  # município -> nomes dos Apoiadores de Relatórios

# Lista de escolas (são ~10 mil): guardada por 5 min, separada por quem pode ver o quê.
_CACHE_ESCOLAS: dict[str, tuple[float, list]] = {}
ESCOLAS_CACHE_TTL = 300
COLUNAS_ESCOLA = "id, municipio_id, nome, tipo, endereco, latitude, longitude"
# O sistema trabalha só com escolas da rede municipal (coluna escolas.tipo).
TIPO_ESCOLA_PAINEL = "Municipal"


def get_jwt():
    auth_header = request.headers.get("Authorization", "")
    return auth_header.replace("Bearer ", "").strip()


# Cache curto do login/perfil: evita ir ao Supabase Auth em toda requisição
# (o painel faz várias chamadas seguidas ao abrir).
_CACHE_USUARIO = {}   # jwt -> (user, expira_em)
_CACHE_ADMIN = {}     # user_id -> (é_admin, expira_em)
_CACHE_SEGUNDOS = 120


_CACHE_ATIVO = {}     # user_id -> (ativo, expira_em)


def _usuario_ativo(user_id):
    """False se o administrador desativou este usuário (perfis.ativo). Se a coluna ainda não existe ou
    der erro, ninguém é bloqueado."""
    if not user_id:
        return True
    agora = time.time()
    em_cache = _CACHE_ATIVO.get(user_id)
    if em_cache and em_cache[1] > agora:
        return em_cache[0]
    try:
        linhas = get_client().table("perfis").select("ativo").eq("id", user_id).limit(1).execute().data or []
        ativo = not (linhas and linhas[0].get("ativo") is False)
    except Exception:  # noqa: BLE001
        ativo = True
    if len(_CACHE_ATIVO) > 1000:
        _CACHE_ATIVO.clear()
    _CACHE_ATIVO[user_id] = (ativo, agora + 60)
    return ativo


def _usuario_ativo_fresco(user_id):
    _CACHE_ATIVO.pop(user_id, None)
    return _usuario_ativo(user_id)


def require_user():
    """
    Retorna (user, jwt) se autenticado.
    Em DEV_SKIP_AUTH, retorna um "usuário" fake sem exigir login —
    user.id fica None (o campo responsavel_envio_id/validado_por aceita nulo).
    """
    if DEV_SKIP_AUTH:
        class DevUser:
            id = None
        return DevUser(), None

    jwt = get_jwt()
    if not jwt:
        return None
    agora = time.time()
    em_cache = _CACHE_USUARIO.get(jwt)
    if em_cache and em_cache[1] > agora:
        return (em_cache[0], jwt) if _usuario_ativo(getattr(em_cache[0], "id", None)) else None
    user = get_user_from_jwt(jwt)
    if not user:
        return None
    if len(_CACHE_USUARIO) > 500:
        _CACHE_USUARIO.clear()
    _CACHE_USUARIO[jwt] = (user, agora + _CACHE_SEGUNDOS)
    return (user, jwt) if _usuario_ativo(user.id) else None


def _com_tentativas(funcao, tentativas=4):
    """Roda a consulta e tenta de novo se a conexão falhar por um instante.

    No Windows, vários pedidos ao mesmo tempo podem dar "[WinError 10035] Uma operação de
    soquete sem bloqueio não pôde ser concluída imediatamente". É passageiro: esperar um
    pouco e repetir resolve.
    """
    ultimo = None
    for i in range(tentativas):
        try:
            return funcao()
        except Exception as e:  # noqa: BLE001
            texto = str(e)
            passageiro = (
                isinstance(e, OSError)
                or "10035" in texto
                or "non-blocking" in texto.lower()
                or type(e).__module__.split(".")[0] in ("httpx", "httpcore", "h2")
            )
            if not passageiro:
                raise
            ultimo = e
            time.sleep(0.2 * (i + 1))
    raise ultimo


def fetch_all(build_query, page_size=1000):
    """Busca TODAS as linhas, paginando de 1000 em 1000.

    O Supabase (PostgREST) devolve no máximo 1000 linhas por requisição,
    então um .execute() simples corta o resultado silenciosamente.
    `build_query` deve ser uma função que devolve uma query NOVA a cada chamada
    (com .order() estável, ex.: por "id"), para a paginação não pular linhas.
    """
    rows, start = [], 0
    while True:
        page = _com_tentativas(lambda: build_query().range(start, start + page_size - 1).execute()).data or []
        rows.extend(page)
        if len(page) < page_size:
            return rows
        start += page_size


# Limita quantas buscas em paralelo rodam ao mesmo tempo no servidor inteiro
# (várias telas abrindo juntas não podem somar dezenas de conexões).
_VAGAS_PARALELO = threading.BoundedSemaphore(4)


def fetch_all_paralelo(build_query, page_size=1000, workers=3):
    """Como fetch_all, mas busca as páginas ao mesmo tempo (mais rápido em tabelas grandes).

    `build_query(com_total)` devolve uma query NOVA; com_total=True deve pedir
    select("*", count="exact"). Se o total não vier, ou se algo falhar no modo paralelo
    (ex.: o erro de soquete do Windows), cai no fetch_all normal, que é mais calmo.
    """
    try:
        with _VAGAS_PARALELO:
            primeira = _com_tentativas(lambda: build_query(True).range(0, page_size - 1).execute())
            linhas = list(primeira.data or [])
            total = getattr(primeira, "count", None)
            if total is None:
                raise RuntimeError("sem total")
            if total <= page_size:
                return linhas
            inicios = list(range(page_size, total, page_size))

            def buscar(inicio):
                return _com_tentativas(
                    lambda: build_query(False).range(inicio, inicio + page_size - 1).execute()
                ).data or []

            with ThreadPoolExecutor(max_workers=workers) as pool:
                for pagina in pool.map(buscar, inicios):
                    linhas.extend(pagina)
            return linhas
    except Exception as erro:  # noqa: BLE001
        print(f"[fetch] modo paralelo falhou ({erro}); usando o modo sequencial")
        return fetch_all(lambda: build_query(False), page_size)


# ------------------------------------------------------------
# PERFIS DE ACESSO
#   admin               -> tudo
#   municipio           -> Coordenador Geral por Município (1 município)
#   apoiador_visitas    -> Apoiador de Visitas (municípios definidos pelo admin)
#   apoiador_relatorios -> Apoiador de Relatórios (municípios definidos pelo admin; analisa documentos)
# ------------------------------------------------------------
PAPEIS_APOIADOR = ("apoiador_visitas", "apoiador_relatorios")
ROTULO_PAPEL_APOIADOR = {"apoiador_visitas": "Apoiador de Visitas", "apoiador_relatorios": "Apoiador de Relatórios"}
# A tela "Equipe" também cadastra Administradores (acesso total, sem municípios definidos)
PAPEIS_EQUIPE = PAPEIS_APOIADOR + ("admin",)
ORIGEM_POR_PAPEL = {
    "admin": "admin",
    "municipio": "municipio",
    "apoiador_visitas": "visita",
    "apoiador_relatorios": "apoio_relatorios",
}
_CACHE_PERFIL = {}  # user_id -> (perfil, expira_em)
_CACHE_MUN_NOME = {}  # user.id -> ((nome, pendente), expira_em): evita 1-2 consultas por /api/perfil


def carregar_perfil(user):
    """Perfil do usuário: role, nome, municipio_id e `municipios_ids`.

    `municipios_ids` = None significa "todos os municípios" (admin ou perfil ainda não
    configurado); senão é a lista dos que ele pode acessar.
    """
    if DEV_SKIP_AUTH:
        return {"role": "admin", "municipio_id": None, "nome": "Dev", "municipios_ids": None}
    agora = time.time()
    em_cache = _CACHE_PERFIL.get(user.id)
    if em_cache and em_cache[1] > agora:
        return em_cache[0]

    db = get_client()
    linhas = db.table("perfis").select("role, municipio_id, nome").eq("id", user.id).limit(1).execute().data or []
    perfil = dict(linhas[0]) if linhas else {"role": None, "municipio_id": None, "nome": None}
    role = perfil.get("role")
    # Coordenador só fica liberado com a adesão aprovada NA EDIÇÃO ATIVA; o que valeu em outra edição não conta.
    if role == "municipio" and perfil.get("municipio_id") is not None:
        edicao = _ciclo_ativo_id(db)
        if edicao and not (db.table("adesoes").select("id").eq("ciclo_id", edicao).eq("coordenador_id", user.id)
                           .eq("status", "aprovada").limit(1).execute().data or []):
            perfil["municipio_id"] = None
    if role in (None, "admin"):
        ids = None
    else:
        conjunto = set()
        if perfil.get("municipio_id") is not None:
            conjunto.add(int(perfil["municipio_id"]))
        if role in PAPEIS_APOIADOR:
            atribuidos = db.table("perfil_municipios").select("municipio_id").eq("perfil_id", user.id).execute().data or []
            conjunto.update(int(r["municipio_id"]) for r in atribuidos)
        ids = sorted(conjunto)
    perfil["municipios_ids"] = ids
    if len(_CACHE_PERFIL) > 500:
        _CACHE_PERFIL.clear()
    _CACHE_PERFIL[user.id] = (perfil, agora + 60)
    return perfil


def limpar_caches_perfil():
    _CACHE_ATIVO.clear()
    _CACHE_USUARIO.clear()
    _CACHE_PERFIL.clear()
    _CACHE_MUN_NOME.clear()
    _CACHE_ADMIN.clear()
    _municipios_cache.clear()
    _CACHE_RESUMO.clear()
def get_db(jwt):
    """Cliente pro banco: respeita RLS com o JWT do usuário, ou service key (sem RLS) em modo dev."""
    return get_client_as_user(jwt) if jwt else get_client()


def require_admin(jwt, user):
    """True se o usuário logado tem role = admin. Em modo dev, sempre True."""
    if DEV_SKIP_AUTH:
        return True
    agora = time.time()
    em_cache = _CACHE_ADMIN.get(user.id)
    if em_cache and em_cache[1] > agora:
        return em_cache[0]
    admin_db = get_client()
    perfil = admin_db.table("perfis").select("role").eq("id", user.id).single().execute().data
    eh_admin = bool(perfil and perfil.get("role") == "admin")
    _CACHE_ADMIN[user.id] = (eh_admin, agora + _CACHE_SEGUNDOS)
    return eh_admin


def garantir_pasta_municipio(db, municipio_id, service=None):
    """
    Devolve o ID da pasta do município no Google Drive.
    Se o município ainda não tem pasta, cria "<DRIVE_ROOT_FOLDER_ID>/<nome do município>"
    e grava o ID em municipios_extra.drive_folder_id. Se já existir uma pasta com
    esse nome, ela é reaproveitada (não duplica).
    """
    linhas = (
        db.table("municipios")
        .select("id, nome, drive_folder_id")
        .eq("id", municipio_id)
        .limit(1)
        .execute()
        .data
    )
    if not linhas:
        raise LookupError("Município não encontrado.")
    municipio = linhas[0]

    if municipio.get("drive_folder_id"):
        return municipio["drive_folder_id"]

    raiz = os.environ.get("DRIVE_ROOT_FOLDER_ID")
    if not raiz:
        raise RuntimeError("DRIVE_ROOT_FOLDER_ID não está configurado no .env.")

    service = service or get_drive_service()
    pasta_id = create_municipio_folder(service, raiz, municipio["nome"])

    db.table("municipios_extra").upsert(
        {"municipio_id": municipio["id"], "drive_folder_id": pasta_id},
        on_conflict="municipio_id",
    ).execute()
    _municipios_cache.clear()
    _CACHE_RESUMO.clear()
    return pasta_id


def eh_superusuario(user) -> bool:
    """Quem pode ver o Histórico do sistema. Para mudar: variável SUPERUSUARIOS (e-mails separados por vírgula)."""
    permitidos = os.environ.get("SUPERUSUARIOS") or "geovana@senarce.org.br"
    return (getattr(user, "email", "") or "").strip().lower() in {e.strip().lower() for e in permitidos.split(",") if e.strip()}


@app.get("/api/perfil")
def obter_perfil():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth

    if DEV_SKIP_AUTH:
        return jsonify({"role": "admin", "municipio_id": None, "nome": "Dev", "email": "dev@local"})

    try:
        perfil = carregar_perfil(user)

        # Nome do município para mostrar na barra lateral e nas telas. Coordenador que acabou de se
        # cadastrar ainda não tem município liberado (só depois da aprovação da adesão): usamos o
        # município escolhido no cadastro SÓ para exibir — o acesso continua dependendo da aprovação.
        municipio_nome, municipio_pendente = None, False
        em_cache = _CACHE_MUN_NOME.get(user.id)
        if em_cache and em_cache[1] > time.time():
            municipio_nome, municipio_pendente = em_cache[0]
        else:
            try:
                mid = perfil.get("municipio_id")
                if mid is None and perfil.get("role") == "municipio":
                    cad = get_client().table("coordenadores_cadastro").select("municipio_id").eq("user_id", user.id).limit(1).execute().data or []
                    mid = cad[0].get("municipio_id") if cad else None
                    municipio_pendente = mid is not None
                if mid is not None:
                    m = get_client().table("municipios").select("nome").eq("id", mid).limit(1).execute().data or []
                    municipio_nome = m[0]["nome"] if m else None
                if len(_CACHE_MUN_NOME) > 500:
                    _CACHE_MUN_NOME.clear()
                _CACHE_MUN_NOME[user.id] = ((municipio_nome, municipio_pendente), time.time() + 60)
            except Exception:  # noqa: BLE001 - só enfeite: nunca derruba o login
                municipio_nome, municipio_pendente = None, False

        avaliacao_liberada = False
        if perfil.get("role") == "municipio" and perfil.get("municipio_id") is not None:
            try:
                avaliacao_liberada = _avaliacao_liberada(get_client(), perfil["municipio_id"], user.id)
            except Exception as e_av:  # noqa: BLE001 - só some o item do menu; o login continua
                print(f"[avaliacao] não consegui conferir as formações: {e_av}", flush=True)

        return jsonify(
            {
                "role": perfil.get("role"),
                "avaliacao_liberada": avaliacao_liberada,
                "municipio_id": perfil.get("municipio_id"),
                "municipio_nome": municipio_nome,
                "municipio_pendente": municipio_pendente,
                "nome": perfil.get("nome"),
                "email": user.email,
                "superusuario": perfil.get("role") == "admin" and eh_superusuario(user),
                "municipio_ids": perfil.get("municipios_ids"),  # null = todos os municípios
            }
        )
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ------------------------------------------------------------
# MUNICÍPIOS
# ------------------------------------------------------------
@app.get("/api/municipios")
def listar_municipios():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth

    cache_key = jwt or "dev"
    cached = _municipios_cache.get(cache_key)
    if cached and (time.time() - cached[0]) < MUNICIPIOS_CACHE_TTL and not request.args.get("fresh"):
        return jsonify(cached[1])

    try:
        db = get_db(jwt)

        query = db.table("municipios").select("*")
        # Coordenador do município e os apoiadores só enxergam os municípios deles.
        # Só o admin (ou DEV_SKIP_AUTH) vê todos.
        permitidos = None if DEV_SKIP_AUTH else carregar_perfil(user)["municipios_ids"]
        if permitidos is not None:
            if not permitidos:
                _municipios_cache[cache_key] = (time.time(), [])
                return jsonify([])
            query = query.in_("id", permitidos)
        municipios = query.execute().data

        # Uma única consulta trazendo status de TODOS os documentos, em vez de
        # uma consulta por município.
        todos_docs = fetch_all(lambda: db.table("documentos").select("municipio_id, status").order("id"))

        contagem = {}
        for d in todos_docs:
            c = contagem.setdefault(d["municipio_id"], {"total": 0, "aprovados": 0, "pendentes": 0})
            c["total"] += 1
            if d["status"] == "aprovado":
                c["aprovados"] += 1
            elif d["status"] == "pendente":
                c["pendentes"] += 1

        for m in municipios:
            c = contagem.get(m["id"], {"total": 0, "aprovados": 0, "pendentes": 0})
            m["total_documentos"] = c["total"]
            m["aprovados"] = c["aprovados"]
            m["pendentes"] = c["pendentes"]
            m["progresso_pct"] = round((c["aprovados"] / c["total"]) * 100) if c["total"] else 0

        _municipios_cache[cache_key] = (time.time(), municipios)
        return jsonify(municipios)
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.get("/api/resumo")
def resumo_dashboard():
    """Resumo agregado usado no painel principal do administrador.

    Filtros opcionais (query string):
      acao_id    = uuid da ação pedagógica, ou "sem" para documentos sem ação pedagógica
      ciclo_id   = uuid do ciclo (edição) do projeto — tem prioridade sobre "ano"
      ano        = ano da data de realização (ex.: 2026), usado só sem ciclo
      mes        = mês da data de realização (1-12, vale junto com ciclo ou ano)
    """
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores podem consultar o resumo."}), 403

    acao_id = request.args.get("acao_id") or None
    ciclo_id = request.args.get("ciclo_id") or None
    ano = request.args.get("ano", type=int) if not ciclo_id else None
    mes = request.args.get("mes", type=int) if (ano or ciclo_id) else None

    chave_resumo = f"{acao_id}|{ciclo_id}|{ano}|{mes}"
    em_cache = _CACHE_RESUMO.get(chave_resumo)
    if em_cache and (time.time() - em_cache[0]) < RESUMO_CACHE_TTL:
        return jsonify(em_cache[1])
    inicio_resumo = time.time()

    try:
        # Caminho rápido: tudo agregado dentro do banco numa única chamada
        # (função sql/painel_resumo.sql). Só é chamado depois de confirmar admin.
        try:
            dados = get_client().rpc("painel_resumo", {
                "p_acao_id": acao_id if acao_id and acao_id != "sem" else None,
                "p_sem_acao": acao_id == "sem",
                "p_ano": ano,
                "p_mes": mes,
                "p_ciclo_id": ciclo_id,
            }).execute().data
        except Exception as erro_rpc:
            print(f"[resumo] função painel_resumo indisponível, usando modo lento: {erro_rpc}")
            dados = _resumo_lento(acao_id, ano, mes, ciclo_id)

        resultado = _montar_resumo(dados)
        # as duas etapas mexem em partes diferentes do resultado e consultam o banco: rodam juntas
        _em_paralelo(
            lambda: _separar_documentos(resultado, ano, mes, ciclo_id),
            lambda: _contar_escolas_multiplas(resultado, ano, mes, ciclo_id, acao_id),
        )
        if len(_CACHE_RESUMO) > 100:
            _CACHE_RESUMO.clear()
        _CACHE_RESUMO[chave_resumo] = (time.time(), resultado)
        ms = round((time.time() - inicio_resumo) * 1000)
        print(f"[resumo] calculado em {ms} ms (próximas aberturas em até {RESUMO_CACHE_TTL}s saem do cache)")
        resposta = jsonify(resultado)
        resposta.headers["Server-Timing"] = f"resumo;dur={ms}"
        return resposta
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.get("/api/apoio/mapa")
def apoio_mapa():
    """Dados do mapa do Início do Apoiador de Relatórios: só os municípios aos quais ele está vinculado (edição ativa).
    O administrador também pode chamar (recebe todos)."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    permitido, meus_municipios = _alcance_certificados(user, jwt)
    if not permitido:
        return jsonify({"error": "Apenas administradores ou apoiadores de relatórios."}), 403
    try:
        ciclo_id = _ciclo_ativo_id(get_client())
        dados = get_client().rpc("painel_resumo", {
            "p_acao_id": None, "p_sem_acao": False, "p_ano": None, "p_mes": None, "p_ciclo_id": ciclo_id,
        }).execute().data
        resultado = _montar_resumo(dados)
        _contar_escolas_multiplas(resultado, None, None, ciclo_id, None)
        municipios = resultado.get("municipios", [])
        escolas = resultado.get("escolas_participantes_lista") or []
        if meus_municipios is not None:
            municipios = [m for m in municipios if int(m["id"]) in meus_municipios]
            escolas = [e for e in escolas if e.get("municipio_id") is not None and int(e["municipio_id"]) in meus_municipios]
        numeros = {}
        try:
            _p, _a, por_municipio = _totais_professores_alunos(get_client(), ciclo_id)
            numeros = {k: v for k, v in (por_municipio or {}).items() if meus_municipios is None or int(k) in meus_municipios}
        except Exception as e_num:  # noqa: BLE001 - o mapa funciona sem os números de professores e alunos
            print(f"[apoio/mapa] sem números de professores e alunos: {e_num}")
        return jsonify({"municipios": municipios, "escolas_participantes_lista": escolas, "numeros": numeros})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


def _contar_escolas_multiplas(resultado, ano, mes, ciclo_id, acao_id):
    """Um envio pode valer para várias escolas (escolas_ids). O resumo do banco só vê a primeira;
    aqui contamos também as outras, para o painel mostrar quantas escolas realmente enviaram."""
    try:
        db = get_client()
        # total de escolas do município = as da adesão aprovada (as que o coordenador pode usar)
        try:
            q_ades = db.table("adesoes").select("id, municipio_id").eq("status", "aprovada")
            if ciclo_id:  # só as adesões da edição escolhida
                q_ades = q_ades.eq("ciclo_id", ciclo_id)
            ades = q_ades.execute().data or []
            if ades:
                por_ades = {a["id"]: a["municipio_id"] for a in ades}
                ids_ades = list(por_ades)
                vinc = fetch_all(lambda: db.table("adesao_escolas").select("adesao_id, escola_id").in_("adesao_id", ids_ades).order("escola_id"))
                total_mun = {}
                for v in vinc:
                    mid = por_ades.get(v["adesao_id"])
                    if mid is not None:
                        total_mun.setdefault(mid, set()).add(v["escola_id"])
                for m in resultado.get("municipios", []):
                    if m["id"] in total_mun:
                        m["escolas_total"] = len(total_mun[m["id"]])
                if isinstance(resultado.get("indicadores"), dict):
                    resultado["indicadores"]["escolas_total"] = sum(m["escolas_total"] for m in resultado.get("municipios", []))
        except Exception as e:  # noqa: BLE001
            print(f"[resumo] não consegui usar as escolas da adesão: {e}")
        def _consulta_multiplos():
            q = db.table("documentos").select(
                "id, municipio_id, escola_id, escolas_ids, data_realizacao, ciclo_id, acao_pedagogica_id"
            ).not_.is_("escolas_ids", "null")
            if ciclo_id:
                q = q.eq("ciclo_id", ciclo_id)
            return q.order("id")
        docs = fetch_all(_consulta_multiplos)
        if not docs:
            return
        lista = resultado.get("escolas_participantes_lista") or []
        por_id = {e["id"]: e for e in lista}
        extras = {}
        for d in docs:
            data = d.get("data_realizacao") or ""
            if ciclo_id:
                if d.get("ciclo_id") != ciclo_id:
                    continue
            elif ano and data[:4] != str(ano):
                continue
            if mes and data[5:7] != f"{mes:02d}":
                continue
            if acao_id == "sem":
                if d.get("acao_pedagogica_id"):
                    continue
            elif acao_id and d.get("acao_pedagogica_id") != acao_id:
                continue
            for eid in d.get("escolas_ids") or []:
                if eid == d.get("escola_id"):
                    continue
                extras[eid] = extras.get(eid, 0) + 1
        if not extras:
            return
        infos = db.table("escolas").select("id, municipio_id, nome, latitude, longitude").in_("id", list(extras)).execute().data or []
        muns = {m["id"]: m for m in resultado.get("municipios", [])}
        for e in infos:
            if e["id"] in por_id:
                por_id[e["id"]]["documentos"] += extras[e["id"]]
                continue
            if e["municipio_id"] in muns:
                muns[e["municipio_id"]]["escolas_participantes"] = muns[e["municipio_id"]].get("escolas_participantes", 0) + 1
            lista.append({
                "id": e["id"], "nome": e["nome"], "municipio_id": e["municipio_id"],
                "municipio_nome": (muns.get(e["municipio_id"]) or {}).get("nome"),
                "programas": ["Documentos"],
                "latitude": float(e["latitude"]) if e.get("latitude") is not None else None,
                "longitude": float(e["longitude"]) if e.get("longitude") is not None else None,
                "documentos": extras[e["id"]],
            })
        resultado["escolas_participantes_lista"] = lista
        if isinstance(resultado.get("indicadores"), dict):
            resultado["indicadores"]["escolas_participantes"] = len(lista)
    except Exception as e:  # noqa: BLE001 - o painel funciona mesmo sem esse ajuste
        print(f"[resumo] não consegui contar escolas de envios múltiplos: {e}")



def _montar_resumo(dados):
    """Completa indicadores e rankings a partir do que veio agregado."""
    municipios = dados.get("municipios") or []
    escolas = dados.get("escolas_participantes_lista") or []
    total = sum(m["total_documentos"] for m in municipios)
    aprovados = sum(m["aprovados"] for m in municipios)
    return {
        "indicadores": {
            "municipios_total": len(municipios),
            "municipios_participantes": sum(1 for m in municipios if m["total_documentos"] > 0),
            "escolas_total": sum(m["escolas_total"] for m in municipios),
            "escolas_participantes": len(escolas),
            "documentos_total": total,
            "documentos_aprovados": aprovados,
            "documentos_pendentes": sum(m["pendentes"] for m in municipios),
            "documentos_rejeitados": sum(m["rejeitados"] for m in municipios),
            "progresso_aprovacao": round((aprovados / total) * 100) if total else 0,
        },
        "municipios": municipios,
        "ranking_municipios": sorted(
            municipios, key=lambda m: (m["total_documentos"], m["aprovados"]), reverse=True
        )[:8],
        "ranking_tipos": dados.get("ranking_tipos") or [],
        "tipos_por_municipio": dados.get("tipos_por_municipio") or {},
        "escolas_participantes_lista": escolas,
        "anos_disponiveis": dados.get("anos_disponiveis") or [],
        "por_acao": dados.get("por_acao") or [],
        "sem_acao": dados.get("sem_acao") or 0,
    }


def _separar_documentos(resultado, ano, mes, ciclo_id):
    """Tira "Documentos" (PDF: relatórios, ficha de frequência, portfólio) da lista de ações pedagógicas
    e devolve a contagem por tipo de documento em `por_documento` (respeita ciclo/ano/mês)."""
    try:
        db = get_client()
        grupos = db.table("acoes_pedagogicas").select("id, subtipos").eq("exige_pdf", True).eq("ativo", True).execute().data or []
        ids = [g["id"] for g in grupos]
        resultado["por_acao"] = [a for a in resultado.get("por_acao", []) if a.get("id") not in ids]
        resultado["por_documento"] = []
        if not ids:
            return resultado
        def _consulta_pdf():
            q = db.table("documentos").select("id, subtipo, status, data_realizacao, ciclo_id").in_("acao_pedagogica_id", ids)
            if ciclo_id:
                q = q.eq("ciclo_id", ciclo_id)
            return q.order("id")
        docs = fetch_all(_consulta_pdf)

        def no_periodo(d):
            data = d.get("data_realizacao") or ""
            if ciclo_id:
                if d.get("ciclo_id") != ciclo_id:
                    return False
            elif ano and data[:4] != str(ano):
                return False
            return not mes or data[5:7] == f"{mes:02d}"

        previstos = [d["nome"] for d in _documentos_projeto(todos=True)]
        contagem = {t: {"nome": t, "total": 0, "aprovados": 0} for t in previstos}
        for d in docs:
            if not no_periodo(d):
                continue
            nome = d.get("subtipo") or "Outros documentos"
            item = contagem.setdefault(nome, {"nome": nome, "total": 0, "aprovados": 0})
            item["total"] += 1
            if d.get("status") == "aprovado":
                item["aprovados"] += 1
        resultado["por_documento"] = list(contagem.values())
    except Exception as e:  # noqa: BLE001 - o painel funciona mesmo sem esse bloco
        print(f"[resumo] não consegui separar os documentos: {e}")
        resultado.setdefault("por_documento", [])
    return resultado


def _resumo_lento(acao_id, ano, mes, ciclo_id=None):
    """Mesmo resultado da função SQL, calculado em Python (usado só se a função não existir)."""
    db = get_client()
    municipios = db.table("municipios").select("id, nome, periodo").order("nome").execute().data or []

    def query_documentos():
        return db.table("documentos").select(
            "id, municipio_id, escola_id, status, data_realizacao, ciclo_id, acao_pedagogica_id, "
            "tipos_documento(nome), acoes_pedagogicas(nome)"
        ).order("id")

    todos_documentos = fetch_all(query_documentos)
    acoes = db.table("acoes_pedagogicas").select("id, nome, ordem").eq("ativo", True).execute().data or []

    def no_periodo(d):
        data = d.get("data_realizacao") or ""
        if ciclo_id:
            if d.get("ciclo_id") != ciclo_id:
                return False
        elif ano and data[:4] != str(ano):
            return False
        return not mes or data[5:7] == f"{mes:02d}"

    def na_acao(d):
        if acao_id == "sem":
            return not d.get("acao_pedagogica_id")
        return not acao_id or d.get("acao_pedagogica_id") == acao_id

    do_periodo = [d for d in todos_documentos if no_periodo(d)]
    documentos = [d for d in do_periodo if na_acao(d)]
    anos_disponiveis = sorted(
        {int(d["data_realizacao"][:4]) for d in todos_documentos if d.get("data_realizacao") and na_acao(d)},
        reverse=True,
    )
    # o resumo por ação ignora o filtro de ação (mostra todas as barras)
    por_acao = []
    for a in sorted(acoes, key=lambda x: (x.get("ordem") is None, x.get("ordem") or 0, x["nome"])):
        da_acao = [d for d in do_periodo if d.get("acao_pedagogica_id") == a["id"]]
        por_acao.append({
            **a,
            "total": len(da_acao),
            "aprovados": sum(1 for d in da_acao if d.get("status") == "aprovado"),
        })
    sem_acao = sum(1 for d in do_periodo if not d.get("acao_pedagogica_id"))
    escolas = fetch_all(
        lambda: db.table("escolas").select("id, municipio_id, nome, latitude, longitude").eq("tipo", TIPO_ESCOLA_PAINEL).order("id")
    )
    # "escolas_total" = escolas que participam do programa no ciclo
    if ciclo_id:
        ids_programa = set(_ids_escolas_no_ciclo(db, ciclo_id))
    else:
        ids_programa = {l["escola_id"] for l in fetch_all(lambda: db.table("escolas_ciclos").select("escola_id, ciclo_id").order("escola_id").order("ciclo_id"))}

    municipio_map = {
        m["id"]: {**m, "total_documentos": 0, "aprovados": 0, "pendentes": 0, "rejeitados": 0,
                  "escolas_total": 0, "escolas_participantes": 0}
        for m in municipios
    }
    for escola in escolas:
        if escola["id"] in ids_programa and escola["municipio_id"] in municipio_map:
            municipio_map[escola["municipio_id"]]["escolas_total"] += 1

    tipos, tipos_por_municipio, docs_por_escola, programas_por_escola = {}, {}, {}, {}
    for d in documentos:
        municipio = municipio_map.get(d["municipio_id"])
        if municipio:
            municipio["total_documentos"] += 1
            if d.get("status") in ("aprovado", "pendente", "rejeitado"):
                municipio[f"{d['status']}s"] += 1
        tipo = (d.get("tipos_documento") or {}).get("nome") or "Outros"
        tipos[tipo] = tipos.get(tipo, 0) + 1
        por_mun = tipos_por_municipio.setdefault(str(d["municipio_id"]), {})
        por_mun[tipo] = por_mun.get(tipo, 0) + 1
        if d.get("escola_id"):
            docs_por_escola[d["escola_id"]] = docs_por_escola.get(d["escola_id"], 0) + 1
            programa = (d.get("acoes_pedagogicas") or {}).get("nome") or "Sem ação pedagógica"
            programas_por_escola.setdefault(d["escola_id"], set()).add(programa)

    escolas_por_id = {e["id"]: e for e in escolas}
    lista = []
    for escola_id, qtd in docs_por_escola.items():
        e = escolas_por_id.get(escola_id)
        if not e:
            continue
        if e["municipio_id"] in municipio_map:
            municipio_map[e["municipio_id"]]["escolas_participantes"] += 1
        lista.append({
            "id": e["id"], "nome": e["nome"], "municipio_id": e["municipio_id"],
            "municipio_nome": (municipio_map.get(e["municipio_id"]) or {}).get("nome"),
            "programas": sorted(programas_por_escola.get(escola_id, set())),
            "latitude": float(e["latitude"]) if e.get("latitude") is not None else None,
            "longitude": float(e["longitude"]) if e.get("longitude") is not None else None,
            "documentos": qtd,
        })

    return {
        "municipios": list(municipio_map.values()),
        "ranking_tipos": sorted(
            [{"nome": n, "total": t} for n, t in tipos.items()], key=lambda x: x["total"], reverse=True
        ),
        "tipos_por_municipio": tipos_por_municipio,
        "escolas_participantes_lista": lista,
        "anos_disponiveis": anos_disponiveis,
        "por_acao": por_acao,
        "sem_acao": sem_acao,
    }



@app.post("/api/responsaveis")
def salvar_responsavel():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth

    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores podem editar responsáveis."}), 403

    body = request.get_json(force=True, silent=True) or {}
    municipio_id = body.get("municipio_id")
    nome = (body.get("responsavel_nome") or "").strip()
    email = (body.get("responsavel_email") or "").strip().lower()
    senha = body.get("senha") or ""
    cpf = _so_digitos(body.get("cpf"))
    rg = _texto(body.get("rg"), 30)
    telefone1 = _texto(body.get("telefone1"), 20)
    telefone2 = _texto(body.get("telefone2"), 20)
    foto = body.get("foto") or ""
    substituir = body.get("substituir") is True  # admin: troca o coordenador de uma vez (desativa o atual e cadastra o novo)
    if not municipio_id:
        return jsonify({"error": "municipio_id é obrigatório."}), 400
    if not nome or not email:
        return jsonify({"error": "Nome e e-mail são obrigatórios."}), 400
    if cpf and not _cpf_valido(cpf):
        return jsonify({"error": "CPF inválido. Confira os números."}), 400
    if telefone1 and len(_so_digitos(telefone1)) < 10:
        return jsonify({"error": "Informe o contato (telefone) com DDD."}), 400
    if foto and not _foto_valida(foto):
        return jsonify({"error": "Foto inválida. Escolha outra imagem."}), 400
    if email and ("@" not in email or email.startswith("@") or email.endswith("@")):
        return jsonify({"error": "Informe um e-mail válido."}), 400
    if senha and len(senha) < 6:
        return jsonify({"error": "A senha deve ter pelo menos 6 caracteres."}), 400

    novo_usuario = False
    try:
        db = get_client()
        extra_response = (
            db.table("municipios_extra")
            .select("responsavel_id")
            .eq("municipio_id", municipio_id)
            .limit(1)
            .execute()
        )
        extra_rows = extra_response.data if extra_response else []
        extra = extra_rows[0] if extra_rows else None
        responsavel_id = extra.get("responsavel_id") if extra else None
        # Coordenador DESATIVADO (troca de coordenador): o cadastro dele fica guardado como está e este
        # município passa a ter um novo coordenador, com novo login (e-mail diferente) e novo termo de compromisso.
        troca_de_coordenador = bool(responsavel_id) and (substituir or not _usuario_ativo_fresco(responsavel_id))
        antigo_id = responsavel_id if troca_de_coordenador else None
        adesao_nao_passou = False
        if troca_de_coordenador:
            responsavel_id = None

        # a foto é obrigatória: coordenador novo precisa enviar; um já cadastrado precisa ter (ou enviar agora)
        if not foto and (not responsavel_id or not _tem_foto_coordenador(responsavel_id)):
            return jsonify({"error": MSG_FOTO_OBRIGATORIA}), 400

        # primeiro as escolas, depois o responsável: só municípios com escolas no programa
        if not responsavel_id and int(municipio_id) not in _municipios_contemplados(db):
            return jsonify({"error": "Este município ainda não tem escolas no programa. Marque as escolas em Escolas do programa antes de cadastrar o responsável."}), 400

        if responsavel_id:
            auth_attributes = {"email": email, "user_metadata": {"nome": nome}}
            if senha:
                auth_attributes["password"] = senha
            db.auth.admin.update_user_by_id(responsavel_id, auth_attributes)
        else:
            if len(senha) < 6:
                return jsonify({"error": "Informe uma senha com pelo menos 6 caracteres para o novo usuário."}), 400
            if not cpf or not telefone1:
                return jsonify({"error": "Para um coordenador novo, informe o CPF e o contato (telefone)."}), 400
            if (db.table("coordenadores_cadastro").select("user_id").eq("cpf", cpf).limit(1).execute().data or []):
                return jsonify({"error": "Já existe um coordenador cadastrado com este CPF."}), 409
            try:
                created_user = db.auth.admin.create_user({
                    "email": email,
                    "password": senha,
                    "email_confirm": True,
                    "user_metadata": {"nome": nome},
                })
            except Exception as e_novo:  # noqa: BLE001
                t = str(e_novo).lower()
                if "already" in t or "registered" in t or "exists" in t:
                    return jsonify({"error": "Este e-mail já tem cadastro" + (" (pode ser o do coordenador anterior). Use outro e-mail para o novo coordenador." if troca_de_coordenador else ".")}), 409
                raise
            responsavel_id = created_user.user.id
            novo_usuario = True
            # o novo foi criado: agora sim desativa o coordenador anterior (cadastro e documentos dele ficam guardados)
            if antigo_id and str(antigo_id) != str(responsavel_id) and str(antigo_id) != str(getattr(user, "id", "")):
                try:
                    db.table("perfis").update({"ativo": False}).eq("id", antigo_id).execute()
                except Exception as e_ant:  # noqa: BLE001
                    print(f"[substituir] não consegui marcar o coordenador anterior como inativo: {e_ant}")
                try:
                    db.auth.admin.update_user_by_id(antigo_id, {"ban_duration": "876000h"})
                except Exception as e_ban2:  # noqa: BLE001
                    print(f"[substituir] não consegui bloquear o login do coordenador anterior: {e_ban2}")
                # o novo coordenador continua o trabalho: a ficha de adesão (qualquer situação) passa para ele, com escolas e dados
                try:
                    # só a da edição ativa: as de edições anteriores ficam no nome de quem atuou nelas (histórico)
                    passar = db.table("adesoes").update({"coordenador_id": responsavel_id}).eq("coordenador_id", antigo_id)
                    edicao = _ciclo_ativo_id(db)
                    if edicao:
                        passar = passar.eq("ciclo_id", edicao)
                    passar.execute()
                except Exception as e_ades:  # noqa: BLE001
                    print(f"[substituir] não consegui passar a adesão para o novo coordenador: {e_ades}")
                    adesao_nao_passou = True

        limpar_caches_perfil()
        db.table("perfis").upsert(
            {"id": responsavel_id, "nome": nome, "role": "municipio", "municipio_id": municipio_id},
            on_conflict="id",
        ).execute()
        # dados do coordenador: e-mail, CPF, RG e contato (o CPF é usado no termo de compromisso)
        cadastro = {"user_id": responsavel_id, "nome": nome, "email": email, "municipio_id": int(municipio_id)}
        if cpf:
            cadastro["cpf"] = cpf
        if rg or novo_usuario:
            cadastro["rg"] = rg
        if telefone1:
            cadastro["telefone1"] = telefone1
        if telefone2 or novo_usuario:
            cadastro["telefone2"] = telefone2
        existe_cad = db.table("coordenadores_cadastro").select("user_id").eq("user_id", responsavel_id).limit(1).execute().data or []
        if existe_cad:
            db.table("coordenadores_cadastro").update({k: v for k, v in cadastro.items() if k != "user_id"}).eq("user_id", responsavel_id).execute()
        elif cpf:
            db.table("coordenadores_cadastro").insert(cadastro).execute()
        if foto:
            try:
                _salvar_foto_coordenador(responsavel_id, foto)
            except Exception as e_foto:  # noqa: BLE001
                print(f"[foto] não consegui guardar a foto de {responsavel_id}: {e_foto}")
        saved = (
            db.table("municipios_extra")
            .upsert(
                {
                    "municipio_id": municipio_id,
                    "responsavel_id": responsavel_id,
                    "responsavel_nome": nome,
                    "responsavel_email": email,
                },
                on_conflict="municipio_id",
            )
            .execute()
            .data
        )
        # Cria a pasta do município no Drive (se ainda não existir).
        # Se o Drive falhar, o responsável já foi salvo; a pasta é criada
        # automaticamente no primeiro upload.
        try:
            garantir_pasta_municipio(db, municipio_id)
        except Exception as drive_error:
            print(f"[drive] Não consegui criar a pasta do município {municipio_id}: {drive_error}")

        _municipios_cache.clear()

        _CACHE_RESUMO.clear()
        # O e-mail do Termo de Compromisso NÃO sai sozinho: o administrador envia quando quiser
        # (menu "⋮" do coordenador > "Enviar termo de compromisso por e-mail").
        aviso_email = None
        return jsonify({"dados": saved, "novo_usuario": novo_usuario, "convite_compromisso": aviso_email, "adesao_nao_passou": adesao_nao_passou})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.delete("/api/responsaveis")
def excluir_responsavel():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth

    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores podem excluir responsáveis."}), 403

    municipio_id = request.args.get("municipio_id")
    if not municipio_id:
        return jsonify({"error": "municipio_id é obrigatório."}), 400

    try:
        db = get_client()
        extra_response = (
            db.table("municipios_extra")
            .select("responsavel_id")
            .eq("municipio_id", municipio_id)
            .limit(1)
            .execute()
        )
        extra_rows = extra_response.data if extra_response else []
        extra = extra_rows[0] if extra_rows else None
        responsavel_id = extra.get("responsavel_id") if extra else None
        db.table("municipios_extra").delete().eq("municipio_id", municipio_id).execute()
        if responsavel_id:
            db.auth.admin.delete_user(responsavel_id)
        registrar_auditoria(user, "Excluiu coordenador do município", "municipio", municipio_id, {"responsavel_id": responsavel_id})
        _municipios_cache.clear()
        _CACHE_RESUMO.clear()
        return jsonify({"ok": True})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ------------------------------------------------------------
# TIPOS DE DOCUMENTO
# ------------------------------------------------------------
@app.get("/api/tipos-documento")
def listar_tipos_documento():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    _, jwt = auth

    try:
        db = get_db(jwt)
        tipos = db.table("tipos_documento").select("*").order("nome").execute().data
        return jsonify(tipos)
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ------------------------------------------------------------
# DOCUMENTOS DO PROJETO (PDF): relatórios e listas de presença das formações, e o portfólio final.
# "abre" = a partir de quando o item aparece para o coordenador; "prazo" = data limite (None = sem prazo).
# Para mudar datas ou nomes, é só editar esta lista.
# ------------------------------------------------------------
def _d(ano, mes, dia):
    from datetime import date
    return date(ano, mes, dia)


_FORMACOES_PROJETO = [
    ("1ª Formação", _d(2026, 10, 1), _d(2026, 11, 30)),
    ("2ª Formação", _d(2026, 11, 1), _d(2026, 12, 31)),
    ("3ª Formação", _d(2027, 3, 1), _d(2027, 4, 30)),
    ("4ª Formação", _d(2027, 4, 1), _d(2027, 5, 31)),
]
DOCUMENTOS_PROJETO = (
    # por formação: o relatório e a lista de presença são envios separados
    [{"nome": f"Relatório de Formação - {n}", "abre": a, "prazo": p} for n, a, p in _FORMACOES_PROJETO]
    + [{"nome": f"Lista de Presença - {n}", "abre": a, "prazo": p} for n, a, p in _FORMACOES_PROJETO]
    + [{"nome": "Portfólio", "abre": _d(2027, 4, 1), "prazo": None}]  # documento final do projeto
)


def _hoje_br():
    return datetime.now(timezone(timedelta(hours=-3))).date()


_ANO_PRAZOS_ORIGINAIS = 2026  # as datas acima (e a tabela prazos_documentos) são desta edição


def _documentos_projeto(ciclo_id=None, todos=False):
    """Documentos do projeto com os prazos DE CADA EDIÇÃO (sem ciclo_id, a ativa).

    Cada edição usa o que foi salvo em prazos_edicao. Só a edição de 2026 aproveita as datas padrão e a
    tabela antiga; as edições seguintes começam sem datas. todos=True devolve também os que estão sem data.
    """
    from datetime import date
    db = get_client()
    original = True
    salvos = {}
    try:
        ciclo_id = ciclo_id or _ciclo_ativo_id(db)
        if ciclo_id:
            linha = db.table("ciclos").select("data_inicio").eq("id", ciclo_id).limit(1).execute().data or []
            if linha:
                original = int(str(linha[0]["data_inicio"])[:4]) <= _ANO_PRAZOS_ORIGINAIS
    except Exception as e:  # noqa: BLE001
        print(f"[prazos] não consegui ler a edição: {e}")
    if original:
        try:
            for r in db.table("prazos_documentos").select("nome, abre_em, prazo").execute().data or []:
                salvos[r["nome"]] = r
        except Exception:  # noqa: BLE001 - tabela ainda não criada: vale o padrão
            pass
    if ciclo_id:
        try:
            for r in db.table("prazos_edicao").select("nome, abre_em, prazo").eq("ciclo_id", ciclo_id).execute().data or []:
                salvos[r["nome"]] = r
        except Exception:  # noqa: BLE001 - rode sql/migration_prazos_por_edicao.sql
            pass
    saida = []
    for d in DOCUMENTOS_PROJETO:
        r = salvos.get(d["nome"])
        if r:
            abre = date.fromisoformat(str(r["abre_em"])[:10])
            prazo = date.fromisoformat(str(r["prazo"])[:10]) if r.get("prazo") else None
            saida.append({"nome": d["nome"], "abre": abre, "prazo": prazo})
        elif original:
            saida.append(dict(d))
        elif todos:
            saida.append({"nome": d["nome"], "abre": None, "prazo": None})
    return saida


def _data_br(created_at):
    """Data (horário de Brasília) em que o documento foi enviado; None se não der para ler."""
    try:
        dt = datetime.strptime(str(created_at)[:19].replace(" ", "T"), "%Y-%m-%dT%H:%M:%S")
        return (dt - timedelta(hours=3)).date()
    except (TypeError, ValueError):
        return None


def _dias_atraso(prazo, created_at):
    """Quantos dias depois do prazo o documento foi enviado (0 ou None = no prazo / sem prazo)."""
    enviado = _data_br(created_at)
    if not prazo or not enviado or enviado <= prazo:
        return 0
    return (enviado - prazo).days


def _documentos_projeto_abertos():
    hoje = _hoje_br()
    return [
        {"nome": d["nome"], "prazo": d["prazo"].isoformat() if d["prazo"] else None, "atrasado": bool(d["prazo"] and hoje > d["prazo"])}
        for d in _documentos_projeto() if d["abre"] <= hoje
    ]


@app.get("/api/admin/prazos-documentos")
def prazos_documentos_listar():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    return jsonify([{"nome": d["nome"], "abre_em": d["abre"].isoformat() if d["abre"] else None, "prazo": d["prazo"].isoformat() if d["prazo"] else None}
                    for d in _documentos_projeto(request.args.get("ciclo_id"), todos=True)])


# ---------- Desempenho do coordenador por edição ----------
def _desempenho_da_edicao(db, ciclo):
    """{coordenador_id: ficha} dos coordenadores com adesão aprovada na edição."""
    cid = ciclo["id"]
    ades = fetch_all(lambda: db.table("adesoes").select("id, coordenador_id, municipio_id")
                     .eq("ciclo_id", cid).eq("status", "aprovada").order("id"))
    if not ades:
        return {}
    nomes_mun = {m["id"]: m["nome"] for m in (db.table("municipios").select("id, nome").execute().data or [])}
    nomes = {p["id"]: p.get("nome") for p in fetch_all(lambda: db.table("perfis").select("id, nome").order("id"))}
    for c in fetch_all(lambda: db.table("coordenadores_cadastro").select("user_id, nome").order("user_id")):
        nomes[c["user_id"]] = c.get("nome") or nomes.get(c["user_id"])

    escolas = {}
    ids_ades = [a["id"] for a in ades]
    for i in range(0, len(ids_ades), 100):
        lote = ids_ades[i:i + 100]
        for r in fetch_all(lambda: db.table("adesao_escolas").select("adesao_id, escola_id").in_("adesao_id", lote).order("adesao_id").order("escola_id")):
            escolas.setdefault(r["adesao_id"], set()).add(str(r["escola_id"]))

    inicio, fim = str(ciclo.get("data_inicio"))[:10], str(ciclo.get("data_fim"))[:10]

    def da_edicao(d):
        if d.get("ciclo_id"):
            return d["ciclo_id"] == cid
        return inicio <= str(d.get("data_realizacao") or "")[:10] <= fim

    grupos_pdf = {g["id"] for g in (db.table("acoes_pedagogicas").select("id").eq("exige_pdf", True).execute().data or [])}
    docs = {}
    for d in fetch_all(lambda: db.table("documentos").select(
            "id, municipio_id, subtipo, created_at, data_realizacao, ciclo_id, escola_id, escolas_ids, acao_pedagogica_id, origem, arquivado").order("id")):
        if da_edicao(d):
            docs.setdefault(d.get("municipio_id"), []).append(d)

    professores = fetch_all(lambda: db.table("frequencia_professores").select("*").eq("ciclo_id", cid).order("id"))
    presencas = {}
    ids_prof = [p["id"] for p in professores]
    for i in range(0, len(ids_prof), 100):
        lote = ids_prof[i:i + 100]
        for r in fetch_all(lambda: db.table("frequencia_presencas").select("professor_id, formacao").in_("professor_id", lote).order("professor_id").order("formacao")):
            presencas.setdefault(r["professor_id"], set()).add(r["formacao"])

    liberados = _cert_liberados(db, cid)
    prazos = _documentos_projeto(cid, todos=True)
    hoje = _hoje_br()
    saida = {}
    for a in ades:
        mid, coord = a["municipio_id"], a["coordenador_id"]
        meus = docs.get(mid, [])
        esp = escolas.get(a["id"], set())
        itens = []
        for doc in prazos:
            enviados = [d for d in meus if d.get("subtipo") == doc["nome"]]
            prazo = doc.get("prazo")
            ultimo = max((str(d.get("created_at")) for d in enviados), default=None)
            cobertas = set()
            for d in enviados:
                ids = ([str(d["escola_id"])] if d.get("escola_id") else []) + [str(x) for x in (d.get("escolas_ids") or [])]
                cobertas.update(ids or esp)
            if not enviados:
                situacao = "nao_entregue" if prazo and hoje > prazo else "a_vencer"
            elif not esp <= cobertas:
                situacao = "parcial"
            else:
                situacao = "fora" if _dias_atraso(prazo, ultimo) > 0 else "no_prazo"
            itens.append({"nome": doc["nome"], "situacao": situacao, "enviado_em": ultimo})

        profs = [p for p in professores if p.get("municipio_id") == mid and not p.get("saiu_em")]
        dadas = set()
        for p in profs:
            dadas |= presencas.get(p["id"], set())
        # % de professores que estiveram em TODAS as formações já realizadas (com presença marcada)
        presenca = round(100 * sum(1 for p in profs if dadas <= presencas.get(p["id"], set())) / len(profs)) if profs and dadas else None
        acoes = sum(1 for d in meus if d.get("acao_pedagogica_id") and d["acao_pedagogica_id"] not in grupos_pdf
                    and d.get("origem") != "visita" and not d.get("arquivado"))
        saida[coord] = {
            "id": coord, "nome": nomes.get(coord) or "Sem nome", "municipio": nomes_mun.get(mid, "—"), "escolas": len(esp),
            "documentos": itens,
            "no_prazo": sum(1 for x in itens if x["situacao"] == "no_prazo"),
            "entregues": sum(1 for x in itens if x["situacao"] in ("no_prazo", "fora")),
            # o que já foi enviado ou já venceu; prazo aberto sem envio não conta contra
            "cobrados": sum(1 for x in itens if x["situacao"] != "a_vencer"),
            "portfolio": any(x["nome"] == "Portfólio" and x["situacao"] in ("no_prazo", "fora") for x in itens),
            "professores": len(profs), "presenca": presenca,
            "acoes": acoes, "acoes_por_escola": round(acoes / len(esp), 1) if esp else None,
            "certificado": coord in liberados,
        }
    return saida


@app.get("/api/admin/desempenho")
def desempenho_coordenadores():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    try:
        db = get_client()
        ciclos = db.table("ciclos").select("id, nome, data_inicio, data_fim, ativo").order("data_inicio", desc=True).execute().data or []
        if not ciclos:
            return jsonify({"edicoes": [], "edicao": None, "anterior": None, "coordenadores": [], "anteriores": {}})
        pedido = request.args.get("ciclo_id")
        atual = next((c for c in ciclos if c["id"] == pedido), None)
        if atual:
            fichas = _desempenho_da_edicao(db, atual)
        else:  # sem escolha: a edição ativa; se ainda não tiver ninguém, a mais recente com dados
            fichas = {}
            for c in sorted(ciclos, key=lambda x: not x.get("ativo")):
                atual, fichas = c, _desempenho_da_edicao(db, c)
                if fichas:
                    break
        i = ciclos.index(atual)
        anterior = ciclos[i + 1] if i + 1 < len(ciclos) else None
        anteriores = _desempenho_da_edicao(db, anterior) if anterior and fichas else {}
        return jsonify({
            "edicoes": [{"id": c["id"], "nome": c["nome"]} for c in ciclos], "edicao": atual["id"],
            "anterior": {"id": anterior["id"], "nome": anterior["nome"]} if anterior else None,
            "coordenadores": sorted(fichas.values(), key=lambda f: f["municipio"]),
            "anteriores": {k: v for k, v in anteriores.items() if k in fichas},
        })
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.get("/api/entregas-escolas")
def entregas_escolas_do_tipo():
    """?municipio_id=&subtipo= -> ids das escolas que já tiveram esse documento enviado (para marcar no formulário)."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    try:
        db = get_client()
        municipio_id = request.args.get("municipio_id")
        subtipo = request.args.get("subtipo")
        if not municipio_id or not subtipo:
            return jsonify({"escola_ids": []})
        ciclo_id = _ciclo_ativo_id(db)
        q = db.table("documentos").select("escola_id, escolas_ids, ciclo_id").eq("municipio_id", municipio_id).eq("subtipo", subtipo)
        ids = set()
        for d in q.execute().data or []:
            if ciclo_id and d.get("ciclo_id") and d["ciclo_id"] != ciclo_id:
                continue
            if d.get("escola_id"):
                ids.add(str(d["escola_id"]))
            ids.update(str(x) for x in (d.get("escolas_ids") or []))
        return jsonify({"escola_ids": sorted(ids)})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.get("/api/admin/entregas")
def entregas_por_municipio():
    """Grade de entregas: cada município liberado x cada documento do projeto (relatório e lista de cada formação, portfólio)."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        # o Apoiador de Relatórios só usa esta regra pelo lembrete (que filtra os municípios dele)
        if not (request.path == "/api/admin/lembretes" and _alcance_certificados(user, jwt)[0]):
            return jsonify({"error": "Apenas administradores."}), 403
    chave_entregas = f"entregas:{request.args.get('ciclo_id', '')}"
    em_cache = _CACHE_RESUMO.get(chave_entregas)
    if em_cache and time.time() - em_cache[0] < RESUMO_CACHE_TTL:
        return jsonify(em_cache[1])
    try:
        db = get_client()
        hoje = _hoje_br()
        docs_projeto = _documentos_projeto()
        colunas = [{
            "nome": d["nome"], "abre": d["abre"].isoformat(), "prazo": d["prazo"].isoformat() if d["prazo"] else None,
            "aberto": d["abre"] <= hoje, "atrasado": bool(d["prazo"] and hoje > d["prazo"]),
        } for d in docs_projeto]

        extras = db.table("municipios_extra").select("municipio_id, responsavel_id, responsavel_nome").execute().data or []
        liberados = {e["municipio_id"]: e for e in extras if e.get("responsavel_id")}
        nomes = {m["id"]: m["nome"] for m in (db.table("municipios").select("id, nome").execute().data or [])}

        grupos = db.table("acoes_pedagogicas").select("id").eq("exige_pdf", True).execute().data or []
        ids_grupos = [g["id"] for g in grupos]
        ciclo_id = _ciclo_ativo_id(db)
        entregas = {}
        if ids_grupos:
            def consulta():
                q = db.table("documentos").select("id, municipio_id, subtipo, created_at, drive_file_link, link_externo, escola_id, escolas_ids, ciclo_id").in_("acao_pedagogica_id", ids_grupos)
                return q.order("id")
            for d in fetch_all(consulta):
                if ciclo_id and d.get("ciclo_id") and d["ciclo_id"] != ciclo_id:
                    continue
                if not d.get("subtipo"):
                    continue
                itens = entregas.setdefault((d["municipio_id"], d["subtipo"]), [])
                itens.append(d)

        # escolas esperadas de cada município = as da adesão aprovada (ou, sem adesão, as do programa)
        esperadas = {}
        adesoes_aprov = db.table("adesoes").select("id, municipio_id").eq("status", "aprovada").execute().data or []
        if ciclo_id:
            adesoes_aprov = [a for a in db.table("adesoes").select("id, municipio_id, ciclo_id").eq("status", "aprovada").eq("ciclo_id", ciclo_id).execute().data or []]
        mapa_adesao = {a["id"]: a["municipio_id"] for a in adesoes_aprov}
        if mapa_adesao:
            for r in fetch_all(lambda: db.table("adesao_escolas").select("adesao_id, escola_id").in_("adesao_id", list(mapa_adesao)).order("adesao_id")):
                esperadas.setdefault(mapa_adesao[r["adesao_id"]], set()).add(str(r["escola_id"]))
        todas_ids = {i for v in esperadas.values() for i in v}
        nomes_escolas = {}
        for i in range(0, len(todas_ids), 100):
            for r in db.table("escolas").select("id, nome").in_("id", list(todas_ids)[i:i + 100]).execute().data or []:
                nomes_escolas[str(r["id"])] = r["nome"]

        prazos_col = {d["nome"]: d["prazo"] for d in docs_projeto}
        municipios = []
        for mid, e in sorted(liberados.items(), key=lambda kv: (nomes.get(kv[0]) or "")):
            esp = sorted(esperadas.get(mid, set()), key=lambda i: nomes_escolas.get(i, ""))
            cel = {}
            for c in colunas:
                itens = entregas.get((mid, c["nome"])) or []
                if itens:
                    ult = max(itens, key=lambda x: str(x.get("created_at")))
                    por_escola = {}
                    for d in itens:
                        ids_d = ([str(d["escola_id"])] if d.get("escola_id") else []) + [str(x) for x in (d.get("escolas_ids") or [])]
                        if not ids_d:
                            ids_d = list(esp)  # envio do município vale para todas as escolas
                        for i in ids_d:
                            por_escola[i] = {"enviado_em": d.get("created_at"), "link": d.get("drive_file_link") or d.get("link_externo")}
                    prazo_col = prazos_col.get(c["nome"])
                    for i, info in por_escola.items():
                        info["fora_prazo"] = _dias_atraso(prazo_col, info.get("enviado_em")) > 0
                    cel[c["nome"]] = {
                        "total": len(itens), "enviado_em": ult.get("created_at"),
                        "fora_prazo": _dias_atraso(prazo_col, ult.get("created_at")) > 0,
                        "dias_atraso": _dias_atraso(prazo_col, ult.get("created_at")),
                        "link": ult.get("drive_file_link") or ult.get("link_externo"),
                        "escolas": por_escola,
                    }
            municipios.append({
                "id": mid, "nome": nomes.get(mid), "coordenador": e.get("responsavel_nome"), "entregas": cel,
                "escolas": [{"id": i, "nome": nomes_escolas.get(i, "Escola")} for i in esp],
            })
        resultado_entregas = {"colunas": colunas, "municipios": municipios}
        if len(_CACHE_RESUMO) > 100:
            _CACHE_RESUMO.clear()
        _CACHE_RESUMO[chave_entregas] = (time.time(), resultado_entregas)
        return jsonify(resultado_entregas)
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


# ---------- Lembrete por e-mail de entregas atrasadas ----------
# Fica DESLIGADO até existir a variável LEMBRETES_ATIVOS=1 (e o e-mail estar configurado).
def _lembretes_ativos() -> bool:
    return os.environ.get("LEMBRETES_ATIVOS") == "1" and email_configurado()


def _pendencias_atrasadas(db, grade):
    """Municípios com documento de prazo vencido e não entregue (ou entregue só para parte das escolas)."""
    pessoas, _sem = _perfis_destinatarios(db, ["municipio"], "coordenador")
    por_municipio = {}
    for p in pessoas:
        por_municipio.setdefault(p["municipio_id"], []).append(p)
    itens = []
    for m in grade["municipios"]:
        faltas = []
        for c in grade["colunas"]:
            if not c["atrasado"]:
                continue
            envio = m["entregas"].get(c["nome"])
            completo = bool(envio) and all(x["id"] in envio.get("escolas", {}) for x in m["escolas"])
            if not completo:
                faltas.append(c["nome"])
        if faltas:
            itens.append({"municipio_id": m["id"], "municipio": m["nome"], "pendencias": faltas,
                          "destinatarios": [{"nome": p["nome"], "email": p["email"]} for p in por_municipio.get(m["id"], [])]})
    return itens


@app.route("/api/admin/lembretes", methods=["GET", "POST"])
def lembretes_de_entregas():
    """GET: quem receberia o lembrete. POST {municipio_ids}: envia (só se estiver ativado)."""
    resposta = entregas_por_municipio()  # mesma regra da tela Entregas (já confere login e perfil)
    if isinstance(resposta, tuple):
        return resposta
    try:
        itens = _pendencias_atrasadas(get_client(), resposta.get_json())
        meus = _alcance_certificados(*require_user())[1]  # None = administrador (todos)
        if meus is not None:
            itens = [i for i in itens if int(i["municipio_id"]) in meus]
        if request.method == "GET":
            exemplo = None
            if itens:
                i = itens[0]
                nome = i["destinatarios"][0]["nome"] if i["destinatarios"] else "Coordenador(a)"
                assunto, texto, _html = montar_lembrete(nome, i["municipio"], i["pendencias"], url_base())
                exemplo = {"assunto": assunto, "texto": texto}
            return jsonify({"ativo": _lembretes_ativos(), "itens": itens, "exemplo": exemplo})
        if not _lembretes_ativos():
            return jsonify({"error": "O envio de lembretes está desligado."}), 400
        escolhidos = {str(x) for x in ((request.get_json(silent=True) or {}).get("municipio_ids") or [])[:5]}
        enviados, erros = 0, 0
        for i in itens:
            if str(i["municipio_id"]) not in escolhidos:
                continue
            for d in i["destinatarios"]:
                try:
                    assunto, texto, html = montar_lembrete(d["nome"], i["municipio"], i["pendencias"], url_base())
                    enviar_email(d["email"], assunto, texto, html)
                    enviados += 1
                except Exception:  # noqa: BLE001 - um e-mail com problema não para os outros
                    erros += 1
        return jsonify({"enviados": enviados, "erros": erros})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.post("/api/admin/relatorio-final/pdf")
def relatorio_final_pdf():
    """Devolve o relatório final já em PDF."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    dados = request.get_json(silent=True) or {}
    try:
        db = get_client()
        fotos = []
        for f in (dados.get("fotos") or [])[:6]:
            file_id = str(f.get("id") or "")
            # só fotos que pertencem a um documento do sistema
            if not file_id or not db.table("documentos").select("id").eq("drive_file_id", file_id).limit(1).execute().data:
                continue
            try:
                imagem = baixar_miniatura(file_id)
            except Exception as e:  # noqa: BLE001 - uma foto com problema não impede o relatório
                print(f"[relatorio] {file_id}: {e}")
                imagem = None
            if imagem:
                fotos.append((imagem[0], f.get("titulo") or ""))
        return Response(gerar_pdf_relatorio(dados, fotos), mimetype="application/pdf",
                        headers={"Content-Disposition": 'inline; filename="relatorio-final.pdf"'})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.get("/api/admin/relatorio-final")
def relatorio_final():
    """Frequência e ações pedagógicas por município, na edição ativa (o resto do relatório vem de outras consultas)."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    try:
        db = get_client()
        ciclo_id = _ciclo_ativo_id(db)
        if not ciclo_id:
            return jsonify({"edicao": "", "frequencia": {}, "acoes": {}})
        ciclo = (db.table("ciclos").select("*").eq("id", ciclo_id).limit(1).execute().data or [{}])[0]

        frequencia = {}
        profs = fetch_all(lambda: db.table("frequencia_professores").select("id, municipio_id").eq("ciclo_id", ciclo_id).order("id"))
        dono = {}
        for p in profs:
            f = frequencia.setdefault(str(p["municipio_id"]), {"professores": 0, "presencas": [0, 0, 0, 0]})
            f["professores"] += 1
            dono[p["id"]] = str(p["municipio_id"])
        ids = list(dono)
        for i in range(0, len(ids), 100):
            for x in fetch_all(lambda: db.table("frequencia_presencas").select("professor_id, formacao").in_("professor_id", ids[i:i + 100]).order("professor_id").order("formacao")):
                n = int(x["formacao"])
                if 1 <= n <= 4:
                    frequencia[dono[x["professor_id"]]]["presencas"][n - 1] += 1

        tipos = {t["id"]: t["nome"] for t in (db.table("acoes_pedagogicas").select("id, nome, exige_pdf").execute().data or []) if not t.get("exige_pdf")}
        acoes = {}
        if tipos:
            colunas = "id, municipio_id, ciclo_id, acao_pedagogica_id, acao_evento, finalidade, data_realizacao, drive_file_id, drive_file_link, link_externo"
            for d in fetch_all(lambda: db.table("documentos").select(colunas).in_("acao_pedagogica_id", list(tipos)).order("id")):
                if d.get("ciclo_id") and d["ciclo_id"] != ciclo_id:
                    continue
                acoes.setdefault(str(d["municipio_id"]), []).append({
                    "titulo": d.get("acao_evento") or d.get("finalidade") or tipos[d["acao_pedagogica_id"]],
                    "tipo": tipos[d["acao_pedagogica_id"]], "data": d.get("data_realizacao"),
                    "drive_file_id": d.get("drive_file_id"), "drive_file_link": d.get("drive_file_link"), "link_externo": d.get("link_externo"),
                })
        return jsonify({"edicao": str(ciclo.get("ano") or ciclo.get("nome") or ""), "frequencia": frequencia, "acoes": acoes})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.post("/api/documentos/lido")
def marcar_documento_lido():
    """O administrador abriu/validou o documento: guarda quando foi lido (o Apoiador de Visitas vê essa data)."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    documento_id = (request.get_json(force=True, silent=True) or {}).get("documento_id")
    if not documento_id:
        return jsonify({"error": "documento_id é obrigatório."}), 400
    try:
        get_client().table("documentos").update({"lido_admin_em": datetime.now(timezone.utc).isoformat()}).eq("id", documento_id).is_("lido_admin_em", "null").execute()
        return jsonify({"ok": True})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.get("/api/meus-prazos")
def meus_prazos():
    """?municipio_id= -> prazo e situação de cada documento do projeto para o município (usado no quadro do coordenador)."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, _ = auth
    perfil = carregar_perfil(user)
    try:
        mid = int(request.args.get("municipio_id") or 0)
    except ValueError:
        mid = 0
    permitidos = perfil.get("municipios_ids")
    if not mid or (perfil.get("role") != "admin" and permitidos is not None and mid not in permitidos):
        return jsonify({"error": "Sem permissão para este município."}), 403
    try:
        db = get_client()
        hoje = _hoje_br()
        ciclo_id = _ciclo_ativo_id(db)
        grupos = db.table("acoes_pedagogicas").select("id").eq("exige_pdf", True).execute().data or []
        ids_grupos = [g["id"] for g in grupos]
        enviados = {}  # subtipo -> ids das escolas com envio
        para_todas = set()  # subtipos enviados sem escola (valem para todas)
        tem_envio = set()
        enviado_tarde = set()  # subtipos com algum envio depois do prazo
        prazos_por_nome = {x["nome"]: x["prazo"] for x in _documentos_projeto()}
        if ids_grupos:
            def consulta():
                return db.table("documentos").select("id, subtipo, escola_id, escolas_ids, ciclo_id, arquivado, created_at").in_("acao_pedagogica_id", ids_grupos).eq("municipio_id", mid).order("id")
            for d in fetch_all(consulta):
                if (ciclo_id and d.get("ciclo_id") and d["ciclo_id"] != ciclo_id) or not d.get("subtipo") or d.get("arquivado"):
                    continue
                tem_envio.add(d["subtipo"])
                if _dias_atraso(prazos_por_nome.get(d["subtipo"]), d.get("created_at")) > 0:
                    enviado_tarde.add(d["subtipo"])
                alvo = enviados.setdefault(d["subtipo"], set())
                if d.get("escola_id"):
                    alvo.add(str(d["escola_id"]))
                alvo.update(str(x) for x in (d.get("escolas_ids") or []))
                if not d.get("escola_id") and not d.get("escolas_ids"):
                    para_todas.add(d["subtipo"])  # envio do município: vale para todas as escolas
        # escolas esperadas = as da adesão aprovada do ciclo (sem adesão, só vale ter algum envio)
        esperadas = set()
        q = db.table("adesoes").select("id").eq("status", "aprovada").eq("municipio_id", mid)
        if ciclo_id:
            q = q.eq("ciclo_id", ciclo_id)
        ades = [a["id"] for a in q.execute().data or []]
        if ades:
            for r in db.table("adesao_escolas").select("escola_id").in_("adesao_id", ades).execute().data or []:
                esperadas.add(str(r["escola_id"]))
        saida = []
        for d in _documentos_projeto():
            nome = d["nome"]
            feitas = enviados.get(nome, set()) & esperadas if esperadas else enviados.get(nome, set())
            if nome in para_todas:
                feitas = set(esperadas)
            completo = (len(feitas) >= len(esperadas)) if esperadas else (nome in tem_envio)
            if completo and nome not in tem_envio:
                completo = False
            aberto = d["abre"] <= hoje
            dias = (d["prazo"] - hoje).days if d["prazo"] else None
            if completo:
                situacao = "enviado"
            elif not aberto:
                situacao = "fechado"
            elif dias is not None and dias < 0:
                situacao = "atrasado"
            elif dias is not None and dias <= 7:
                situacao = "vence_logo"
            else:
                situacao = "em_dia"
            saida.append({
                "nome": nome, "abre": d["abre"].isoformat(), "prazo": d["prazo"].isoformat() if d["prazo"] else None,
                "situacao": situacao, "dias": dias, "enviadas": len(feitas), "total_escolas": len(esperadas),
                "fora_do_prazo": nome in enviado_tarde,
            })
        return jsonify({"documentos": saida})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.post("/api/admin/prazos-documentos")
def prazos_documentos_salvar():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    from datetime import date
    corpo = request.get_json(silent=True) or {}
    itens = corpo.get("itens") or []
    ciclo_id = corpo.get("ciclo_id") or _ciclo_ativo_id(get_client())
    if not ciclo_id:
        return jsonify({"error": "Ative uma edição antes de salvar os prazos."}), 400
    nomes = {d["nome"] for d in DOCUMENTOS_PROJETO}
    linhas, vazios = [], []
    try:
        for i in itens:
            if i.get("nome") not in nomes:
                continue
            if not i.get("abre_em"):
                if i.get("prazo"):
                    return jsonify({"error": f"{i['nome']}: preencha também o mês em que fica disponível."}), 400
                vazios.append(i["nome"])
                continue
            abre = date.fromisoformat(str(i["abre_em"])[:10])
            prazo = date.fromisoformat(str(i["prazo"])[:10]) if i.get("prazo") else None
            if prazo and prazo < abre:
                return jsonify({"error": f"{i['nome']}: o prazo não pode ser antes de abrir."}), 400
            linhas.append({"ciclo_id": ciclo_id, "nome": i["nome"], "abre_em": abre.isoformat(), "prazo": prazo.isoformat() if prazo else None})
    except ValueError:
        return jsonify({"error": "Data inválida."}), 400
    try:
        db = get_client()
        if linhas:
            db.table("prazos_edicao").upsert(linhas, on_conflict="ciclo_id,nome").execute()
        if vazios:
            db.table("prazos_edicao").delete().eq("ciclo_id", ciclo_id).in_("nome", vazios).execute()
        _CACHE_RESUMO.clear()
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": "Não consegui salvar. Rode no Supabase o arquivo sql/migration_prazos_por_edicao.sql. (" + str(e) + ")"}), 500
    return jsonify({"ok": True})


# ------------------------------------------------------------
# AÇÕES PEDAGÓGICAS (Acolhimento, Meditação, Hora do Conto, Relatório...)
# ------------------------------------------------------------
@app.get("/api/acoes-pedagogicas")
def listar_acoes_pedagogicas():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    _, jwt = auth

    try:
        db = get_db(jwt)
        acoes = (
            db.table("acoes_pedagogicas").select("*").eq("ativo", True)
            .order("ordem", nullsfirst=False).order("nome").execute().data
        )
        # "Documentos" (PDF): só aparecem os tipos cuja época já chegou, cada um com o seu prazo
        abertos = _documentos_projeto_abertos()
        for a in acoes:
            if a.get("exige_pdf"):
                a["subtipos"] = [x["nome"] for x in abertos]
                a["subtipos_info"] = abertos
        return jsonify(acoes)
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ------------------------------------------------------------
# VALORES (no banco, tabela "projetos": Paz, Amor, Verdade, Ação correta, Não violência)
# ------------------------------------------------------------
@app.get("/api/projetos")
def listar_projetos():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    _, jwt = auth

    try:
        db = get_db(jwt)
        projetos = (
            db.table("projetos").select("*").eq("ativo", True)  # valores antigos (Agrinho etc.) ficam de fora
            .order("ordem", nullsfirst=False).order("nome").execute().data
        )
        return jsonify(projetos)
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.post("/api/projetos")
def salvar_projeto():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth

    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores podem editar projetos."}), 403

    body = request.get_json(force=True, silent=True) or {}
    nome = (body.get("nome") or "").strip()
    descricao = (body.get("descricao") or "").strip() or None
    projeto_id = body.get("id")
    cor = (body.get("cor") or "").strip() or None

    if not nome:
        return jsonify({"error": "Nome é obrigatório."}), 400
    if cor and not re.fullmatch(r"#[0-9a-fA-F]{6}", cor):
        return jsonify({"error": "A cor precisa estar no formato #RRGGBB (ex.: #8E5BB5)."}), 400

    try:
        db = get_client()
        payload = {"nome": nome, "descricao": descricao}
        if cor:
            payload["cor"] = cor
        if projeto_id:
            payload["id"] = projeto_id
        saved = db.table("projetos").upsert(payload, on_conflict="id").execute().data
        return jsonify(saved)
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.delete("/api/projetos")
def excluir_projeto():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth

    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores podem excluir projetos."}), 403

    projeto_id = request.args.get("id")
    if not projeto_id:
        return jsonify({"error": "Parâmetro 'id' é obrigatório."}), 400

    try:
        db = get_client()
        deleted = db.table("projetos").delete().eq("id", projeto_id).execute().data
        registrar_auditoria(user, "Excluiu projeto", "projeto", projeto_id)
        return jsonify(deleted)
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ------------------------------------------------------------
# CICLOS (cada ano é um ciclo/edição do Projeto Valores Humanos)
# ------------------------------------------------------------
def _ciclos_publicos():
    """Lista de ciclos, do mais recente para o mais antigo (sem exigir login)."""
    return (
        get_client().table("ciclos").select("id, nome, data_inicio, data_fim, ativo")
        .order("data_inicio", desc=True).execute().data or []
    )


@app.get("/api/ciclos")
def listar_ciclos():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    try:
        return jsonify(_ciclos_publicos())
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.post("/api/ciclos")
def salvar_ciclo():
    """Cria ou edita um ciclo. Com ativo=true, os outros ciclos deixam de ser o ativo."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores podem editar edições."}), 403

    body = request.get_json(force=True, silent=True) or {}
    ciclo_id = body.get("id")
    nome = (body.get("nome") or "").strip()
    inicio = (body.get("data_inicio") or "").strip()
    fim = (body.get("data_fim") or "").strip()
    ativo = bool(body.get("ativo"))

    if not nome or not inicio or not fim:
        return jsonify({"error": "Informe o nome, a data de início e a data de fim da edição."}), 400
    if not data_realizacao_valida(inicio) or not data_realizacao_valida(fim):
        return jsonify({"error": "Data inválida. Confira o ano (ex.: 2027)."}), 400
    if fim < inicio:
        return jsonify({"error": "A data de fim não pode ser antes da data de início."}), 400

    try:
        db = get_client()
        if ativo:
            # o índice único só aceita um ativo: desliga os outros antes
            consulta = db.table("ciclos").update({"ativo": False}).eq("ativo", True)
            if ciclo_id:
                consulta = consulta.neq("id", ciclo_id)
            consulta.execute()
        payload = {"nome": nome, "data_inicio": inicio, "data_fim": fim, "ativo": ativo}
        if ciclo_id:
            payload["id"] = ciclo_id
        salvo = db.table("ciclos").upsert(payload, on_conflict="id").execute().data
        _CACHE_FEED.clear()
        _CACHE_ESCOLAS.clear()
        _CACHE_GERAL.clear()
        limpar_caches_perfil()
        return jsonify(salvo)
    except Exception as e:
        mensagem = str(e)
        if "uq_ciclos_um_ativo" in mensagem:
            mensagem = "Já existe uma edição ativa. Tente de novo."
        return jsonify({"error": mensagem}), 500


@app.delete("/api/ciclos")
def excluir_ciclo():
    """Só exclui ciclos que ainda não têm nenhum documento."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores podem excluir edições."}), 403

    ciclo_id = request.args.get("id")
    if not ciclo_id:
        return jsonify({"error": "Parâmetro 'id' é obrigatório."}), 400
    try:
        db = get_client()
        usados = db.table("documentos").select("id", count="exact").eq("ciclo_id", ciclo_id).limit(1).execute()
        if (usados.count or 0) > 0:
            return jsonify({"error": "Esta edição já tem documentos e não pode ser excluída."}), 400
        db.table("ciclos").delete().eq("id", ciclo_id).execute()
        registrar_auditoria(user, "Excluiu edição", "ciclo", ciclo_id)
        return jsonify({"ok": True})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ------------------------------------------------------------
# ESCOLAS DO PROGRAMA (nem todas participam: o admin marca por ciclo)
# ------------------------------------------------------------
def _ciclo_ativo_ou_recente():
    """Ciclo ativo; se não houver nenhum, o mais recente (None se não existir ciclo)."""
    db = get_client()
    linhas = db.table("ciclos").select("id").eq("ativo", True).limit(1).execute().data or []
    if not linhas:
        linhas = db.table("ciclos").select("id").order("data_inicio", desc=True).limit(1).execute().data or []
    return linhas[0]["id"] if linhas else None


def _ciclo_ativo_id(db):
    linhas = db.table("ciclos").select("id").eq("ativo", True).limit(1).execute().data or []
    return linhas[0]["id"] if linhas else None


def _escolas_por_ids(db, ids, colunas="*", lote=100):
    """Busca só as escolas pedidas (em lotes, ao mesmo tempo) — sem varrer a tabela inteira."""
    ids = list(ids)
    if not ids:
        return []
    lotes = [ids[i:i + lote] for i in range(0, len(ids), lote)]

    def buscar(parte):
        return _com_tentativas(lambda: db.table("escolas").select(colunas).eq("tipo", TIPO_ESCOLA_PAINEL).in_("id", parte).execute()).data or []

    linhas = []
    try:
        with _VAGAS_PARALELO:
            with ThreadPoolExecutor(max_workers=3) as pool:
                for resultado in pool.map(buscar, lotes):
                    linhas.extend(resultado)
    except Exception as erro:  # noqa: BLE001
        print(f"[escolas] busca em paralelo falhou ({erro}); usando o modo sequencial")
        linhas = []
        for parte in lotes:
            linhas.extend(buscar(parte))
    return linhas


def _resumo_programa_por_municipio(ciclo_id):
    """{municipio_id (texto): quantidade de escolas no programa}. Guardado por 60 s; limpo ao salvar."""

    def calcular():
        db = get_client()
        try:
            return get_client().rpc("escolas_programa_por_municipio", {"p_ciclo_id": ciclo_id}).execute().data or {}
        except Exception as erro_rpc:
            print(f"[escolas-participantes] função indisponível, usando modo lento: {erro_rpc}")
            ids = _ids_escolas_no_ciclo(db, ciclo_id)
            por_municipio = {}
            for e in _escolas_por_ids(db, ids, "id, municipio_id"):
                chave = str(e["municipio_id"])
                por_municipio[chave] = por_municipio.get(chave, 0) + 1
            return por_municipio

    return _em_cache(f"resumo_programa|{ciclo_id}", 60, calcular)


def _municipios_contemplados(db=None):
    """IDs dos municípios que já têm escolas no programa do ciclo ativo.

    Só neles é permitido cadastrar Coordenador ou Apoiador.
    """
    db = db or get_client()
    ciclo_id = _ciclo_ativo_id(db)
    if not ciclo_id:
        return set()
    return {int(k) for k, qtd in _resumo_programa_por_municipio(ciclo_id).items() if qtd}


def _municipios_com_adesao_aprovada(db, ciclo_id=None):
    """IDs dos municípios com termo de adesão aprovado na edição (a ativa, se não vier outra)."""
    ciclo_id = ciclo_id or _ciclo_ativo_id(db)
    if not ciclo_id:
        return set()
    linhas = db.table("adesoes").select("municipio_id").eq("ciclo_id", ciclo_id).eq("status", "aprovada").execute().data or []
    return {int(l["municipio_id"]) for l in linhas if l.get("municipio_id")}


def _adesoes_que_reservam(db, linhas):
    """Tira da lista as adesões ainda não aprovadas de coordenador desativado: o município volta a ficar livre."""
    inativos = _ids_inativos(db)
    return [l for l in linhas if l.get("status") == "aprovada" or l.get("coordenador_id") not in inativos]


def _ids_escolas_no_ciclo(db, ciclo_id, municipio_id=None):
    """IDs das escolas incluídas no programa neste ciclo (de um município, ou de todos)."""
    if not municipio_id:
        linhas = fetch_all(
            lambda: db.table("escolas_ciclos").select("escola_id").eq("ciclo_id", ciclo_id).order("escola_id")
        )
        return [l["escola_id"] for l in linhas]
    do_municipio = [
        e["id"] for e in fetch_all(lambda: db.table("escolas").select("id").eq("municipio_id", municipio_id).eq("tipo", TIPO_ESCOLA_PAINEL).order("id"))
    ]
    encontrados = []
    for i in range(0, len(do_municipio), 100):  # em lotes, para não estourar o tamanho da URL
        encontrados += (
            db.table("escolas_ciclos").select("escola_id")
            .eq("ciclo_id", ciclo_id).in_("escola_id", do_municipio[i:i + 100]).execute().data or []
        )
    return [l["escola_id"] for l in encontrados]


def _escolas_com_termo_assinado(db, ciclo_id):
    """IDs das escolas que constam num termo de adesão do ciclo já assinado por TODOS os signatários
    (pedido de assinatura 'concluido'). Essas escolas não podem sair do programa."""
    ades = fetch_all(lambda: db.table("adesoes").select("id").eq("ciclo_id", ciclo_id).order("id"))
    ids_ades = [a["id"] for a in ades]
    assinadas = set()
    for i in range(0, len(ids_ades), 100):
        lote = ids_ades[i:i + 100]
        for r in db.table("assinatura_pedidos").select("adesao_id").eq("status", "concluido").in_("adesao_id", lote).execute().data or []:
            assinadas.add(r["adesao_id"])
    bloqueadas = set()
    lista = list(assinadas)
    for i in range(0, len(lista), 100):
        lote = lista[i:i + 100]
        for r in fetch_all(lambda: db.table("adesao_escolas").select("escola_id").in_("adesao_id", lote).order("escola_id")):
            bloqueadas.add(str(r["escola_id"]))
    return bloqueadas


@app.get("/api/escolas-participantes")
def listar_escolas_participantes():
    """?ciclo_id=&municipio_id= -> ids das escolas do programa. ?resumo=1 -> quantidade por município."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    _, jwt = auth

    try:
        db = get_db(jwt)
        ciclo_id = request.args.get("ciclo_id") or _ciclo_ativo_id(db)
        if not ciclo_id:
            return jsonify({"ciclo_id": None, "escola_ids": [], "por_municipio": {}})

        if request.args.get("bloqueadas") == "1":
            return jsonify({"ciclo_id": ciclo_id, "escola_ids": sorted(_escolas_com_termo_assinado(get_client(), ciclo_id))})

        if request.args.get("resumo") == "1":
            por_municipio = _resumo_programa_por_municipio(ciclo_id)
            return jsonify({"ciclo_id": ciclo_id, "por_municipio": por_municipio, "total": sum(por_municipio.values()),
                            "adesao_aprovada": sorted(_municipios_com_adesao_aprovada(get_client(), ciclo_id))})

        municipio_id = request.args.get("municipio_id")
        return jsonify({"ciclo_id": ciclo_id, "escola_ids": _ids_escolas_no_ciclo(db, ciclo_id, municipio_id)})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.post("/api/escolas-participantes")
def salvar_escolas_participantes():
    """Admin: inclui (participa=true) ou tira (participa=false) escolas do programa num ciclo."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores podem escolher as escolas do programa."}), 403

    body = request.get_json(force=True, silent=True) or {}
    ciclo_id = body.get("ciclo_id")
    escola_ids = [i for i in (body.get("escola_ids") or []) if i]
    participa = bool(body.get("participa"))
    if not ciclo_id:
        return jsonify({"error": "Escolha a edição."}), 400
    if not escola_ids:
        return jsonify({"error": "Nenhuma escola informada."}), 400
    if len(escola_ids) > 3000:
        return jsonify({"error": "Escolha no máximo 3000 escolas por vez."}), 400

    try:
        db = get_client()
        if not (db.table("ciclos").select("id").eq("id", ciclo_id).limit(1).execute().data or []):
            return jsonify({"error": "Edição não encontrada."}), 400

        if not participa:
            travadas = _escolas_com_termo_assinado(db, ciclo_id) & {str(e) for e in escola_ids}
            if travadas:
                return jsonify({"error": (
                    "Esta escola consta num termo de adesão já assinado por todos e não pode sair do programa."
                    if len(travadas) == 1 else
                    f"{len(travadas)} das escolas escolhidas constam em termos de adesão já assinados por todos e não podem sair do programa."
                ), "escola_ids_bloqueadas": sorted(travadas)}), 409

        com_documentos = set()
        for i in range(0, len(escola_ids), 100):
            lote = escola_ids[i:i + 100]
            if participa:
                db.table("escolas_ciclos").upsert(
                    [{"escola_id": e, "ciclo_id": ciclo_id} for e in lote],
                    on_conflict="escola_id,ciclo_id",
                    ignore_duplicates=True,
                ).execute()
            else:
                db.table("escolas_ciclos").delete().eq("ciclo_id", ciclo_id).in_("escola_id", lote).execute()
                docs = (
                    db.table("documentos").select("escola_id")
                    .eq("ciclo_id", ciclo_id).in_("escola_id", lote).execute().data or []
                )
                com_documentos |= {d["escola_id"] for d in docs}
        _municipios_cache.clear()
        _CACHE_RESUMO.clear()
        _CACHE_ESCOLAS.clear()
        _CACHE_GERAL.clear()
        return jsonify({"ok": True, "participa": participa, "total": len(escola_ids), "com_documentos": len(com_documentos)})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ------------------------------------------------------------
# ESCOLAS
# ------------------------------------------------------------
@app.get("/api/escolas")
def listar_escolas():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth

    try:
        db = get_db(jwt)
        municipio_id = request.args.get("municipio_id")
        so_programa = request.args.get("participantes") == "1"

        def build_query(com_total=False):
            query = (
                db.table("escolas").select(COLUNAS_ESCOLA, count="exact")
                if com_total
                else db.table("escolas").select(COLUNAS_ESCOLA)
            )
            query = query.eq("tipo", TIPO_ESCOLA_PAINEL)
            if municipio_id:
                query = query.eq("municipio_id", municipio_id)
            return query.order("nome").order("id")

        if so_programa:
            # só as escolas marcadas como participantes no ciclo (padrão: o ciclo ativo):
            # busca primeiro os ids marcados e depois só essas escolas, sem varrer a tabela toda
            ciclo_id = request.args.get("ciclo_id") or _ciclo_ativo_id(db)
            if not ciclo_id:
                return jsonify([])
            ids = _ids_escolas_no_ciclo(db, ciclo_id, municipio_id)
            # coordenador: só as escolas da adesão aprovada do município (as que o administrador liberou)
            if municipio_id and _eh_coordenador(user):
                try:
                    ades = get_client().table("adesoes").select("id").eq("ciclo_id", ciclo_id).eq("municipio_id", municipio_id).eq("status", "aprovada").execute().data or []
                    if ades:
                        liberadas = {str(r["escola_id"]) for r in (get_client().table("adesao_escolas").select("escola_id").in_("adesao_id", [a["id"] for a in ades]).execute().data or [])}
                        ids = [i for i in ids if str(i) in liberadas]
                except Exception as erro_adesao:  # noqa: BLE001
                    print(f"[escolas] não consegui filtrar pela adesão: {erro_adesao}")
            escolas = _escolas_por_ids(db, ids)
            escolas.sort(key=lambda e: ((e.get("nome") or "").lower(), str(e["id"])))
            return jsonify(escolas)

        # 10 mil escolas = ~11 páginas: buscadas ao mesmo tempo, não uma por vez.
        # O resultado fica guardado por 5 min (a chave inclui o que a pessoa pode ver).
        permitidos = None if DEV_SKIP_AUTH else carregar_perfil(user)["municipios_ids"]
        quem = "todos" if permitidos is None else ",".join(str(i) for i in permitidos) or "nenhum"
        chave = f"{municipio_id or ''}|{quem}"
        em_cache = _CACHE_ESCOLAS.get(chave)
        if em_cache and (time.time() - em_cache[0]) < ESCOLAS_CACHE_TTL:
            return jsonify(em_cache[1])
        escolas = fetch_all_paralelo(build_query)
        if len(_CACHE_ESCOLAS) > 50:
            _CACHE_ESCOLAS.clear()
        _CACHE_ESCOLAS[chave] = (time.time(), escolas)
        return jsonify(escolas)
    except Exception as e:
        return jsonify({"error": str(e)}), 500


def _norm_nome(texto):
    """Nome sem acento, minúsculo e com espaços únicos — para achar escola repetida."""
    sem_acento = unicodedata.normalize("NFD", str(texto or "")).encode("ascii", "ignore").decode()
    return " ".join(sem_acento.lower().split())


def _nome_escola_valido(valor):
    """Devolve (nome_limpo, erro)."""
    nome = " ".join(str(valor or "").split())
    if len(nome) < 3:
        return None, "Informe o nome da escola (mínimo de 3 letras)."
    if len(nome) > 200:
        return None, "Nome muito longo (máximo de 200 caracteres)."
    return nome, None


@app.post("/api/escolas")
def criar_escola():
    """Cadastra uma escola. Admin: qualquer município. Responsável municipal: só o próprio
    (garantido pela policy de INSERT do banco — sql/migration_escolas_cadastro.sql).
    A escola nova já entra no programa do ciclo ativo."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    _, jwt = auth

    body = request.get_json(force=True, silent=True) or {}
    municipio_id = body.get("municipio_id")
    if not municipio_id:
        return jsonify({"error": "Escolha o município da escola."}), 400
    nome, erro_nome = _nome_escola_valido(body.get("nome"))
    if erro_nome:
        return jsonify({"error": erro_nome}), 400

    tipo = (body.get("tipo") or "").strip() or None
    if tipo and len(tipo) > 40:
        return jsonify({"error": "Tipo muito longo."}), 400
    endereco = (body.get("endereco") or "").strip()
    if len(endereco) > 300:
        return jsonify({"error": "Endereço muito longo (máximo de 300 caracteres)."}), 400
    try:
        latitude = _coordenada(body.get("latitude"), 90, "Latitude")
        longitude = _coordenada(body.get("longitude"), 180, "Longitude")
    except ValueError as e:
        return jsonify({"error": str(e)}), 400
    if (latitude is None) != (longitude is None):
        return jsonify({"error": "Informe latitude e longitude juntas (ou deixe as duas vazias)."}), 400

    try:
        db = get_db(jwt)
        existentes = fetch_all(lambda: db.table("escolas").select("id, nome").eq("municipio_id", municipio_id).order("id"))
        if any(_norm_nome(e["nome"]) == _norm_nome(nome) for e in existentes):
            return jsonify({"error": "Já existe uma escola com esse nome neste município. Procure na lista e use Editar."}), 409

        criadas = db.table("escolas").insert({
            "municipio_id": municipio_id,
            "nome": nome,
            "tipo": tipo,
            "endereco": endereco or None,
            "latitude": latitude,
            "longitude": longitude,
        }).execute().data
        if not criadas:
            return jsonify({"error": "Não foi possível cadastrar a escola."}), 403
        escola = criadas[0]

        # escola nova entra no programa do ciclo ativo (o admin pode desmarcar depois)
        no_programa = False
        try:
            admin_db = get_client()
            ciclo_ativo = _ciclo_ativo_id(admin_db)
            if ciclo_ativo:
                admin_db.table("escolas_ciclos").upsert(
                    {"escola_id": escola["id"], "ciclo_id": ciclo_ativo},
                    on_conflict="escola_id,ciclo_id", ignore_duplicates=True,
                ).execute()
                no_programa = True
        except Exception as erro_programa:
            print(f"[escolas] escola criada, mas não entrou no programa do ciclo ativo: {erro_programa}")

        _municipios_cache.clear()

        _CACHE_RESUMO.clear()
        _CACHE_ESCOLAS.clear()
        _CACHE_GERAL.clear()
        return jsonify({**escola, "no_programa": no_programa}), 201
    except Exception as e:
        mensagem = str(e)
        if "row-level security" in mensagem or "42501" in mensagem:
            return jsonify({"error": "Você só pode cadastrar escolas do seu município."}), 403
        return jsonify({"error": mensagem}), 500


def _coordenada(valor, limite, rotulo):
    """Converte o valor recebido em float com 6 casas (ou None se vazio).

    Aceita número ou texto com vírgula decimal ("-3,4321"). Levanta ValueError
    com mensagem pronta para o usuário se não for um número válido.
    """
    if valor is None or (isinstance(valor, str) and not valor.strip()):
        return None
    try:
        numero = float(str(valor).strip().replace(",", "."))
    except ValueError:
        raise ValueError(f"{rotulo} inválida: use apenas números (ex.: -3.432100).")
    if numero != numero or abs(numero) > limite:  # NaN ou fora do intervalo possível
        raise ValueError(f"{rotulo} inválida: deve estar entre -{limite} e {limite}.")
    return round(numero, 6)


@app.put("/api/escolas")
def atualizar_escola():
    """Atualiza nome, tipo, endereço, latitude e longitude de UMA escola.

    Quem pode: admin (qualquer escola) e responsável municipal (só do próprio
    município). Isso é garantido pelo banco: policy de UPDATE + gatilho em
    sql/migration_escolas_cadastro.sql — aqui só aceitamos esses campos.
    """
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    _, jwt = auth

    body = request.get_json(force=True, silent=True) or {}
    escola_id = body.get("id")
    if not escola_id:
        return jsonify({"error": "Campo 'id' é obrigatório."}), 400

    try:
        endereco = (body.get("endereco") or "").strip()
        if len(endereco) > 300:
            return jsonify({"error": "Endereço muito longo (máximo de 300 caracteres)."}), 400
        latitude = _coordenada(body.get("latitude"), 90, "Latitude")
        longitude = _coordenada(body.get("longitude"), 180, "Longitude")
    except ValueError as e:
        return jsonify({"error": str(e)}), 400
    if (latitude is None) != (longitude is None):
        return jsonify({"error": "Informe latitude e longitude juntas (ou deixe as duas vazias)."}), 400

    payload = {"endereco": endereco or None, "latitude": latitude, "longitude": longitude}
    if "tipo" in body:
        tipo = (body.get("tipo") or "").strip()
        if len(tipo) > 40:
            return jsonify({"error": "Tipo muito longo."}), 400
        payload["tipo"] = tipo or None
    if "nome" in body:
        nome, erro_nome = _nome_escola_valido(body.get("nome"))
        if erro_nome:
            return jsonify({"error": erro_nome}), 400
        payload["nome"] = nome

    try:
        db = get_db(jwt)
        if "nome" in payload:
            atual = db.table("escolas").select("municipio_id, nome").eq("id", escola_id).limit(1).execute().data
            if not atual:
                return jsonify({"error": "Escola não encontrada ou sem permissão para editar."}), 404
            if _norm_nome(atual[0]["nome"]) != _norm_nome(payload["nome"]):
                outras = fetch_all(lambda: db.table("escolas").select("id, nome").eq("municipio_id", atual[0]["municipio_id"]).order("id"))
                if any(o["id"] != escola_id and _norm_nome(o["nome"]) == _norm_nome(payload["nome"]) for o in outras):
                    return jsonify({"error": "Já existe outra escola com esse nome neste município."}), 409
        atualizadas = db.table("escolas").update(payload).eq("id", escola_id).execute().data
        if not atualizadas:
            # a RLS esconde escolas de outros municípios: para o usuário, "não existe"
            return jsonify({"error": "Escola não encontrada ou sem permissão para editar."}), 404
        _CACHE_ESCOLAS.clear()
        _CACHE_GERAL.clear()  # o mapa público usa latitude/longitude: refaz na próxima visita
        return jsonify(atualizadas[0])
    except Exception as e:
        if "42501" in str(e) or "só pode alterar" in str(e):
            return jsonify({"error": "Você só pode editar escolas do seu município."}), 403
        return jsonify({"error": str(e)}), 500


@app.delete("/api/escolas")
def remover_escola():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth

    escola_id = request.args.get("id")
    if not escola_id:
        return jsonify({"error": "Parâmetro 'id' é obrigatório."}), 400

    try:
        db = get_db(jwt)
        deleted = db.table("escolas").delete().eq("id", escola_id).execute().data
        registrar_auditoria(user, "Excluiu escola", "escola", escola_id)
        return jsonify(deleted)
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ------------------------------------------------------------
# DOCUMENTOS
# ------------------------------------------------------------
@app.get("/api/documentos")
def listar_documentos():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth

    try:
        db = get_db(jwt)
        municipio_id = request.args.get("municipio_id")
        status = request.args.get("status")
        tipo_id = request.args.get("tipo_id")
        ciclo_id = request.args.get("ciclo_id")

        fila_analise = request.args.get("fila_analise") == "1"
        if fila_analise and not ciclo_id:  # a fila de análise é só da edição ativa
            ciclo_id = _ciclo_ativo_id(get_client())
        ids_docs = _ids_grupos_documentos(db) if fila_analise else []
        # o Apoiador de Visitas vê só o que ele enviou: filtra já no banco (antes baixava tudo e filtrava aqui)
        so_do_usuario = carregar_perfil(user).get("role") == "apoiador_visitas"

        def montar_query(somente_documentos=False):
            query = db.table("documentos").select("*, tipos_documento(nome), escolas(nome, endereco), acoes_pedagogicas(nome, exige_pdf)")
            if somente_documentos:
                if ciclo_id:
                    query = query.eq("ciclo_id", ciclo_id)
                return query.in_("acao_pedagogica_id", ids_docs).order("created_at", desc=True).order("id")
            if so_do_usuario:
                query = query.eq("responsavel_envio_id", user.id)
            if fila_analise:
                # o que o Apoiador de Visitas envia não entra na fila do Apoiador de Relatórios
                query = query.or_("origem.is.null,origem.neq.visita")
            if municipio_id:
                query = query.eq("municipio_id", municipio_id)
            if ciclo_id:
                query = query.eq("ciclo_id", ciclo_id)
            if status:
                query = query.eq("status", status)
            elif fila_analise:
                # pendentes + os que o Apoiador de Relatórios já analisou: estes continuam na aba "Analisados"
                # mesmo depois de o administrador aprovar (antes sumiam da lista ao sair de "pendente")
                query = query.or_("status.eq.pendente,analise_status.not.is.null")
            if tipo_id:
                query = query.eq("tipo_id", tipo_id)
            return query.order("created_at", desc=True).order("id")

        docs = fetch_all(montar_query)
        if fila_analise and ids_docs:
            # a fila do Apoiador de Relatórios inclui também os Documentos (PDF), que entram já "recebidos"
            vistos = {d["id"] for d in docs}
            docs += [d for d in fetch_all(lambda: montar_query(True)) if d["id"] not in vistos]
        if carregar_perfil(user).get("role") == "apoiador_visitas":
            # o Apoiador de Visitas vê só o que ele mesmo enviou (não o que o coordenador ou outros enviaram)
            docs = [d for d in docs if str(d.get("responsavel_envio_id") or "") == str(user.id)]
        if fila_analise:
            # o que o Apoiador de Visitas envia não passa pelo Apoiador de Relatórios: vai direto para o administrador
            docs = [d for d in docs if d.get("origem") != "visita"]

        # Nome de quem aprovou ("Aprovado por Geovana"); guardado por 5 min para não consultar a cada abertura
        ids_validadores = list(
            {d[campo] for d in docs for campo in ("validado_por", "analise_por") if d.get(campo)}
        )
        if ids_validadores:
            agora = time.time()
            nomes = {i: _CACHE_NOMES_PERFIS[i][0] for i in ids_validadores if i in _CACHE_NOMES_PERFIS and _CACHE_NOMES_PERFIS[i][1] > agora}
            faltando = [i for i in ids_validadores if i not in nomes]
            if faltando:
                perfis = get_client().table("perfis").select("id, nome").in_("id", faltando).execute().data or []
                for p in perfis:
                    nomes[p["id"]] = p["nome"]
                    _CACHE_NOMES_PERFIS[p["id"]] = (p["nome"], agora + 300)
            for d in docs:
                d["validado_por_nome"] = nomes.get(d.get("validado_por"))
                d["analise_por_nome"] = nomes.get(d.get("analise_por"))
        # Apoiador(es) de Relatórios do município de cada documento (para saber quem vai analisar)
        try:
            agora_ap = time.time()
            if _CACHE_APOIO_REL["exp"] < agora_ap:
                db_ap = get_client()
                aps = db_ap.table("perfis").select("id, nome").eq("role", "apoiador_relatorios").execute().data or []
                inativos_ap = _ids_inativos(db_ap)
                nomes_ap = {x["id"]: x["nome"] for x in aps if x["id"] not in inativos_ap}
                mapa = {}
                if nomes_ap:
                    for r in fetch_all(lambda: db_ap.table("perfil_municipios").select("perfil_id, municipio_id").in_("perfil_id", list(nomes_ap)).order("perfil_id")):
                        nm = nomes_ap.get(r["perfil_id"])
                        if nm:
                            mapa.setdefault(int(r["municipio_id"]), []).append(nm)
                _CACHE_APOIO_REL.update(mapa=mapa, exp=agora_ap + 300)
            for d in docs:
                if d.get("municipio_id") is not None:
                    d["apoio_relatorios_nomes"] = _CACHE_APOIO_REL["mapa"].get(int(d["municipio_id"]), [])
        except Exception:  # noqa: BLE001
            pass
        # Relatório / Lista / Portfólio do projeto: informa se foi enviado fora do prazo (e quantos dias depois)
        por_edicao = {}
        for d in docs:
            if not d.get("subtipo"):
                continue
            edicao = d.get("ciclo_id")
            if edicao not in por_edicao:
                por_edicao[edicao] = {x["nome"]: x["prazo"] for x in _documentos_projeto(edicao) if x["prazo"]}
            prazos_projeto = por_edicao[edicao]
            if d.get("subtipo") in prazos_projeto:
                d["dias_atraso"] = _dias_atraso(prazos_projeto[d["subtipo"]], d.get("created_at"))
        # documento valendo para várias escolas: devolve os nomes delas
        ids_multi = list({str(i) for d in docs for i in (d.get("escolas_ids") or [])})
        if ids_multi:
            nomes_esc = {}
            for i in range(0, len(ids_multi), 100):
                for r in get_client().table("escolas").select("id, nome").in_("id", ids_multi[i:i + 100]).execute().data or []:
                    nomes_esc[str(r["id"])] = r["nome"]
            for d in docs:
                if d.get("escolas_ids"):
                    d["escolas_nomes"] = [nomes_esc.get(str(i), "Escola") for i in d["escolas_ids"]]
        return jsonify(docs)
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.post("/api/documentos")
def criar_documento():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth

    body = request.get_json(force=True, silent=True) or {}

    required = ["municipio_id", "tipo_id", "data_realizacao"]
    missing = [f for f in required if not body.get(f)]
    if missing:
        return jsonify({"error": f"Campos obrigatórios faltando: {missing}"}), 400

    if not (body.get("drive_file_id") or body.get("link_externo")):
        return jsonify({"error": "É necessário um arquivo enviado ou um link externo."}), 400

    if not data_realizacao_valida(body.get("data_realizacao")):
        return jsonify({"error": "Data de realização inválida. Confira o ano (ex.: 2026)."}), 400

    # Cada perfil só envia para os municípios em que atua
    perfil_envio = carregar_perfil(user)
    if perfil_envio.get("role") == "apoiador_relatorios":
        return jsonify({"error": "O Apoiador de Relatórios analisa os documentos enviados; quem envia são o coordenador e o apoiador de visitas."}), 403
    permitidos = perfil_envio.get("municipios_ids")
    if permitidos is not None:
        try:
            municipio_ok = int(body["municipio_id"]) in permitidos
        except (TypeError, ValueError):
            municipio_ok = False
        if not municipio_ok:
            return jsonify({"error": "Você não tem permissão para enviar documentos para este município."}), 403

    acao_id = body.get("acao_pedagogica_id") or None
    subtipo = (body.get("subtipo") or "").strip() or None
    if not acao_id:
        return jsonify({"error": "Escolha a ação pedagógica realizada (Acolhimento, Meditação, Hora do Conto...)."}), 400

    eh_documento = False  # Documentos (PDF) não passam por aprovação: só ações pedagógicas (podem ir à galeria)
    try:
        db = get_db(jwt)
        if acao_id:
            acao = db.table("acoes_pedagogicas").select("nome, exige_pdf, subtipos").eq("id", acao_id).limit(1).execute().data
            if not acao:
                return jsonify({"error": "Ação pedagógica não encontrada."}), 400
            acao = acao[0]
            eh_documento = bool(acao.get("exige_pdf"))
            # PDF é só para Documentos; as ações pedagógicas usam Vídeo ou Imagem
            tipo_linha = db.table("tipos_documento").select("nome").eq("id", body["tipo_id"]).limit(1).execute().data or []
            tipo_nome = (tipo_linha[0]["nome"] if tipo_linha else "").strip().lower()
            if acao.get("exige_pdf") and tipo_nome != "pdf":
                return jsonify({"error": "Documentos (relatórios, ficha de frequência e portfólio) são enviados em PDF."}), 400
            if not acao.get("exige_pdf") and tipo_nome == "pdf":
                return jsonify({"error": f"A ação {acao['nome']} aceita só vídeo ou imagem. PDF é só para Documentos."}), 400
            if acao.get("exige_pdf") and perfil_envio.get("role") == "apoiador_visitas":
                subtipo = None  # o Apoiador de Visitas envia só "Relatório", sem escolher o tipo de formação
            elif acao.get("exige_pdf"):
                validos = [x["nome"] for x in _documentos_projeto_abertos()]
                if subtipo not in validos:
                    return jsonify({"error": "Escolha o tipo de documento na lista (só aparecem os que já estão no período de envio)."}), 400
            elif acao.get("subtipos"):
                if subtipo not in acao["subtipos"]:
                    return jsonify({"error": f"Escolha o tipo de documento: {', '.join(acao['subtipos'])}."}), 400
            else:
                subtipo = None
        else:
            subtipo = None
        # toda ação e todo documento se refere a uma escola do programa (não existe "não se aplica")
        # a escola é opcional: só as formações marcam escolas; os demais envios valem para o município
        if body.get("escola_id"):
            ciclo_do_envio = body.get("ciclo_id") or _ciclo_ativo_id(db)
            if ciclo_do_envio:
                participa = db.table("escolas_ciclos").select("escola_id").eq("escola_id", body["escola_id"]).eq("ciclo_id", ciclo_do_envio).limit(1).execute().data
                if not participa:
                    return jsonify({"error": "Esta escola não faz parte do programa nesta edição. Peça ao administrador para incluí-la."}), 400
        # relatório/lista de presença das formações: um envio só, valendo para várias escolas
        escolas_ids = [str(i) for i in (body.get("escolas_ids") or []) if i]
        if escolas_ids:
            if str(body.get("escola_id")) not in escolas_ids:
                escolas_ids.insert(0, str(body.get("escola_id")))
            ciclo_do_envio = body.get("ciclo_id") or _ciclo_ativo_id(db)
            if ciclo_do_envio:
                ok = {str(r["escola_id"]) for r in (db.table("escolas_ciclos").select("escola_id").eq("ciclo_id", ciclo_do_envio).in_("escola_id", escolas_ids).execute().data or [])}
                if any(i not in ok for i in escolas_ids):
                    return jsonify({"error": "Uma das escolas marcadas não faz parte do programa nesta edição."}), 400
        perfil = db.table("perfis").select("nome").eq("id", user.id).single().execute().data or {}
        responsavel_nome = perfil.get("nome") or (getattr(user, "user_metadata", {}) or {}).get("nome") or user.email
        payload = {
            "municipio_id": body["municipio_id"],
            "tipo_id": body["tipo_id"],
            "finalidade": body.get("finalidade"),
            "acao_evento": body.get("acao_evento"),
            "escola_id": body.get("escola_id"),
            "acao_pedagogica_id": acao_id,
            "subtipo": subtipo,
            "descricao": body.get("descricao"),
            "data_realizacao": body["data_realizacao"],
            "responsavel_envio_id": user.id,
            "responsavel_nome": responsavel_nome,
            "responsavel_email": user.email,
            "drive_file_id": body.get("drive_file_id"),
            "drive_file_link": body.get("drive_file_link"),
            "link_externo": body.get("link_externo"),
            "status": "pendente",
            "origem": ORIGEM_POR_PAPEL.get(perfil_envio.get("role")),
        }
        if body.get("ciclo_id"):  # sem ciclo informado, o banco usa o ciclo ativo
            payload["ciclo_id"] = body["ciclo_id"]
        if len(escolas_ids) > 1:
            payload["escolas_ids"] = escolas_ids
        created = db.table("documentos").insert(payload).execute().data
        # arruma o arquivo no Drive: <Município>/<Escola>/Relatórios ou Ações Pedagógicas
        if payload.get("drive_file_id"):
            try:
                admin_db, service = get_client(), get_drive_service()
                pasta_municipio = garantir_pasta_municipio(admin_db, payload["municipio_id"], service)
                doc_drive = {**payload, "escolas_ids": escolas_ids}
                mover_para(service, payload["drive_file_id"], pasta_municipio, caminho_do_documento(admin_db, doc_drive))
            except Exception as drive_error:  # noqa: BLE001 - o envio vale mesmo se a arrumação falhar
                print(f"[drive] Não consegui organizar o arquivo: {drive_error}")
        # Documento (PDF) fica pendente: só vale como validado depois que o administrador valida
        _municipios_cache.clear()
        _CACHE_RESUMO.clear()
        return jsonify(created), 201
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.put("/api/documentos")
def editar_documento():
    """Quem enviou pode corrigir data, escola e descrição enquanto o Gestor ainda não validou."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    documento_id = request.args.get("id")
    if not documento_id:
        return jsonify({"error": "id do documento é obrigatório."}), 400
    body = request.get_json(force=True, silent=True) or {}

    try:
        db = get_client()
        linhas = (
            db.table("documentos")
            .select("id, status, ciclo_id, escolas_ids")
            .eq("id", documento_id)
            .eq("responsavel_envio_id", user.id)
            .limit(1)
            .execute()
            .data
        )
        if not linhas:
            return jsonify({"error": "Documento não encontrado ou sem permissão para editar."}), 404
        doc = linhas[0]
        if doc.get("status") != "pendente":
            return jsonify({"error": "Documento já validado: não pode mais ser editado."}), 409

        campos = {}
        if "data_realizacao" in body:
            if not data_realizacao_valida(body.get("data_realizacao")):
                return jsonify({"error": "Data de realização inválida. Confira o ano (ex.: 2026)."}), 400
            campos["data_realizacao"] = str(body["data_realizacao"])[:10]
        if "descricao" in body:
            campos["descricao"] = (body.get("descricao") or "").strip() or None
        nova_escola = body.get("escola_id")
        if nova_escola:
            if len(doc.get("escolas_ids") or []) > 1:
                return jsonify({"error": "Este envio vale para várias escolas e não pode trocar de escola."}), 400
            if doc.get("ciclo_id"):
                participa = db.table("escolas_ciclos").select("escola_id").eq("escola_id", nova_escola).eq("ciclo_id", doc["ciclo_id"]).limit(1).execute().data
                if not participa:
                    return jsonify({"error": "Esta escola não faz parte do programa nesta edição."}), 400
            campos["escola_id"] = nova_escola
        if not campos:
            return jsonify({"error": "Nada para alterar."}), 400

        atualizado = db.table("documentos").update(campos).eq("id", documento_id).eq("responsavel_envio_id", user.id).execute().data
        _municipios_cache.clear()
        _CACHE_RESUMO.clear()
        return jsonify(atualizado[0] if atualizado else {"ok": True})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.delete("/api/documentos")
def excluir_documento():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    documento_id = request.args.get("id")
    if not documento_id:
        return jsonify({"error": "id do documento é obrigatório."}), 400

    try:
        # A autoria e o status são conferidos antes; a exclusão usa o cliente
        # de serviço para não depender de uma policy RLS de DELETE.
        db = get_client()
        documento = (
            db.table("documentos")
            .select("id, drive_file_id, status, acao_pedagogica_id")
            .eq("id", documento_id)
            .eq("responsavel_envio_id", user.id)
            .limit(1)
            .execute()
            .data
        )
        if not documento:
            return jsonify({"error": "Documento não encontrado ou sem permissão para excluir."}), 404
        # Ação pedagógica só pode ser excluída enquanto está pendente; Documentos (sem aprovação) a qualquer momento
        if documento[0].get("status") != "pendente":
            return jsonify({"error": "Documento já validado: não pode mais ser excluído."}), 404

        drive_file_id = documento[0].get("drive_file_id")
        if drive_file_id:
            try:
                get_drive_service().files().delete(fileId=drive_file_id, supportsAllDrives=True).execute()
            except Exception as drive_error:
                print(f"[drive] Não consegui excluir o arquivo {drive_file_id}: {drive_error}")

        db.table("documentos").delete().eq("id", documento_id).eq("responsavel_envio_id", user.id).execute()
        registrar_auditoria(user, "Excluiu documento", "documento", documento_id, {"status": documento[0].get("status")})
        _municipios_cache.clear()
        _CACHE_RESUMO.clear()
        return jsonify({"ok": True})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ------------------------------------------------------------
# VALIDAR (aprovar) e ARQUIVAR — só admin. Não existe mais rejeição.
# ------------------------------------------------------------
@app.post("/api/validar")
def validar_documento():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth

    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores podem validar documentos."}), 403

    body = request.get_json(force=True, silent=True) or {}
    documento_id = body.get("documento_id")
    novo_status = body.get("status")

    if not documento_id or novo_status != "aprovado":
        return jsonify({"error": "documento_id e status 'aprovado' são obrigatórios. Documentos não são mais rejeitados."}), 400

    campos_galeria, erro_galeria = campos_publicacao_galeria(novo_status, body)
    if erro_galeria:
        return jsonify({"error": erro_galeria}), 400

    try:
        db = get_db(jwt)
        updated = (
            db.table("documentos")
            .update(
                {
                    "status": novo_status,
                    "motivo_rejeicao": None,
                    "validado_por": user.id,
                    "validado_em": datetime.now(timezone.utc).isoformat(),
                    **campos_galeria,
                }
            )
            .eq("id", documento_id)
            .execute()
            .data
        )
        _municipios_cache.clear()
        _CACHE_RESUMO.clear()
        _CACHE_FEED.clear()
        _CACHE_ESCOLAS.clear()
        _CACHE_GERAL.clear()
        if campos_galeria.get("na_galeria"):
            for doc in updated or []:
                if doc.get("drive_file_id"):
                    liberar_link_publico(doc["drive_file_id"])
        return jsonify(updated)
    except Exception as e:
        return jsonify({"error": mensagem_erro_galeria(e)}), 500


@app.post("/api/arquivar")
def arquivar_documento():
    """Guarda (ou tira do arquivo) um documento aprovado para a lista não ficar cheia."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth

    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores podem arquivar documentos."}), 403

    body = request.get_json(force=True, silent=True) or {}
    documento_id = body.get("documento_id")
    arquivar = bool(body.get("arquivado", True))
    if not documento_id:
        return jsonify({"error": "documento_id é obrigatório."}), 400

    try:
        db = get_db(jwt)
        atual = db.table("documentos").select("id, status, na_galeria").eq("id", documento_id).limit(1).execute().data
        if not atual:
            return jsonify({"error": "Documento não encontrado."}), 404
        if arquivar:
            if atual[0].get("status") != "aprovado":
                return jsonify({"error": "Aprove o documento antes de arquivar."}), 400
            if atual[0].get("na_galeria"):
                return jsonify({"error": "Tire o documento da galeria antes de arquivar."}), 400
        updated = (
            db.table("documentos")
            .update({
                "arquivado": arquivar,
                "arquivado_em": datetime.now(timezone.utc).isoformat() if arquivar else None,
            })
            .eq("id", documento_id)
            .execute()
            .data
        )
        _municipios_cache.clear()
        _CACHE_RESUMO.clear()
        return jsonify(updated)
    except Exception as e:
        texto = str(e)
        if "arquivado" in texto:
            texto = "Falta rodar o script sql/migration_sem_rejeicao.sql no Supabase (SQL Editor)."
        return jsonify({"error": texto}), 500


def data_realizacao_valida(valor):
    """Aceita só datas AAAA-MM-DD com ano entre 2000 e o ano que vem."""
    try:
        data = datetime.strptime(str(valor)[:10], "%Y-%m-%d")
    except (TypeError, ValueError):
        return False
    return 2000 <= data.year <= datetime.now().year + 1


def campos_publicacao_galeria(novo_status, body):
    """Campos da galeria a gravar junto com a validação.

    Aprovado -> body.na_galeria (true/false); se true, exige descricao_galeria.
    Se o frontend não mandar na_galeria (versão antiga), não mexe na galeria.
    Quem vai para a galeria nunca fica arquivado.
    """
    if "na_galeria" not in body:
        return {}, None
    if not body.get("na_galeria"):
        return {"na_galeria": False}, None
    descricao = (body.get("descricao_galeria") or "").strip()
    if not descricao:
        return None, "Escreva a descrição que vai aparecer na galeria."
    return {
        "na_galeria": True,
        "arquivado": False,
        "arquivado_em": None,
        "descricao_galeria": descricao[:2000],
        "publicado_galeria_em": datetime.now(timezone.utc).isoformat(),
    }, None


def mensagem_erro_galeria(erro):
    texto = str(erro)
    if "na_galeria" in texto or "descricao_galeria" in texto:
        return "Falta rodar o script sql/migration_galeria_publicacao.sql no Supabase (SQL Editor)."
    return texto


# ------------------------------------------------------------
# UPLOAD (Google Drive)
# ------------------------------------------------------------
_CACHE_MINIATURAS = {}  # file_id -> (bytes, content_type, expira_em)


@app.get("/api/analise/pendentes")
def contar_para_analisar():
    """Quantos documentos aguardam análise (pendentes, sem parecer e não arquivados). Chamada leve, usada
    pelo contador do menu do Apoiador de Relatórios."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, _ = auth
    perfil = carregar_perfil(user)
    if perfil.get("role") not in ("admin", "apoiador_relatorios"):
        return jsonify({"error": "Sem permissão."}), 403
    try:
        db = get_client()
        # o apoio só conta o que é dos municípios em que atua (admin: todos)
        permitidos = perfil.get("municipios_ids")
        if permitidos is not None and not permitidos:
            return jsonify({"para_analisar": 0})
        consulta = (
            db.table("documentos").select("id", count="exact")
            .eq("status", "pendente").eq("arquivado", False).is_("analise_status", "null")
            .or_("origem.is.null,origem.neq.visita")
        )
        edicao = _ciclo_ativo_id(db)
        if edicao:
            consulta = consulta.eq("ciclo_id", edicao)
        if permitidos is not None:
            consulta = consulta.in_("municipio_id", list(permitidos))
        total = consulta.limit(1).execute().count or 0
        return jsonify({"para_analisar": total})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.post("/api/analise/arquivar")
def arquivar_na_analise():
    """O Apoiador de Relatórios (e o admin) tira da fila um documento PENDENTE (duplicado, enviado por engano...)
    ou o devolve para a fila. Não aprova nada: o admin continua vendo o documento na aba Arquivados
    do Painel de Aprovação e pode desarquivar."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, _ = auth
    perfil = carregar_perfil(user)
    if perfil.get("role") not in ("admin", "apoiador_relatorios"):
        return jsonify({"error": "Apenas o Apoiador de Relatórios e o administrador podem arquivar na análise."}), 403

    body = request.get_json(force=True, silent=True) or {}
    documento_id = body.get("documento_id")
    arquivar = bool(body.get("arquivado", True))
    if not documento_id:
        return jsonify({"error": "documento_id é obrigatório."}), 400
    try:
        db = get_client()
        doc = db.table("documentos").select("id, status, municipio_id, acao_pedagogica_id").eq("id", documento_id).limit(1).execute().data or []
        if not doc:
            return jsonify({"error": "Documento não encontrado."}), 404
        permitidos = perfil.get("municipios_ids")
        if permitidos is not None and doc[0].get("municipio_id") not in permitidos:
            return jsonify({"error": "Este documento é de um município em que você não atua."}), 403
        eh_documento = doc[0].get("acao_pedagogica_id") in _ids_grupos_documentos(db)
        if doc[0]["status"] != "pendente" and not eh_documento:
            return jsonify({"error": "Só ações pendentes (e os Documentos) podem ser arquivadas na análise."}), 400
        atualizado = (
            db.table("documentos")
            .update({"arquivado": arquivar, "arquivado_em": datetime.now(timezone.utc).isoformat() if arquivar else None})
            .eq("id", documento_id).execute().data
        )
        _municipios_cache.clear()
        _CACHE_RESUMO.clear()
        return jsonify(atualizado)
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.post("/api/analisar")
def analisar_documento():
    """Análise prévia (Apoiador de Relatórios): recomenda a aprovação ou pede ajustes.

    Não aprova nem rejeita: a decisão final continua sendo do admin (/api/validar).
    """
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, _ = auth

    perfil = carregar_perfil(user)
    if perfil.get("role") not in ("admin", "apoiador_relatorios"):
        return jsonify({"error": "Apenas o Apoiador de Relatórios e o administrador podem analisar documentos."}), 403

    body = request.get_json(force=True, silent=True) or {}
    documento_id = body.get("documento_id")
    analise_status = body.get("analise_status")
    observacao = (body.get("analise_obs") or "").strip()

    if not documento_id or analise_status not in ("recomendado", "ajustes", "analisado"):
        return jsonify({"error": "documento_id e analise_status ('recomendado'|'ajustes'|'analisado') são obrigatórios."}), 400
    if analise_status == "ajustes" and not observacao:
        return jsonify({"error": "Explique o que precisa ser ajustado."}), 400
    if analise_status == "analisado" and not observacao:
        return jsonify({"error": "Escreva a sua observação para o administrador: ela é obrigatória."}), 400

    try:
        db = get_client()
        doc = db.table("documentos").select("id, status, municipio_id, acao_pedagogica_id").eq("id", documento_id).limit(1).execute().data or []
        if not doc:
            return jsonify({"error": "Documento não encontrado."}), 404
        eh_documento = doc[0].get("acao_pedagogica_id") in _ids_grupos_documentos(db)
        # o Apoiador de Relatórios só analisa documentos dos municípios em que atua
        permitidos = perfil.get("municipios_ids")
        if permitidos is not None and doc[0].get("municipio_id") not in permitidos:
            return jsonify({"error": "Este documento é de um município em que você não atua."}), 403
        if doc[0]["status"] != "pendente" and not eh_documento:
            return jsonify({"error": "Só ações pendentes (e os Documentos) podem ser analisados."}), 400
        atualizado = (
            db.table("documentos")
            .update(
                {
                    "analise_status": analise_status,
                    "analise_obs": observacao[:1000] or None,
                    "analise_por": user.id,
                    "analise_em": datetime.now(timezone.utc).isoformat(),
                }
            )
            .eq("id", documento_id)
            .execute()
            .data
        )
        return jsonify(atualizado)
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ------------------------------------------------------------
# EQUIPE: Apoiador de Visitas e Apoiador de Relatórios (só admin)
# ------------------------------------------------------------
def _ids_inativos(db):
    """IDs dos usuários desativados (vazio se a coluna `ativo` ainda não existir)."""
    try:
        return {p["id"] for p in (db.table("perfis").select("id").eq("ativo", False).execute().data or [])}
    except Exception:  # noqa: BLE001
        return set()


def _ids_que_ja_atuaram(db, ids):
    """Quem já enviou, analisou ou validou documento, ou atendeu município em edição anterior: não pode ser excluído."""
    if not ids:
        return set()
    atuaram = set()
    edicao = _ciclo_ativo_id(db)
    try:
        consulta = db.table("equipe_historico").select("perfil_id").in_("perfil_id", list(ids))
        if edicao:
            consulta = consulta.neq("ciclo_id", edicao)
        atuaram = {l["perfil_id"] for l in (consulta.execute().data or [])}
    except Exception as e:  # noqa: BLE001 - tabela do histórico ainda não criada
        print(f"[equipe] não consegui ler o histórico: {e}")
    for i in ids:
        if i not in atuaram and db.table("documentos").select("id").or_(
                f"responsavel_envio_id.eq.{i},analise_por.eq.{i},validado_por.eq.{i}").limit(1).execute().data:
            atuaram.add(i)
    return atuaram


@app.get("/api/usuarios")
def listar_usuarios():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores podem ver a equipe."}), 403

    try:
        db = get_client()
        perfis = (
            db.table("perfis").select("id, nome, role").in_("role", list(PAPEIS_EQUIPE)).order("nome").execute().data or []
        )
        ids = [p["id"] for p in perfis]
        # CPF fica numa coluna à parte: se ela ainda não existir no banco, a lista continua funcionando sem CPF
        cpfs = {}
        if ids:
            try:
                cpfs = {r["id"]: r.get("cpf") for r in (db.table("perfis").select("id, cpf").in_("id", ids).execute().data or [])}
            except Exception:  # noqa: BLE001
                cpfs = {}
        atribuicoes = {}
        if ids:
            linhas = db.table("perfil_municipios").select("perfil_id, municipio_id").in_("perfil_id", ids).execute().data or []
            for linha in linhas:
                atribuicoes.setdefault(linha["perfil_id"], []).append(linha["municipio_id"])
        inativos = _ids_inativos(db)
        atuaram = _ids_que_ja_atuaram(db, ids)
        for p in perfis:
            p["ativo"] = p["id"] not in inativos
            p["pode_excluir"] = p["id"] not in atuaram
            try:
                p["email"] = db.auth.admin.get_user_by_id(p["id"]).user.email
            except Exception:
                p["email"] = None
            p["municipio_ids"] = sorted(atribuicoes.get(p["id"], []))
            p["cpf"] = cpfs.get(p["id"])
        return jsonify(perfis)
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.post("/api/usuarios")
def salvar_usuario():
    """Cria ou edita (com `id`) um Apoiador de Visitas, Apoiador de Relatórios ou Administrador."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores podem editar a equipe."}), 403

    body = request.get_json(force=True, silent=True) or {}
    usuario_id = body.get("id")
    nome = (body.get("nome") or "").strip()
    email = (body.get("email") or "").strip().lower()
    senha = body.get("senha") or ""
    role = body.get("role")
    municipio_ids = body.get("municipio_ids") or []
    cpf = _so_digitos(body.get("cpf"))
    foto = body.get("foto") or ""

    if cpf and not _cpf_valido(cpf):
        return jsonify({"error": "O CPF informado não é válido. Confira os números."}), 400
    if foto and not _foto_valida(foto):
        return jsonify({"error": "Foto inválida. Escolha outra imagem."}), 400
    if role not in PAPEIS_EQUIPE:
        return jsonify({"error": "Escolha o perfil: Apoiador de Visitas, Apoiador de Relatórios ou Administrador."}), 400
    if usuario_id and str(usuario_id) == str(user.id) and role != "admin":
        return jsonify({"error": "Você não pode tirar o seu próprio acesso de administrador."}), 400
    if not nome or not email:
        return jsonify({"error": "Nome e e-mail são obrigatórios."}), 400
    if "@" not in email or email.startswith("@") or email.endswith("@"):
        return jsonify({"error": "Informe um e-mail válido."}), 400
    if senha and len(senha) < 6:
        return jsonify({"error": "A senha deve ter pelo menos 6 caracteres."}), 400
    if role == "admin":
        municipio_ids = []  # administrador enxerga todos os municípios
    try:
        municipio_ids = sorted({int(m) for m in municipio_ids})
    except (TypeError, ValueError):
        return jsonify({"error": "Municípios inválidos."}), 400
    if role != "admin" and not municipio_ids:
        return jsonify({"error": f"Escolha pelo menos um município para o {ROTULO_PAPEL_APOIADOR[role]}."}), 400

    try:
        db = get_client()
        # primeiro as escolas, depois a equipe: só municípios com escolas no programa
        # (os que a pessoa já tinha continuam valendo)
        atuais = set()
        if usuario_id:
            atuais = {
                int(r["municipio_id"])
                for r in db.table("perfil_municipios").select("municipio_id").eq("perfil_id", usuario_id).execute().data or []
            }
        novos = [m for m in municipio_ids if m not in atuais]
        if role in PAPEIS_APOIADOR and municipio_ids:
            # cada município fica com um único apoiador de cada função (visitas / relatórios)
            outros = db.table("perfis").select("id, nome").eq("role", role).execute().data or []
            inativos = _ids_inativos(db)  # o município de quem está inativo pode passar para outro
            outros = {o["id"]: o["nome"] for o in outros if str(o["id"]) != str(usuario_id or "") and o["id"] not in inativos}
            if outros:
                linhas = db.table("perfil_municipios").select("perfil_id, municipio_id").in_("perfil_id", list(outros)).execute().data or []
                ocupados = {int(l["municipio_id"]): outros[l["perfil_id"]] for l in linhas}
                repetidos = [m for m in municipio_ids if m in ocupados]
                if repetidos:
                    m0 = repetidos[0]
                    nome_m = (db.table("municipios").select("nome").eq("id", m0).limit(1).execute().data or [{}])[0].get("nome", m0)
                    return jsonify({"error": f"O município {nome_m} já tem {ROTULO_PAPEL_APOIADOR[role]} ({ocupados[m0]}). Cada município fica com um só."}), 400
        if novos:
            aprovados = _municipios_com_adesao_aprovada(db)
            if any(m not in aprovados for m in novos):
                return jsonify({"error": "Só é possível escolher municípios com o Termo de Adesão aprovado nesta edição."}), 400
        if not foto and (not usuario_id or not _tem_foto_coordenador(usuario_id)):
            return jsonify({"error": MSG_FOTO_OBRIGATORIA}), 400
        if usuario_id:
            existente = db.table("perfis").select("role").eq("id", usuario_id).limit(1).execute().data or []
            if not existente or existente[0]["role"] not in PAPEIS_EQUIPE:
                return jsonify({"error": "Este usuário não faz parte da equipe."}), 404
            atributos = {"email": email, "user_metadata": {"nome": nome}}
            if senha:
                atributos["password"] = senha
            db.auth.admin.update_user_by_id(usuario_id, atributos)
        else:
            if len(senha) < 6:
                return jsonify({"error": "Informe uma senha com pelo menos 6 caracteres para o novo usuário."}), 400
            criado = db.auth.admin.create_user(
                {"email": email, "password": senha, "email_confirm": True, "user_metadata": {"nome": nome}}
            )
            usuario_id = criado.user.id

        db.table("perfis").upsert(
            {"id": usuario_id, "nome": nome, "role": role, "municipio_id": None}, on_conflict="id"
        ).execute()
        db.table("perfil_municipios").delete().eq("perfil_id", usuario_id).execute()
        if municipio_ids:
            db.table("perfil_municipios").insert(
                [{"perfil_id": usuario_id, "municipio_id": m} for m in municipio_ids]
            ).execute()
        aviso = None
        try:
            db.table("perfis").update({"cpf": cpf or None}).eq("id", usuario_id).execute()
        except Exception:  # noqa: BLE001
            if cpf:
                aviso = "Os dados foram salvos, mas o CPF não: falta criar a coluna cpf na tabela perfis do Supabase (veja o arquivo LEIA-ME_CPF_EQUIPE.md)."
        if foto:
            try:
                _salvar_foto_coordenador(usuario_id, foto)
            except Exception as e_foto:  # noqa: BLE001
                print(f"[foto] não consegui guardar a foto de {usuario_id}: {e_foto}")
                aviso = f"Os dados foram salvos, mas a foto não: {e_foto}"
        registrar_auditoria(user, "Alterou usuário da equipe" if body.get("id") else "Criou usuário da equipe", "usuario", usuario_id, {"nome": nome, "papel": role, "municipios": municipio_ids})
        limpar_caches_perfil()
        return jsonify({"id": usuario_id, "nome": nome, "email": email, "role": role, "municipio_ids": municipio_ids, "cpf": cpf or None, "aviso": aviso})
    except Exception as e:
        texto = str(e)
        if "already" in texto.lower() or "registered" in texto.lower():
            texto = "Já existe um usuário com este e-mail."
        return jsonify({"error": texto}), 500


@app.get("/api/equipe-documento")
def equipe_documento():
    """Dados do documento de apresentação do apoiador: foto (outro endpoint), nome, função, CPF e as escolas do programa
    (ciclo ativo) em cada município em que ele atua. Só administrador."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores podem gerar este documento."}), 403
    usuario_id = (request.args.get("id") or "").strip()
    if not usuario_id or len(usuario_id) > 64:
        return jsonify({"error": "id é obrigatório."}), 400
    try:
        db = get_client()
        perfil = (db.table("perfis").select("id, nome, role").eq("id", usuario_id).limit(1).execute().data or [None])[0]
        if not perfil or perfil["role"] not in PAPEIS_APOIADOR:
            return jsonify({"error": "Este documento é só para Apoiador de Visitas ou de Relatórios."}), 404
        try:
            cpf = (db.table("perfis").select("cpf").eq("id", usuario_id).limit(1).execute().data or [{}])[0].get("cpf")
        except Exception:  # noqa: BLE001
            cpf = None
        try:
            email = db.auth.admin.get_user_by_id(usuario_id).user.email
        except Exception:  # noqa: BLE001
            email = None
        ids_mun = sorted({int(l["municipio_id"]) for l in (db.table("perfil_municipios").select("municipio_id").eq("perfil_id", usuario_id).execute().data or [])})
        ciclo = (db.table("ciclos").select("id, nome").eq("ativo", True).limit(1).execute().data or [None])[0]
        nomes_mun = {}
        if ids_mun:
            nomes_mun = {m["id"]: m["nome"] for m in (db.table("municipios").select("id, nome").in_("id", ids_mun).execute().data or [])}
        municipios = []
        for mid in sorted(ids_mun, key=lambda i: str(nomes_mun.get(i, "")).lower()):
            escolas = []
            if ciclo:
                ids_esc = _ids_escolas_no_ciclo(db, ciclo["id"], mid)
                escolas = sorted((e["nome"] for e in _escolas_por_ids(db, ids_esc, colunas="id, nome")), key=lambda n: str(n).lower())
            municipios.append({"id": mid, "nome": nomes_mun.get(mid, str(mid)), "escolas": escolas})
        return jsonify({
            "id": perfil["id"], "nome": perfil["nome"], "role": perfil["role"], "funcao": ROTULO_PAPEL_APOIADOR[perfil["role"]],
            "cpf": cpf, "email": email, "ciclo": (ciclo or {}).get("nome"), "municipios": municipios,
        })
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.delete("/api/usuarios")
def excluir_usuario():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores podem excluir usuários da equipe."}), 403

    usuario_id = request.args.get("id")
    if not usuario_id:
        return jsonify({"error": "id é obrigatório."}), 400
    if str(usuario_id) == str(user.id):
        return jsonify({"error": "Você não pode excluir o seu próprio usuário."}), 400
    try:
        db = get_client()
        existente = db.table("perfis").select("role").eq("id", usuario_id).limit(1).execute().data or []
        if not existente or existente[0]["role"] not in PAPEIS_EQUIPE:
            return jsonify({"error": "Só é possível excluir a equipe (apoiadores e administradores) por aqui."}), 404
        if _ids_que_ja_atuaram(db, [str(usuario_id)]):
            return jsonify({"error": "Esta pessoa já atuou no sistema e não pode ser excluída. Use \"Desativar\"."}), 400
        db.auth.admin.delete_user(usuario_id)
        registrar_auditoria(user, "Excluiu usuário da equipe", "usuario", usuario_id, {"papel": existente[0]["role"]})
        limpar_caches_perfil()
        return jsonify({"ok": True})
    except Exception as e:
        texto = str(e)
        if "foreign key" in texto.lower() or "violates" in texto.lower():
            texto = "Este usuário já enviou ou analisou documentos e não pode ser excluído."
        return jsonify({"error": texto}), 500


# Vídeos de divulgação do projeto (página "O projeto"): também podem ter a miniatura servida por aqui,
# mesmo sem fazerem parte de um documento. Mantenha igual à lista de src/lib/videosProjeto.ts.
_MINIATURAS_CONFERIDAS: set = set()  # arquivos que já sabemos que podem ter miniatura servida

IDS_VIDEOS_PROJETO = {
    "1jHMwOMX_UlYbloVgzhlcNR-8GcwlSsW2",  # Quixadá
    "1FaP6DR3nl9x4frkYf5gehAuFtWkRS63K",  # Russas
    "1jU0WqyiEE5gvuo8_-Cb_N-SaW0AZBKKX",  # Ubajara
    "1FaDvnq_BrrY8PvIHiXCuJ96Cw6iCVBfO",  # Maranguape
    "1khTcrNhjGheWnoOjcVYrmWEV8oc_4LnW",  # Viçosa do Ceará
    "191onjzFeDUvM9dcxKP6Srun7AZL_fIH_",  # Capacitação
}


@app.get("/api/miniatura/<file_id>")
def miniatura(file_id):
    """Miniatura de um arquivo do Drive para os cards (tag <img>).

    Passa pelo nosso servidor porque o link direto do Google só funciona se o
    arquivo estiver público e o navegador aceitar cookies do Google.
    Só serve arquivos que pertencem a algum documento do sistema ou aos vídeos de divulgação do projeto.
    """
    import re

    if not re.fullmatch(r"[\w-]{10,200}", file_id or ""):
        return jsonify({"error": "id inválido"}), 400

    agora = time.time()
    em_cache = _CACHE_MINIATURAS.get(file_id)
    if em_cache and em_cache[2] > agora:
        conteudo, tipo = em_cache[0], em_cache[1]
    else:
        try:
            existe = file_id in IDS_VIDEOS_PROJETO or file_id in _MINIATURAS_CONFERIDAS or (
                get_client().table("documentos").select("id").eq("drive_file_id", file_id).limit(1).execute().data
            )
            if not existe:
                return jsonify({"error": "Arquivo não encontrado."}), 404
            if len(_MINIATURAS_CONFERIDAS) > 5000:
                _MINIATURAS_CONFERIDAS.clear()
            _MINIATURAS_CONFERIDAS.add(file_id)
            resultado = baixar_miniatura(file_id)
        except Exception as e:
            print(f"[miniatura] {file_id}: {e}")
            resultado = None
        if not resultado:
            # Drive ainda não gerou (ex.: vídeo processando) ou tipo sem miniatura
            return Response(status=404, headers={"Cache-Control": "public, max-age=300"})
        conteudo, tipo = resultado
        if len(_CACHE_MINIATURAS) > 300:
            _CACHE_MINIATURAS.clear()
        _CACHE_MINIATURAS[file_id] = (conteudo, tipo, agora + 3600)

    return Response(conteudo, mimetype=tipo, headers={"Cache-Control": "public, max-age=86400"})


# Capa de links externos (TikTok e Vimeo) via oEmbed: gratuito, sem chave de API.
# Só consultamos os endereços fixos abaixo (o link da pessoa vai apenas como parâmetro), então não há risco de SSRF.
_OEMBED = {
    "tiktok.com": "https://www.tiktok.com/oembed?url=",
    "vm.tiktok.com": "https://www.tiktok.com/oembed?url=",
    "vt.tiktok.com": "https://www.tiktok.com/oembed?url=",
    "vimeo.com": "https://vimeo.com/api/oembed.json?url=",
}
_CACHE_CAPAS_LINK: dict = {}  # link -> (url_da_capa ou None, expira_em)


@app.get("/api/miniatura-link")
def miniatura_link():
    """Redireciona para a capa de um vídeo de TikTok/Vimeo (usado em <img src>).

    A URL da capa do TikTok expira, por isso não é gravada no banco: buscamos
    na hora e guardamos em memória por 1 hora.
    """
    from urllib.parse import urlparse, quote
    from urllib.request import Request, urlopen

    link = (request.args.get("url") or "").strip()
    if len(link) > 500:
        return Response(status=400)
    try:
        partes = urlparse(link)
        host = (partes.hostname or "").lower()
        host = host[4:] if host.startswith("www.") else host
        host = host[2:] if host.startswith("m.") else host
    except Exception:
        return Response(status=400)
    if partes.scheme not in ("http", "https") or host not in _OEMBED:
        return Response(status=400)

    agora = time.time()
    em_cache = _CACHE_CAPAS_LINK.get(link)
    if em_cache and em_cache[1] > agora:
        capa = em_cache[0]
    else:
        capa = None
        try:
            req = Request(_OEMBED[host] + quote(link, safe=""), headers={"User-Agent": "Mozilla/5.0 (PainelDivulgacao)"})
            with urlopen(req, timeout=6) as resp:
                dados = json.loads(resp.read(200_000).decode("utf-8", "replace"))
            capa = dados.get("thumbnail_url")
            if capa and not str(capa).startswith("https://"):
                capa = None
        except Exception as e:
            print(f"[miniatura-link] {link}: {e}")
        if len(_CACHE_CAPAS_LINK) > 500:
            _CACHE_CAPAS_LINK.clear()
        # sucesso vale 1 hora; falha é lembrada por 5 minutos para não insistir a cada abertura da tela
        _CACHE_CAPAS_LINK[link] = (capa, agora + (3600 if capa else 300))

    if not capa:
        return Response(status=404, headers={"Cache-Control": "public, max-age=300"})
    return Response(status=302, headers={"Location": capa, "Cache-Control": "public, max-age=3600"})


@app.post("/api/upload-iniciar")
def upload_iniciar():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    _, jwt = auth

    body = request.get_json(force=True, silent=True) or {}
    municipio_id = body.get("municipio_id")
    tipo_documento = body.get("tipo_documento")
    filename = body.get("filename")
    mime_type = body.get("mime_type") or "application/octet-stream"

    if not (municipio_id and tipo_documento and filename):
        return jsonify({"error": "municipio_id, tipo_documento e filename são obrigatórios."}), 400

    try:
        db = get_client()
        service = get_drive_service()
        try:
            pasta_municipio = garantir_pasta_municipio(db, municipio_id, service)
        except LookupError as e:
            return jsonify({"error": str(e)}), 404

        pasta_tipo = get_or_create_subfolder(service, pasta_municipio, tipo_documento)
        upload_url = iniciar_upload_resumavel(pasta_tipo, filename, mime_type)
        return jsonify({"upload_url": upload_url})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.post("/api/upload-pedaco")
def upload_pedaco():
    """
    Recebe UM pedaço (chunk) do arquivo, no corpo cru da requisição, e
    repassa pro Google. Feito assim (em vez do navegador subir o arquivo
    inteiro de uma vez) porque o Vercel tem limite de ~4.5MB por
    requisição — cada pedaço fica bem abaixo disso.

    Headers esperados:
      X-Drive-Upload-Url : a upload_url devolvida por /api/upload-iniciar
      Content-Range       : ex. "bytes 0-4194303/19000000"
    """
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    _, jwt = auth

    upload_url = request.headers.get("X-Drive-Upload-Url")
    content_range = request.headers.get("Content-Range")
    if not upload_url or not content_range:
        return jsonify({"error": "Headers X-Drive-Upload-Url e Content-Range são obrigatórios."}), 400

    pedaco = request.get_data()

    try:
        resposta = enviar_pedaco_resumavel(upload_url, pedaco, content_range)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

    # 308 = "continue enviando" (resposta do Google sem corpo JSON útil).
    # 200/201 = terminou: repassa o {id, webViewLink} que o Google devolveu.
    if resposta.status_code == 308:
        return jsonify({"concluido": False}), 200

    if resposta.status_code in (200, 201):
        dados = resposta.json()
        if dados.get("id"):
            # igual ao upload pequeno: libera "qualquer pessoa com o link"
            liberar_link_publico(dados["id"])
        return jsonify({"concluido": True, **dados}), 200

    return jsonify({"error": f"Google Drive respondeu {resposta.status_code}: {resposta.text[:300]}"}), 502


@app.post("/api/upload")
def upload_documento():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    _, jwt = auth

    municipio_id = request.form.get("municipio_id")
    tipo_documento = request.form.get("tipo_documento")
    arquivo = request.files.get("file")

    if not (municipio_id and tipo_documento and arquivo):
        return jsonify({"error": "municipio_id, tipo_documento e file são obrigatórios."}), 400

    try:
        db = get_client()
        service = get_drive_service()
        try:
            pasta_id = garantir_pasta_municipio(db, municipio_id, service)
        except LookupError as e:
            return jsonify({"error": str(e)}), 404

        file_bytes = arquivo.read()
        mime_type = arquivo.mimetype or "application/octet-stream"
        filename = arquivo.filename
        file_bytes, mime_type, filename = comprimir_video_se_necessario(file_bytes, mime_type, filename)

        file_id, web_link = upload_file(
            service=service,
            municipio_folder_id=pasta_id,
            tipo_documento=tipo_documento,
            filename=filename,
            file_bytes=file_bytes,
            mime_type=mime_type,
        )
        return jsonify({"drive_file_id": file_id, "drive_file_link": web_link})
    except Exception as e:
        return jsonify({"error": str(e)}), 500



# ------------------------------------------------------------
# GALERIA PÚBLICA (sem login) — só o que o admin aprovou e publicou
# ------------------------------------------------------------
def escolas_participantes_municipio(db, municipio_id=None, ciclo_id=None):
    """Escolas que REALMENTE participaram: têm documento aprovado.

    municipio_id=None -> Ceará inteiro (mapa geral da galeria).
    Devolve, para cada escola, o município, as coordenadas, os programas de
    que participou e quantas ações (documentos aprovados) teve em cada um.
    """
    def montar():
        query = (
            db.table("documentos")
            .select("id, escola_id, acoes_pedagogicas(nome)")
            .eq("status", "aprovado")
            .not_.is_("escola_id", "null")
        )
        if municipio_id:
            query = query.eq("municipio_id", municipio_id)
        if ciclo_id:
            query = query.eq("ciclo_id", ciclo_id)
        return query.order("id")

    docs = fetch_all(montar)
    por_escola = {}
    for d in docs:
        programa = (d.get("acoes_pedagogicas") or {}).get("nome") or "Sem ação pedagógica"
        contagem = por_escola.setdefault(d["escola_id"], {})
        contagem[programa] = contagem.get(programa, 0) + 1
    if not por_escola:
        return []

    ids = list(por_escola.keys())
    escolas = []
    for i in range(0, len(ids), 150):  # em lotes, para não estourar o tamanho da URL
        escolas += (
            db.table("escolas")
            .select("id, nome, municipio_id, latitude, longitude")
            .eq("tipo", TIPO_ESCOLA_PAINEL)
            .in_("id", ids[i:i + 150])
            .execute()
            .data
            or []
        )
    # números de cada escola (da ficha de adesão aprovada): professores e matrículas do Infantil 3, 4 e 5
    numeros = {}
    try:
        def montar_adesoes_aprovadas():
            q = db.table("adesoes").select("id").eq("status", "aprovada")
            if ciclo_id:
                q = q.eq("ciclo_id", ciclo_id)
            return q.order("id")
        aprovadas = {a["id"] for a in fetch_all(montar_adesoes_aprovadas)}
        for i in range(0, len(ids), 100):
            for l in (
                db.table("adesao_escolas")
                .select("escola_id, adesao_id, quantidade_professores, matricula_infantil_3, matricula_infantil_4, matricula_infantil_5")
                .in_("escola_id", ids[i:i + 100])
                .execute()
                .data
                or []
            ):
                if l.get("adesao_id") in aprovadas:
                    numeros[l["escola_id"]] = {
                        "professores": int(l.get("quantidade_professores") or 0),
                        "infantil_3": int(l.get("matricula_infantil_3") or 0),
                        "infantil_4": int(l.get("matricula_infantil_4") or 0),
                        "infantil_5": int(l.get("matricula_infantil_5") or 0),
                    }
    except Exception as e_num:  # noqa: BLE001
        print(f"[galeria] não consegui ler os números das escolas: {e_num}")
    resultado = []
    for e in escolas:
        programas = por_escola.get(e["id"], {})
        n = numeros.get(e["id"])
        resultado.append({
            **({"professores": n["professores"], "infantil_3": n["infantil_3"], "infantil_4": n["infantil_4"], "infantil_5": n["infantil_5"],
                "alunos": n["infantil_3"] + n["infantil_4"] + n["infantil_5"]} if n else {}),
            "id": e["id"],
            "nome": e["nome"],
            "municipio_id": e.get("municipio_id"),
            "latitude": float(e["latitude"]) if e.get("latitude") is not None else None,
            "longitude": float(e["longitude"]) if e.get("longitude") is not None else None,
            "programas": [
                {"nome": nome, "acoes": qtd}
                for nome, qtd in sorted(programas.items(), key=lambda item: (-item[1], item[0]))
            ],
            "acoes": sum(programas.values()),
        })
    resultado.sort(key=lambda e: (-e["acoes"], e["nome"]))
    return resultado


_CACHE_FEED = {}  # municipio_id -> (docs, expira_em)


def _galeria_feed(db, municipio_id, ciclo_id=None):
    """Só o que o administrador aprovou E escolheu publicar na galeria,
    do mais recente para o mais antigo (data da ação).

    Guarda o resultado por 60s: a galeria é pública e muito acessada,
    assim cada visita não vira uma consulta nova ao banco."""
    chave = f"{municipio_id or ''}|{ciclo_id or ''}"
    agora = time.time()
    em_cache = _CACHE_FEED.get(chave)
    if em_cache and em_cache[1] > agora:
        return em_cache[0]

    query = (
        db.table("documentos")
        .select(
            "id, municipio_id, tipo_id, escola_id, acao_pedagogica_id, subtipo, acao_evento, descricao, descricao_galeria, "
            "data_realizacao, drive_file_id, drive_file_link, link_externo, visualizacoes, curtidas, "
            "publicado_galeria_em, tipos_documento(nome), escolas(nome), acoes_pedagogicas(nome)"
        )
        .eq("status", "aprovado")
        .eq("na_galeria", True)
    )
    if ciclo_id:
        query = query.eq("ciclo_id", ciclo_id)
    if municipio_id:
        query = query.eq("municipio_id", municipio_id)
    else:
        query = query.limit(120)

    docs = query.order("data_realizacao", desc=True).order("publicado_galeria_em", desc=True).execute().data or []
    for doc in docs:
        # a galeria mostra o texto revisado pelo admin
        doc["descricao"] = doc.pop("descricao_galeria", None) or doc.get("descricao")
    if len(_CACHE_FEED) > 200:
        _CACHE_FEED.clear()
    _CACHE_FEED[chave] = (docs, agora + 60)
    return docs


_CACHE_GERAL = {}  # chave -> (valor, expira_em)


_TRAVAS_CACHE: dict = {}
_TRAVA_DAS_TRAVAS = threading.Lock()


def _em_cache(chave, segundos, calcular):
    """Guarda o resultado por alguns segundos (a galeria é pública e muito acessada).

    Se dois pedidos iguais chegam juntos (a galeria faz vários ao abrir), o segundo espera o primeiro
    terminar e reaproveita o resultado, em vez de refazer a mesma consulta pesada duas vezes."""
    agora = time.time()
    em_cache = _CACHE_GERAL.get(chave)
    if em_cache and em_cache[1] > agora:
        return em_cache[0]
    with _TRAVA_DAS_TRAVAS:
        trava = _TRAVAS_CACHE.setdefault(chave, threading.Lock())
    with trava:
        em_cache = _CACHE_GERAL.get(chave)
        if em_cache and em_cache[1] > time.time():
            return em_cache[0]
        valor = calcular()
        _CACHE_GERAL[chave] = (valor, time.time() + segundos)
        if len(_TRAVAS_CACHE) > 500:
            _TRAVAS_CACHE.clear()
        return valor


def _galeria_ranking(db, ciclo_id=None):
    def montar():
        query = (
            db.table("documentos")
            .select("id, municipio_id")
            .eq("status", "aprovado")
            .eq("na_galeria", True)
        )
        if ciclo_id:
            query = query.eq("ciclo_id", ciclo_id)
        return query.order("id")

    docs = fetch_all(montar)
    contagem = {}
    for d in docs:
        contagem[d["municipio_id"]] = contagem.get(d["municipio_id"], 0) + 1

    municipios = db.table("municipios").select("id, nome").execute().data
    nomes = {m["id"]: m["nome"] for m in municipios}

    ranking = [
        {"municipio_id": mid, "nome": nomes.get(mid, f"Município #{mid}"), "total": total}
        for mid, total in contagem.items()
    ]
    ranking.sort(key=lambda r: r["total"], reverse=True)
    return ranking


def _totais_professores_alunos(db, ciclo_id=None):
    """(professores, alunos, por_municipio) das adesões APROVADAS. Alunos = matrículas do Infantil 3 + 4 + 5.

    por_municipio = {"<municipio_id>": {"professores": n, "alunos": n}}.
    Se a consulta falhar (ex.: tabela ainda sem dados), devolve zeros e não derruba o resumo da galeria.
    """
    try:
        def montar_adesoes():
            q = db.table("adesoes").select("id, municipio_id").eq("status", "aprovada")
            if ciclo_id:
                q = q.eq("ciclo_id", ciclo_id)
            return q.order("id")

        adesoes = fetch_all(montar_adesoes)
        municipio_da_adesao = {a["id"]: a.get("municipio_id") for a in adesoes}
        ids = list(municipio_da_adesao.keys())
        professores = alunos = 0
        por_municipio = {}
        for i in range(0, len(ids), 100):  # em lotes, para não estourar o tamanho da URL
            linhas = (
                db.table("adesao_escolas")
                .select("adesao_id, quantidade_professores, matricula_infantil_3, matricula_infantil_4, matricula_infantil_5")
                .in_("adesao_id", ids[i:i + 100])
                .execute()
                .data
                or []
            )
            for l in linhas:
                prof = int(l.get("quantidade_professores") or 0)
                alu = sum(int(l.get(c) or 0) for c in ("matricula_infantil_3", "matricula_infantil_4", "matricula_infantil_5"))
                professores += prof
                alunos += alu
                mid = municipio_da_adesao.get(l.get("adesao_id"))
                if mid is not None:
                    acc = por_municipio.setdefault(str(mid), {"professores": 0, "alunos": 0, "infantil_3": 0, "infantil_4": 0, "infantil_5": 0, "escolas": 0})
                    acc["escolas"] = acc.get("escolas", 0) + 1
                    acc["professores"] += prof
                    acc["alunos"] += alu
                    for _i in (3, 4, 5):
                        acc[f"infantil_{_i}"] += int(l.get(f"matricula_infantil_{_i}") or 0)
        return professores, alunos, por_municipio
    except Exception as erro:
        print(f"[galeria] não consegui somar professores/alunos: {erro}")
        return 0, 0, {}


@app.get("/api/admin/municipios-numeros")
def municipios_numeros():
    """Professores e alunos (Infantil 3+4+5) por município, das adesões aprovadas do ciclo ativo. Para o mapa do painel."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    try:
        db = get_client()
        _prof, _alu, por_municipio = _totais_professores_alunos(db, _ciclo_ativo_id(db))
        # totais gerais do sistema para a faixa do painel: coordenadores e apoiadores ativos
        try:
            perfis = fetch_all(lambda: db.table("perfis").select("id, role, ativo").order("id"))
        except Exception:  # noqa: BLE001 - coluna ativo ainda não criada
            perfis = fetch_all(lambda: db.table("perfis").select("id, role").order("id"))
        ativos = [p for p in perfis if p.get("ativo") is not False]
        inativos = {p["id"] for p in perfis if p.get("ativo") is False}
        cadastros = [c for c in fetch_all(lambda: db.table("coordenadores_cadastro").select("user_id, municipio_id").order("user_id")) if c.get("municipio_id")]
        # atuante = tem adesão validada na edição ativa (o cadastro continua, mas só conta depois da nova adesão)
        edicao = _ciclo_ativo_id(db)
        if edicao:
            validados = {a["coordenador_id"] for a in fetch_all(lambda: db.table("adesoes").select("id, coordenador_id").eq("status", "aprovada").eq("ciclo_id", edicao).order("id"))}
            cadastros = [c for c in cadastros if c["user_id"] in validados]
        coordenadores = sum(1 for c in cadastros if c["user_id"] not in inativos)
        coordenadores_desativados = sum(1 for c in cadastros if c["user_id"] in inativos)
        desativados_relatorios = sum(1 for p in perfis if p.get("ativo") is False and p.get("role") == "apoiador_relatorios")
        desativados_visitas = sum(1 for p in perfis if p.get("ativo") is False and p.get("role") == "apoiador_visitas")
        apoiadores_relatorios = sum(1 for p in ativos if p.get("role") == "apoiador_relatorios")
        apoiadores_visitas = sum(1 for p in ativos if p.get("role") == "apoiador_visitas")
        return jsonify({"por_municipio": por_municipio, "coordenadores": coordenadores,
                        "apoiadores_relatorios": apoiadores_relatorios, "apoiadores_visitas": apoiadores_visitas,
                        "coordenadores_desativados": coordenadores_desativados,
                        "apoiadores_relatorios_desativados": desativados_relatorios, "apoiadores_visitas_desativados": desativados_visitas})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.get("/api/galeria")
def galeria_documentos():
    ciclo_id = request.args.get("ciclo_id") or None
    if ciclo_id == "ativo":
        # a galeria pede "o ciclo atual" sem esperar a lista de ciclos chegar
        ciclo_id = _em_cache("ciclo_ativo_galeria", 60, _ciclo_ativo_ou_recente)

    if request.args.get("ciclos") == "1":
        # Ciclos (edições) para o seletor da galeria pública
        try:
            return jsonify(_em_cache("ciclos_galeria", 120, _ciclos_publicos))
        except Exception as e:
            return jsonify({"error": str(e)}), 500

    if request.args.get("municipios") == "1":
        # Só os municípios que já têm alguma publicação na galeria
        try:
            return jsonify(_em_cache(f"municipios_galeria|{ciclo_id}", 300, lambda: sorted(
                [{"id": r["municipio_id"], "nome": r["nome"], "publicacoes": r["total"]} for r in _galeria_ranking(get_client(), ciclo_id)],
                key=lambda m: m["nome"],
            )))
        except Exception as e:
            return jsonify({"error": str(e)}), 500

    if request.args.get("resumo") == "1":
        # Números gerais do topo da galeria
        try:
            def calcular():
                db = get_client()
                def montar_publicados():
                    query = (
                        db.table("documentos")
                        .select("id, municipio_id, visualizacoes")
                        .eq("status", "aprovado")
                        .eq("na_galeria", True)
                    )
                    if ciclo_id:
                        query = query.eq("ciclo_id", ciclo_id)
                    return query.order("id")

                publicados = fetch_all(montar_publicados)
                escolas = _em_cache(f"mapa_escolas|{ciclo_id}", 300, lambda: escolas_participantes_municipio(db, None, ciclo_id))
                municipios = {d["municipio_id"] for d in publicados} | {e["municipio_id"] for e in escolas if e.get("municipio_id")}
                professores, alunos, por_municipio = _totais_professores_alunos(db, ciclo_id)
                total_escolas_ceara = None
                try:  # universo de escolas do painel (para calcular a % atendida)
                    total_escolas_ceara = db.table("escolas").select("id", count="exact").eq("tipo", TIPO_ESCOLA_PAINEL).limit(1).execute().count
                except Exception as e_tot:  # noqa: BLE001
                    print(f"[galeria] não consegui contar as escolas do Ceará: {e_tot}")
                # coordenadores dos municípios participantes (um cadastro por coordenador)
                total_coordenadores = 0
                try:
                    for c in fetch_all(lambda: db.table("coordenadores_cadastro").select("user_id, municipio_id").order("user_id")):
                        chave = str(c.get("municipio_id"))
                        if chave in por_municipio:
                            por_municipio[chave]["coordenadores"] = por_municipio[chave].get("coordenadores", 0) + 1
                            total_coordenadores += 1
                except Exception as e_coord:  # noqa: BLE001
                    print(f"[galeria] não consegui contar os coordenadores: {e_coord}")
                try:  # nomes dos municípios com adesão (a janela "Municípios participantes" lista todos, não só os que já publicaram)
                    nomes_mun = {str(m["id"]): m["nome"] for m in fetch_all(lambda: db.table("municipios").select("id, nome").order("id"))}
                    for chave, dados_mun in por_municipio.items():
                        dados_mun["nome"] = nomes_mun.get(chave, "")
                except Exception as e_nomes:  # noqa: BLE001
                    print(f"[galeria] não consegui os nomes dos municípios: {e_nomes}")
                infantil = {f"infantil_{i}": sum(v.get(f"infantil_{i}", 0) for v in por_municipio.values()) for i in (3, 4, 5)}
                escolas_na_adesao = sum(v.get("escolas", 0) for v in por_municipio.values())
                return {
                    "escolas_com_acoes": len(escolas),
                    **infantil,
                    "total_escolas_ceara": total_escolas_ceara,
                    "municipios": len(municipios),
                    "escolas": escolas_na_adesao or len(escolas),
                    "professores": professores,
                    "alunos": alunos,
                    "coordenadores": total_coordenadores,
                    "por_municipio": por_municipio,
                    "publicacoes": len(publicados),
                    "visualizacoes": sum(d.get("visualizacoes") or 0 for d in publicados),
                }
            return jsonify(_em_cache(f"resumo_galeria|{ciclo_id}", 60, calcular))
        except Exception as e:
            return jsonify({"error": str(e)}), 500

    if request.args.get("mapa") == "1":
        # Escolas participantes do Ceará inteiro, para o mapa geral
        try:
            return jsonify(_em_cache(f"mapa_escolas|{ciclo_id}", 300, lambda: escolas_participantes_municipio(get_client(), None, ciclo_id)))
        except Exception as e:
            return jsonify({"error": str(e)}), 500

    municipio_id = request.args.get("municipio_id")

    if request.args.get("escolas") == "1":
        if not municipio_id:
            return jsonify({"error": "Parâmetro 'municipio_id' é obrigatório."}), 400
        try:
            return jsonify(escolas_participantes_municipio(get_client(), municipio_id, ciclo_id))
        except Exception as e:
            return jsonify({"error": str(e)}), 500

    if request.args.get("ranking") == "1":
        try:
            return jsonify(_galeria_ranking(get_client(), ciclo_id))
        except Exception as e:
            return jsonify({"error": str(e)}), 500

    if not municipio_id:
        try:
            db = get_client()
            return jsonify(_galeria_feed(db, None, ciclo_id))
        except Exception as e:
            return jsonify({"error": str(e)}), 500

    try:
        db = get_client()
        return jsonify(_galeria_feed(db, municipio_id, ciclo_id))
    except Exception as e:
        return jsonify({"error": str(e)}), 500


def _atualizar_caches_galeria(db, documento_id, campo, novo_total):
    """Depois de contar uma visualização/curtida, acerta os caches desta instância para o número
    aparecer na hora (o resumo do topo ficava até 5 min parado). Em outras instâncias do servidor
    o resumo se acerta sozinho em até 60 s (validade do cache)."""
    try:
        alvo = str(documento_id)
        for docs, _expira in list(_CACHE_FEED.values()):
            for d in docs:
                if str(d.get("id")) == alvo:
                    d[campo] = novo_total
        if campo != "visualizacoes":
            return
        chaves = [c for c in list(_CACHE_GERAL) if c.startswith("resumo_galeria|")]
        if not chaves:
            return
        ciclo_doc = None
        if any(c.split("|", 1)[1] not in ("None", "") for c in chaves):  # só consulta se houver resumo de um ciclo específico
            linha = db.table("documentos").select("ciclo_id").eq("id", documento_id).limit(1).execute().data or []
            ciclo_doc = str(linha[0]["ciclo_id"]) if linha and linha[0].get("ciclo_id") else None
        for chave in chaves:
            em_cache = _CACHE_GERAL.get(chave)
            if not em_cache or not isinstance(em_cache[0], dict):
                continue
            ciclo_da_chave = chave.split("|", 1)[1]
            if ciclo_da_chave in ("None", "") or ciclo_da_chave == ciclo_doc:
                em_cache[0]["visualizacoes"] = (em_cache[0].get("visualizacoes") or 0) + 1
    except Exception as erro:  # noqa: BLE001
        print(f"[galeria] não consegui atualizar o cache: {erro}")


@app.post("/api/galeria")
def galeria_acao():
    body = request.get_json(force=True, silent=True) or {}
    acao = body.get("acao")
    documento_id = body.get("documento_id")
    campo = {"curtir": "curtidas", "visualizar": "visualizacoes"}.get(acao)

    if not campo or not documento_id:
        return jsonify({"error": "Envie 'acao' ('curtir' ou 'visualizar') e 'documento_id'."}), 400

    try:
        db = get_client()
        novo_total = None
        try:
            # soma direto no banco, de uma vez (não perde contagem quando várias pessoas abrem juntas)
            novo_total = db.rpc("incrementar_contador_documento", {"p_id": str(documento_id), "p_campo": campo}).execute().data
        except Exception as erro_rpc:  # função ainda não criada no banco: usa o modo antigo
            print(f"[galeria] função incrementar_contador_documento indisponível ({erro_rpc}); usando modo antigo")
        if novo_total is None:
            # só publicações que estão na galeria podem receber curtida/visualização
            atual = (
                db.table("documentos").select(campo).eq("id", documento_id).eq("na_galeria", True).single().execute().data
            )
            novo_total = (atual.get(campo) or 0) + 1
            db.table("documentos").update({campo: novo_total}).eq("id", documento_id).execute()
        _atualizar_caches_galeria(db, documento_id, campo, int(novo_total))
        return jsonify({campo: int(novo_total)})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ------------------------------------------------------------
# ADESÃO AO PROGRAMA
#   1) o coordenador se cadastra pelo link público (POST /api/cadastro-coordenador);
#   2) depois de entrar, escolhe o município e as escolas que vão participar e
#      preenche a ficha de adesão (GET/POST /api/adesao);
#   3) o administrador confere e aprova (GET /api/admin/adesoes, POST .../aprovar):
#      ao aprovar, o coordenador passa a ter acesso ao município e as escolas
#      escolhidas entram no programa do ciclo.
# Por enquanto não há envio de e-mail nem assinatura eletrônica.
# ------------------------------------------------------------
_CADASTROS_POR_IP: dict[str, list[float]] = {}


def _so_digitos(valor):
    return re.sub(r"\D", "", str(valor or ""))


def _cpf_valido(cpf):
    d = _so_digitos(cpf)
    if len(d) != 11 or d == d[0] * 11:
        return False
    for n in (9, 10):
        soma = sum(int(d[i]) * (n + 1 - i) for i in range(n))
        if (soma * 10) % 11 % 10 != int(d[n]):
            return False
    return True


def _texto(valor, limite=200):
    return " ".join(str(valor or "").split())[:limite] or None


def _inteiro(valor):
    try:
        return max(0, int(str(valor).strip() or 0))
    except (TypeError, ValueError):
        return 0


def _ip_da_requisicao():
    encaminhado = request.headers.get("X-Forwarded-For", "")
    return (encaminhado.split(",")[0].strip() if encaminhado else request.remote_addr) or "?"


def _excedeu_limite_cadastro(ip, maximo=8, janela=3600):
    """Freio simples contra cadastros em massa (por IP, em memória)."""
    agora = time.time()
    recentes = [t for t in _CADASTROS_POR_IP.get(ip, []) if agora - t < janela]
    if len(recentes) >= maximo:
        _CADASTROS_POR_IP[ip] = recentes
        return True
    recentes.append(agora)
    _CADASTROS_POR_IP[ip] = recentes
    if len(_CADASTROS_POR_IP) > 2000:
        _CADASTROS_POR_IP.clear()
    return False


@app.get("/api/cadastro/municipios")
def cadastro_municipios():
    """PÚBLICO: municípios para o coordenador escolher já no cadastro.
    Marca como 'ocupado' o que já tem coordenador aprovado e TIRA da lista o que já tem termo assinado."""
    try:
        def montar():
            db = get_client()
            municipios = db.table("municipios").select("id, nome").order("nome").execute().data or []
            fora = _coordenadores_de_outra_edicao(db)
            com_coordenador = {
                r["municipio_id"]
                for r in (db.table("municipios_extra").select("municipio_id, responsavel_id").execute().data or [])
                if r.get("responsavel_id") and r["responsavel_id"] not in fora
            }
            # Município com termo assinado (adesão enviada ou aprovada no ciclo ativo) não aceita nova adesão: sai da lista
            ciclo_id = _ciclo_ativo_id(db)
            com_termo = set()
            if ciclo_id:
                # qualquer adesão do ciclo (rascunho, devolvida, em análise ou aprovada) já "reserva" o município
                linhas = db.table("adesoes").select("municipio_id, coordenador_id, status").eq("ciclo_id", ciclo_id).execute().data or []
                linhas = _adesoes_que_reservam(db, linhas)
                com_termo = {l["municipio_id"] for l in linhas if l.get("municipio_id")}
            # município já escolhido por outro coordenador no cadastro (e que não foi desativado) também sai da lista
            try:
                inativos = {p["id"] for p in (db.table("perfis").select("id").eq("ativo", False).execute().data or [])}
            except Exception:  # noqa: BLE001 - coluna ativo ainda não criada
                inativos = set()
            for c in fetch_all(lambda: db.table("coordenadores_cadastro").select("user_id, municipio_id").order("user_id")):
                if c.get("municipio_id") and c["user_id"] not in inativos and c["user_id"] not in fora:
                    com_termo.add(c["municipio_id"])
            return [
                {"id": m["id"], "nome": m["nome"], "ocupado": m["id"] in com_coordenador}
                for m in municipios if m["id"] not in com_termo
            ]
        return jsonify(_em_cache("cadastro_municipios", 30, montar))
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


# ------------------------------------------------------------
# Foto do coordenador: fica SÓ no Google Drive (pasta "Fotos dos Coordenadores", arquivo <id do usuário>.jpg).
# Nada é guardado no banco: para achar a foto, procuramos o arquivo pelo nome.
# ------------------------------------------------------------
PASTA_FOTOS_COORDENADORES = "Fotos dos Coordenadores"
_CACHE_FOTOS_IDS = {"mapa": None, "expira": 0.0}   # user_id -> id do arquivo no Drive
_CACHE_FOTOS_POR_ID = {}                           # id do arquivo no Drive -> bytes (o conteúdo de um id nunca muda)
_PRECARGA_FOTOS = {"rodando": False}


def _precarregar_fotos(ids):
    """Baixa em segundo plano as fotos que ainda não estão na memória, para a lista abrir já com todas."""
    def trabalhar(file_id):
        try:
            if file_id not in _CACHE_FOTOS_POR_ID:
                _CACHE_FOTOS_POR_ID[file_id] = baixar_arquivo(get_drive_service(), file_id)
        except Exception as e:  # noqa: BLE001
            print(f"[foto] pré-carga {file_id}: {e}")

    def rodar():
        try:
            from concurrent.futures import ThreadPoolExecutor
            faltam = [f for f in ids if f not in _CACHE_FOTOS_POR_ID][:300]
            with ThreadPoolExecutor(max_workers=6) as ex:
                list(ex.map(trabalhar, faltam))
        finally:
            _PRECARGA_FOTOS["rodando"] = False

    if not _PRECARGA_FOTOS["rodando"] and any(f not in _CACHE_FOTOS_POR_ID for f in ids):
        _PRECARGA_FOTOS["rodando"] = True
        threading.Thread(target=rodar, daemon=True).start()


_CACHE_FOTOS_BYTES = {}                            # user_id -> (bytes, expira_em)


_CACHE_PASTA_FOTOS = {"id": None}   # o id da pasta não muda: evita uma consulta ao Drive a cada foto
_CACHE_FOTOS_SEM = {}               # user_id -> até quando não procurar de novo (quem não tem foto)


def _pasta_fotos_coordenadores(service):
    if _CACHE_PASTA_FOTOS["id"]:
        return _CACHE_PASTA_FOTOS["id"]
    raiz = os.environ.get("DRIVE_ROOT_FOLDER_ID")
    if not raiz:
        raise RuntimeError("DRIVE_ROOT_FOLDER_ID não está configurado no .env.")
    _CACHE_PASTA_FOTOS["id"] = get_or_create_subfolder(service, raiz, PASTA_FOTOS_COORDENADORES)
    return _CACHE_PASTA_FOTOS["id"]


def _mapa_fotos_coordenadores(forcar=False):
    """{user_id: id do arquivo no Drive}. Uma consulta ao Drive a cada 5 minutos."""
    agora = time.time()
    if not forcar and _CACHE_FOTOS_IDS["mapa"] is not None and _CACHE_FOTOS_IDS["expira"] > agora:
        return _CACHE_FOTOS_IDS["mapa"]
    service = get_drive_service()
    pasta = _pasta_fotos_coordenadores(service)
    mapa, pagina = {}, None
    while True:
        r = service.files().list(
            q=f"'{pasta}' in parents and trashed = false", fields="nextPageToken, files(id, name)", pageSize=1000,
            orderBy="createdTime desc",  # se houver duas fotos com o mesmo nome, vale a mais nova
            pageToken=pagina, supportsAllDrives=True, includeItemsFromAllDrives=True,
        ).execute()
        for f in r.get("files", []):
            nome = f["name"]
            if nome.lower().endswith(".jpg"):
                mapa.setdefault(nome[:-4], f["id"])
        pagina = r.get("nextPageToken")
        if not pagina:
            break
    _CACHE_FOTOS_IDS["mapa"], _CACHE_FOTOS_IDS["expira"] = mapa, agora + 300
    _precarregar_fotos(list(mapa.values()))
    return mapa


def _salvar_foto_coordenador(user_id, data_url):
    """Grava (ou troca) a foto do coordenador no Drive. `data_url` = 'data:image/jpeg;base64,...'."""
    import base64
    conteudo = base64.b64decode(data_url.split(",", 1)[1])
    service = get_drive_service()
    pasta = _pasta_fotos_coordenadores(service)
    # Busca só o arquivo deste usuário (uma consulta pequena), em vez de listar a pasta inteira de todos os coordenadores
    nome_arq = f"{str(user_id).replace(chr(39), '').replace(chr(92), '')}.jpg"
    antigos = []
    try:
        r = service.files().list(
            q=f"'{pasta}' in parents and name = '{nome_arq}' and trashed = false", fields="files(id)",
            supportsAllDrives=True, includeItemsFromAllDrives=True,
        ).execute()
        antigos = [f["id"] for f in r.get("files", [])]
    except Exception as e:  # noqa: BLE001
        print(f"[foto] não consegui procurar a foto anterior de {user_id}: {e}")
    novo_id = upload_arquivo_privado(service, pasta, nome_arq, conteudo, "image/jpeg")
    for antigo in antigos:
        try:
            apagar_arquivo(service, antigo)
        except Exception as e:  # noqa: BLE001
            print(f"[foto] não consegui apagar a foto anterior {antigo}: {e}")
    if _CACHE_FOTOS_IDS["mapa"] is not None:
        _CACHE_FOTOS_IDS["mapa"][str(user_id)] = novo_id
    for k in [k for k in _CACHE_FOTOS_BYTES if k.startswith(f"{user_id}|")]:
        _CACHE_FOTOS_BYTES.pop(k, None)
    _CACHE_FOTOS_SEM.pop(str(user_id), None)


def _foto_valida(valor):
    return isinstance(valor, str) and valor.startswith("data:image/jpeg;base64,") and len(valor) <= 200_000


MSG_FOTO_OBRIGATORIA = "A foto é obrigatória. Escolha uma foto com o rosto bem visível."


def _tem_foto_coordenador(user_id):
    """True se a pessoa já tem foto no Drive. Se o Drive não responder, devolve True (não bloqueia o cadastro por falha de rede)."""
    try:
        if str(user_id) in (_mapa_fotos_coordenadores() or {}):
            return True
        service = get_drive_service()
        nome_arq = f"{str(user_id).replace(chr(39), '').replace(chr(92), '')}.jpg"
        r = service.files().list(
            q=f"'{_pasta_fotos_coordenadores(service)}' in parents and name = '{nome_arq}' and trashed = false",
            fields="files(id)", supportsAllDrives=True, includeItemsFromAllDrives=True,
        ).execute()
        return bool(r.get("files"))
    except Exception as e:  # noqa: BLE001
        print(f"[foto] não consegui conferir a foto de {user_id}: {e}")
        return True


@app.get("/api/apoio/coordenadores")
def coordenadores_do_apoiador():
    """Só consulta: coordenadores dos municípios do Apoiador de Relatórios (o administrador vê todos)."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    permitido, meus_municipios = _alcance_certificados(user, jwt)
    if not permitido:
        return jsonify({"error": "Apenas administradores ou apoiadores de relatórios."}), 403
    try:
        db = get_client()
        meu = lambda m: m is not None and (meus_municipios is None or int(m) in meus_municipios)
        try:
            inativos = {p["id"] for p in (_com_tentativas(lambda: db.table("perfis").select("id").eq("ativo", False).execute()).data or [])}
        except Exception:  # noqa: BLE001 - coluna ativo ainda não criada
            inativos = set()
        por_id = {}
        for c in fetch_all(lambda: db.table("coordenadores_cadastro").select("user_id, nome, email, telefone1, telefone2, municipio_id").order("user_id")):
            if meu(c.get("municipio_id")) and c["user_id"] not in inativos:
                por_id[c["user_id"]] = c
        # coordenador ligado ao município sem ficha de cadastro (inserido pelo administrador)
        for r in fetch_all(lambda: db.table("municipios_extra").select("municipio_id, responsavel_id, responsavel_nome, responsavel_email").order("municipio_id")):
            uid = r.get("responsavel_id")
            if uid and meu(r.get("municipio_id")) and uid not in inativos:
                c = por_id.setdefault(uid, {"user_id": uid, "nome": r.get("responsavel_nome"), "email": r.get("responsavel_email")})
                c["municipio_id"] = r["municipio_id"]
        nomes_mun = {m["id"]: m["nome"] for m in fetch_all(lambda: db.table("municipios").select("id, nome").order("id"))}
        ciclo_id = _ciclo_ativo_id(db)
        adesoes, compromissos = {}, {}
        if ciclo_id and por_id:
            adesoes = {a["coordenador_id"]: a.get("status") for a in fetch_all(lambda: db.table("adesoes").select("id, coordenador_id, status").eq("ciclo_id", ciclo_id).order("id"))}
            compromissos = {c["coordenador_id"]: c.get("assinado_em") for c in fetch_all(lambda: db.table("compromissos").select("coordenador_id, assinado_em").eq("ciclo_id", ciclo_id).order("coordenador_id"))}
        saida = [{
            "user_id": uid, "nome": c.get("nome") or "", "email": c.get("email") or "",
            "telefone1": c.get("telefone1"), "telefone2": c.get("telefone2"),
            "municipio": nomes_mun.get(c.get("municipio_id"), ""),
            "adesao_status": adesoes.get(uid) or "sem_ficha", "compromisso_em": compromissos.get(uid),
        } for uid, c in por_id.items()]
        saida.sort(key=lambda x: (x["municipio"].lower(), x["nome"].lower()))
        return jsonify(saida)
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


def _foto_do_meu_coordenador(user, coordenador_id):
    """Apoiador de Relatórios: pode ver a foto dos coordenadores dos municípios dele."""
    perfil = carregar_perfil(user)
    if perfil.get("role") != "apoiador_relatorios":
        return False
    meus = {int(m) for m in (perfil.get("municipios_ids") or [])}
    db = get_client()
    linhas = db.table("coordenadores_cadastro").select("municipio_id").eq("user_id", coordenador_id).execute().data or []
    linhas += db.table("municipios_extra").select("municipio_id").eq("responsavel_id", coordenador_id).execute().data or []
    return any(r.get("municipio_id") is not None and int(r["municipio_id"]) in meus for r in linhas)


@app.get("/api/coordenador-foto")
def coordenador_foto():
    """Foto do coordenador (para <img>): o administrador vê de qualquer um; o apoiador de relatórios, dos
    municípios dele; o coordenador, só a própria."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    alvo = (request.args.get("user_id") or "").strip() or getattr(user, "id", None)
    if not alvo or len(str(alvo)) > 64:
        return Response(status=404)
    if str(alvo) != str(getattr(user, "id", "")) and not require_admin(jwt, user) and not _foto_do_meu_coordenador(user, str(alvo)):
        return jsonify({"error": "Sem permissão."}), 403
    alvo = str(alvo)
    agora = time.time()
    # "v" muda quando alguém salva uma foto: então esta instância não pode confiar no que guardou antes
    versao = (request.args.get("v") or "0")[:20]
    chave = f"{alvo}|{versao}"
    em_cache = _CACHE_FOTOS_BYTES.get(chave)
    if em_cache and em_cache[1] > agora:
        return Response(em_cache[0], mimetype="image/jpeg", headers={"Cache-Control": "private, max-age=3600"})
    try:
        file_id = _mapa_fotos_coordenadores().get(alvo)
        if not file_id and (versao != "0" or _CACHE_FOTOS_SEM.get(alvo, 0) <= agora):
            # Na Vercel cada instância tem a sua própria lista: se a foto foi salva por outra, a lista pode estar velha.
            # Confere direto no Drive só este usuário (consulta pequena) antes de dizer que não tem foto.
            service = get_drive_service()
            r = service.files().list(
                q=f"'{_pasta_fotos_coordenadores(service)}' in parents and name = '{alvo.replace(chr(39), '').replace(chr(92), '')}.jpg' and trashed = false",
                fields="files(id)", orderBy="createdTime desc", supportsAllDrives=True, includeItemsFromAllDrives=True,
            ).execute()
            achados = r.get("files", [])
            if achados:
                file_id = achados[0]["id"]
                if _CACHE_FOTOS_IDS["mapa"] is not None:
                    _CACHE_FOTOS_IDS["mapa"][alvo] = file_id
            else:
                _CACHE_FOTOS_SEM[alvo] = agora + 60
        if not file_id:
            return Response(status=404, headers={"Cache-Control": "private, max-age=10"})
        try:
            conteudo = _CACHE_FOTOS_POR_ID.get(file_id)
            if conteudo is None:
                conteudo = baixar_arquivo(get_drive_service(), file_id)
                if len(_CACHE_FOTOS_POR_ID) > 500:
                    _CACHE_FOTOS_POR_ID.clear()
                _CACHE_FOTOS_POR_ID[file_id] = conteudo
        except Exception:  # noqa: BLE001
            # o arquivo da lista pode ser de uma foto já trocada (lista velha nesta instância): confere o nome direto
            service = get_drive_service()
            r = service.files().list(
                q=f"'{_pasta_fotos_coordenadores(service)}' in parents and name = '{alvo.replace(chr(39), '').replace(chr(92), '')}.jpg' and trashed = false",
                fields="files(id)", supportsAllDrives=True, includeItemsFromAllDrives=True,
            ).execute()
            achados = r.get("files", [])
            if not achados:
                return Response(status=404, headers={"Cache-Control": "private, max-age=10"})
            file_id = achados[0]["id"]
            if _CACHE_FOTOS_IDS["mapa"] is not None:
                _CACHE_FOTOS_IDS["mapa"][alvo] = file_id
            conteudo = baixar_arquivo(service, file_id)
    except Exception as e:  # noqa: BLE001
        print(f"[foto] {alvo}: {e}")
        return Response(status=404)
    if len(_CACHE_FOTOS_BYTES) > 300:
        _CACHE_FOTOS_BYTES.clear()
    _CACHE_FOTOS_BYTES[chave] = (conteudo, agora + 3600)
    return Response(conteudo, mimetype="image/jpeg", headers={"Cache-Control": "private, max-age=3600"})


@app.post("/api/coordenador-foto")
def trocar_coordenador_foto():
    """O próprio coordenador (ou o administrador, passando user_id) coloca/troca a foto."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    body = request.get_json(force=True, silent=True) or {}
    alvo = str(body.get("user_id") or getattr(user, "id", "") or "")
    if alvo != str(getattr(user, "id", "")) and not require_admin(jwt, user):
        return jsonify({"error": "Sem permissão."}), 403
    if not alvo or not _foto_valida(body.get("foto")):
        return jsonify({"error": "Envie uma foto (JPG ou PNG)."}), 400
    try:
        _salvar_foto_coordenador(alvo, body["foto"])
        return jsonify({"ok": True})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": f"Não consegui guardar a foto no Drive: {e}"}), 500


@app.get("/api/meus-dados")
def meus_dados():
    """Dados do próprio coordenador (telefones e se já tem foto). tem_foto = None quando o Drive não respondeu."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    uid = str(getattr(user, "id", ""))
    try:
        db = get_client()
        cad = (db.table("coordenadores_cadastro").select("nome, email, cpf, telefone1, telefone2").eq("user_id", uid).limit(1).execute().data or [{}])[0]
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500
    try:
        tem_foto = uid in _mapa_fotos_coordenadores()
    except Exception as e:  # noqa: BLE001
        print(f"[foto] não consegui conferir a foto de {uid}: {e}")
        tem_foto = None
    return jsonify({"nome": cad.get("nome"), "email": cad.get("email") or getattr(user, "email", None), "cpf": cad.get("cpf") or "",
                    "telefone1": cad.get("telefone1") or "", "telefone2": cad.get("telefone2") or "", "tem_foto": tem_foto})


@app.post("/api/meus-dados")
def salvar_meus_dados():
    """O coordenador corrige só os próprios telefones (nome, CPF e e-mail ficam com a administração)."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    uid = str(getattr(user, "id", ""))
    body = request.get_json(force=True, silent=True) or {}
    telefone1 = _texto(body.get("telefone1"), 20)
    telefone2 = _texto(body.get("telefone2"), 20)
    if not telefone1:
        return jsonify({"error": "Informe o telefone principal."}), 400
    try:
        db = get_client()
        achou = db.table("coordenadores_cadastro").select("user_id").eq("user_id", uid).limit(1).execute().data or []
        if not achou:
            return jsonify({"error": "Cadastro de coordenador não encontrado."}), 404
        db.table("coordenadores_cadastro").update({"telefone1": telefone1, "telefone2": telefone2 or None}).eq("user_id", uid).execute()
        return jsonify({"ok": True})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.post("/api/cadastro-coordenador")
def cadastrar_coordenador():
    """Cadastro PÚBLICO do coordenador (link enviado às pessoas). Cria o login e o perfil
    'municipio' ainda SEM município: o município só é liberado quando o admin aprova a adesão."""
    body = request.get_json(force=True, silent=True) or {}
    if body.get("website"):  # campo-isca: pessoas não preenchem, robôs sim
        return jsonify({"ok": True}), 201
    if _excedeu_limite_cadastro(_ip_da_requisicao()):
        return jsonify({"error": "Muitas tentativas. Aguarde um pouco e tente de novo."}), 429

    nome = _texto(body.get("nome"), 150)
    email = (body.get("email") or "").strip().lower()
    senha = body.get("senha") or ""
    cpf = _so_digitos(body.get("cpf"))
    rg = _texto(body.get("rg"), 30)
    telefone1 = _texto(body.get("telefone1"), 20)
    telefone2 = _texto(body.get("telefone2"), 20)
    foto = body.get("foto") or ""
    if not _foto_valida(foto):
        return jsonify({"error": "Envie a sua foto (JPG ou PNG, rosto bem visível)."}), 400
    try:
        municipio_id = int(body.get("municipio_id"))
    except (TypeError, ValueError):
        return jsonify({"error": "Escolha o município em que você vai atuar."}), 400

    if not nome or len(nome) < 3:
        return jsonify({"error": "Informe o seu nome completo."}), 400
    if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
        return jsonify({"error": "Informe um e-mail válido."}), 400
    if not _cpf_valido(cpf):
        return jsonify({"error": "CPF inválido. Confira os números."}), 400
    if not telefone1 or len(_so_digitos(telefone1)) < 10:
        return jsonify({"error": "Informe um telefone com DDD."}), 400
    if len(senha) < 6:
        return jsonify({"error": "A senha deve ter pelo menos 6 caracteres."}), 400

    uid = None
    db = get_client()
    try:
        if not (db.table("municipios").select("id").eq("id", municipio_id).limit(1).execute().data or []):
            return jsonify({"error": "Município não encontrado."}), 400
        ja_tem = db.table("municipios_extra").select("responsavel_id").eq("municipio_id", municipio_id).limit(1).execute().data or []
        if ja_tem and ja_tem[0].get("responsavel_id") and ja_tem[0]["responsavel_id"] not in _coordenadores_de_outra_edicao(db):
            return jsonify({"error": "Este município já tem coordenador(a) cadastrado(a). Fale com o administrador."}), 409
        if (db.table("coordenadores_cadastro").select("user_id").eq("cpf", cpf).limit(1).execute().data or []):
            return jsonify({"error": "Já existe um cadastro com este CPF. Entre com o seu e-mail e senha."}), 409
        try:
            criado = db.auth.admin.create_user({
                "email": email,
                "password": senha,
                "email_confirm": True,  # sem envio de e-mail por enquanto
                "user_metadata": {"nome": nome},
            })
        except Exception as e:  # noqa: BLE001
            texto = str(e).lower()
            if "already" in texto or "registered" in texto or "exists" in texto:
                return jsonify({"error": "Este e-mail já está cadastrado. Entre com o seu e-mail e senha."}), 409
            raise
        uid = criado.user.id
        db.table("perfis").upsert(
            {"id": uid, "nome": nome, "role": "municipio", "municipio_id": None}, on_conflict="id"
        ).execute()
        db.table("coordenadores_cadastro").upsert(
            {"user_id": uid, "nome": nome, "cpf": cpf, "rg": rg, "telefone1": telefone1,
             "telefone2": telefone2, "email": email, "municipio_id": municipio_id},
            on_conflict="user_id",
        ).execute()
        _salvar_foto_coordenador(uid, foto)  # a foto fica só no Google Drive (nada no banco)
        limpar_caches_perfil()
        return jsonify({"ok": True}), 201
    except Exception as e:  # noqa: BLE001
        if uid:  # não deixa um login "pela metade"
            try:
                db.auth.admin.delete_user(uid)
            except Exception:  # noqa: BLE001
                pass
        return jsonify({"error": f"Não foi possível concluir o cadastro: {e}"}), 500


def _eh_coordenador(user):
    return DEV_SKIP_AUTH or carregar_perfil(user).get("role") == "municipio"


MSG_COMPROMISSO_DEPOIS = "O termo de compromisso é liberado depois que o administrador aprovar a sua adesão nesta edição."


def _coordenadores_de_outra_edicao(db):
    """Coordenadores que atuaram em outra edição e ainda não fizeram adesão na ativa: podem continuar ou não.
    Ficam só com o cadastro: não aguardam liberação nem prendem o município."""
    edicao = _ciclo_ativo_id(db)
    if not edicao:
        return set()
    adesoes = fetch_all(lambda: db.table("adesoes").select("id, coordenador_id, ciclo_id, status").order("id"))
    antes = {a["coordenador_id"] for a in adesoes if a["ciclo_id"] != edicao and a["status"] == "aprovada"}
    antes |= {x["coordenador_id"] for x in (db.table("compromissos").select("coordenador_id, ciclo_id, assinado_em").neq("ciclo_id", edicao).execute().data or []) if x.get("assinado_em")}
    return antes - {a["coordenador_id"] for a in adesoes if a["ciclo_id"] == edicao}


def _aguardando_adesao(user):
    """Coordenador sem adesão aprovada na edição ativa."""
    perfil = carregar_perfil(user)
    return perfil.get("role") == "municipio" and perfil.get("municipio_id") is None


def _ids_grupos_documentos(db):
    """Ids da(s) linha(s) de ações_pedagogicas que são "Documentos" (PDF). Eles não passam por aprovação,
    mas o Apoiador de Relatórios analisa igual às ações."""
    return [a["id"] for a in (db.table("acoes_pedagogicas").select("id").eq("exige_pdf", True).execute().data or [])]


def _em_paralelo(*tarefas):
    """Roda consultas independentes ao mesmo tempo e devolve os resultados na mesma ordem.

    Cada consulta ocupa uma vaga do limite global (_VAGAS_PARALELO). Se algo falhar no modo
    paralelo (ex.: o erro de soquete do Windows), refaz uma a uma, que é mais calmo."""
    def rodar(tarefa):
        with _VAGAS_PARALELO:
            return _com_tentativas(tarefa)

    if len(tarefas) == 1:
        return [rodar(tarefas[0])]
    try:
        with ThreadPoolExecutor(max_workers=len(tarefas)) as pool:
            return list(pool.map(rodar, tarefas))
    except Exception as erro:  # noqa: BLE001
        print(f"[adesao] consultas em paralelo falharam ({erro}); repetindo uma a uma")
        return [tarefa() for tarefa in tarefas]


def _hash_conteudo_adesao(campos, municipio_id, itens):
    """Impressão digital dos dados que aparecem no termo (campos, município e escolas com números).
    Serve para saber se a ficha mudou depois de o termo ser assinado."""
    base = {
        "campos": {k: (campos.get(k) or None) for k in sorted(CAMPOS_ADESAO)},
        "municipio_id": int(municipio_id) if municipio_id else None,
        "escolas": sorted(
            [str(i["escola_id"]), int(i.get("quantidade_professores") or 0), int(i.get("matricula_infantil_3") or 0),
             int(i.get("matricula_infantil_4") or 0), int(i.get("matricula_infantil_5") or 0)]
            for i in itens
        ),
    }
    return hashlib.sha256(json.dumps(base, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()


def _info_termo_assinado(row, itens):
    """None se não há termo assinado; senão nome, data e se ainda vale para os dados atuais da ficha."""
    if not row.get("termo_assinado_drive_id"):
        return None
    atual = _hash_conteudo_adesao(row, row.get("municipio_id"), itens)
    return {"nome": row.get("termo_assinado_nome"), "em": row.get("termo_assinado_em"),
            "atualizado": atual == row.get("termo_assinado_hash")}


def _sindicato_do_municipio(db, municipio_id):
    """Nome do sindicato rural do município (visão vw_municipio_sindicato); None se não achar."""
    if not municipio_id:
        return None
    try:
        r = db.table("vw_municipio_sindicato").select("sindicato_nome").eq("municipio_id", municipio_id).limit(1).execute().data or []
        return r[0].get("sindicato_nome") if r else None
    except Exception as e:  # noqa: BLE001
        print(f"[sindicato] {e}")
        return None


def _adesao_com_escolas(db, adesao, coord=None, ciclo_nome=None):
    """Anexa à adesão as escolas escolhidas (com nome) e os dados do município/coordenador.
    As consultas que não dependem umas das outras rodam ao mesmo tempo (a ficha abria devagar
    por esperar uma ida ao banco por vez)."""
    municipio_id = adesao.get("municipio_id")
    ciclo_id = adesao.get("ciclo_id")
    itens, m, c, ci, sind, escolha_sind = _em_paralelo(
        lambda: db.table("adesao_escolas").select("*").eq("adesao_id", adesao["id"]).execute().data or [],
        lambda: (db.table("municipios").select("id, nome, presidente_nome, email1").eq("id", municipio_id).limit(1).execute().data or []) if municipio_id else [],
        lambda: [] if coord is not None else (db.table("coordenadores_cadastro").select("*").eq("user_id", adesao["coordenador_id"]).limit(1).execute().data or []),
        lambda: [] if (ciclo_nome is not None or not ciclo_id) else (db.table("ciclos").select("nome").eq("id", ciclo_id).limit(1).execute().data or []),
        lambda: _sindicato_do_municipio(db, municipio_id),
        lambda: _escolha_termo_sindicato(db, municipio_id) if municipio_id else {},
    )
    nomes = {e["id"]: e for e in _escolas_por_ids(db, [i["escola_id"] for i in itens], "id, nome, tipo, endereco")}
    adesao["termo_assinado"] = _info_termo_assinado(adesao, itens)
    adesao.pop("termo_assinado_drive_id", None)
    adesao.pop("termo_assinado_hash", None)
    adesao["escolas"] = sorted(
        [{**i, "nome": (nomes.get(i["escola_id"]) or {}).get("nome", "—"),
          "tipo": (nomes.get(i["escola_id"]) or {}).get("tipo"),
          "endereco": (nomes.get(i["escola_id"]) or {}).get("endereco")} for i in itens],
        key=lambda x: (x["nome"] or "").lower(),
    )
    if municipio_id:
        adesao["municipio_nome"] = m[0]["nome"] if m else None
        adesao["sindicato_presidente_nome"] = (m[0].get("presidente_nome") if m else None) or None
        adesao["sindicato_nome"] = sind or None
        adesao["sindicato_presidente_cpf"] = (escolha_sind or {}).get("cpf")
        adesao["sindicato_presidente_email"] = (escolha_sind or {}).get("email") or (m[0].get("email1") if m else None)
    if coord is not None:
        adesao["coordenador"] = coord  # o chamador já tinha buscado: poupa uma ida ao banco
    else:
        adesao["coordenador"] = c[0] if c else None
    if ciclo_nome is not None:
        adesao["ciclo_nome"] = ciclo_nome
    elif ciclo_id:
        adesao["ciclo_nome"] = ci[0]["nome"] if ci else None
    return adesao


@app.get("/api/adesao/municipios")
def adesao_municipios():
    """Municípios para escolher na ficha; tira da lista os que já têm adesão enviada/aprovada (termo assinado) de OUTRA pessoa."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, _ = auth
    if not _eh_coordenador(user):
        return jsonify({"error": "Apenas coordenadores preenchem a ficha de adesão."}), 403
    try:
        db = get_client()
        municipios = _em_cache("adesao_municipios_base", 300, lambda: db.table("municipios").select("id, nome").order("nome").execute().data or [])
        ciclo_id = _ciclo_ativo_id(db)
        ocupados = set()
        if ciclo_id:
            linhas = (
                db.table("adesoes").select("municipio_id, coordenador_id, status")
                .eq("ciclo_id", ciclo_id).execute().data or []
            )
            linhas = _adesoes_que_reservam(db, linhas)
            ocupados = {l["municipio_id"] for l in linhas if l["coordenador_id"] != getattr(user, "id", None)}
        # município com termo assinado de OUTRA pessoa sai da lista (o do próprio coordenador continua, para ele ver a escolha)
        return jsonify([{"id": m["id"], "nome": m["nome"], "ocupado": False} for m in municipios if m["id"] not in ocupados])
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.get("/api/adesao/escolas")
def adesao_escolas_do_municipio():
    """Escolas de um município, para o coordenador marcar as que vão participar."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, _ = auth
    if not _eh_coordenador(user):
        return jsonify({"error": "Apenas coordenadores preenchem a ficha de adesão."}), 403
    municipio_id = request.args.get("municipio_id", type=int)
    try:
        db = get_client()
        # quem já tem município (liberado ou escolhido no cadastro) só vê as escolas dele
        fixo = carregar_perfil(user).get("municipio_id")
        if fixo is None and not DEV_SKIP_AUTH:
            cad = db.table("coordenadores_cadastro").select("municipio_id").eq("user_id", user.id).limit(1).execute().data or []
            fixo = cad[0].get("municipio_id") if cad else None
        if fixo is not None:
            municipio_id = int(fixo)
        if not municipio_id:
            return jsonify({"error": "Informe o município."}), 400
        escolas = _em_cache(
            f"adesao_escolas|{municipio_id}", 120,
            lambda: fetch_all(
                lambda: db.table("escolas").select("id, nome, tipo, endereco, latitude, longitude").eq("municipio_id", municipio_id).eq("tipo", TIPO_ESCOLA_PAINEL)
                .order("nome").order("id")
            ),
        )
        return jsonify(escolas)
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.put("/api/adesao/escola")
def adesao_atualizar_escola():
    """Coordenador corrige os dados de uma escola do SEU município enquanto monta a adesão.

    Serve também antes da aprovação (quando o município ainda não está no perfil e, por isso,
    o PUT /api/escolas, que depende da permissão do banco, não deixaria). A trava aqui é
    o município: só escolas do município escolhido no cadastro / já liberado.
    """
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, _ = auth
    if not _eh_coordenador(user):
        return jsonify({"error": "Apenas coordenadores editam escolas pela ficha de adesão."}), 403

    body = request.get_json(force=True, silent=True) or {}
    escola_id = body.get("id")
    if not escola_id:
        return jsonify({"error": "Campo 'id' é obrigatório."}), 400

    try:
        endereco = (body.get("endereco") or "").strip()
        if len(endereco) > 300:
            return jsonify({"error": "Endereço muito longo (máximo de 300 caracteres)."}), 400
        latitude = _coordenada(body.get("latitude"), 90, "Latitude")
        longitude = _coordenada(body.get("longitude"), 180, "Longitude")
    except ValueError as e:
        return jsonify({"error": str(e)}), 400
    if (latitude is None) != (longitude is None):
        return jsonify({"error": "Informe latitude e longitude juntas (ou deixe as duas vazias)."}), 400

    payload = {"endereco": endereco or None, "latitude": latitude, "longitude": longitude}
    if "tipo" in body:
        tipo = (body.get("tipo") or "").strip()
        if len(tipo) > 40:
            return jsonify({"error": "Tipo muito longo."}), 400
        payload["tipo"] = tipo or None
    if "nome" in body:
        nome, erro_nome = _nome_escola_valido(body.get("nome"))
        if erro_nome:
            return jsonify({"error": erro_nome}), 400
        payload["nome"] = nome

    try:
        db = get_client()
        fixo = carregar_perfil(user).get("municipio_id")
        if fixo is None and not DEV_SKIP_AUTH:
            cad = db.table("coordenadores_cadastro").select("municipio_id").eq("user_id", user.id).limit(1).execute().data or []
            fixo = cad[0].get("municipio_id") if cad else None
        if fixo is None and not DEV_SKIP_AUTH:
            return jsonify({"error": "Seu cadastro ainda não tem município."}), 403

        atual = db.table("escolas").select("municipio_id, nome").eq("id", escola_id).limit(1).execute().data or []
        if not atual or (fixo is not None and int(atual[0]["municipio_id"]) != int(fixo)):
            return jsonify({"error": "Escola não encontrada no seu município."}), 404

        if "nome" in payload and _norm_nome(atual[0]["nome"]) != _norm_nome(payload["nome"]):
            outras = fetch_all(lambda: db.table("escolas").select("id, nome").eq("municipio_id", atual[0]["municipio_id"]).order("id"))
            if any(o["id"] != escola_id and _norm_nome(o["nome"]) == _norm_nome(payload["nome"]) for o in outras):
                return jsonify({"error": "Já existe outra escola com esse nome neste município."}), 409

        atualizadas = db.table("escolas").update(payload).eq("id", escola_id).execute().data
        if not atualizadas:
            return jsonify({"error": "Escola não encontrada no seu município."}), 404
        _CACHE_ESCOLAS.clear()
        _CACHE_GERAL.clear()  # o mapa público usa latitude/longitude
        return jsonify(atualizadas[0])
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


TERMO_MAX_BYTES = 4 * 1024 * 1024  # limite de ~4,5 MB por requisição no Vercel


@app.post("/api/adesao/termo-assinado")
def enviar_termo_assinado():
    """O coordenador anexa o PDF do termo já assinado digitalmente (antes de enviar a adesão)."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, _ = auth
    if not _eh_coordenador(user):
        return jsonify({"error": "Apenas coordenadores anexam o termo assinado."}), 403

    arquivo = request.files.get("file")
    if not arquivo:
        return jsonify({"error": "Escolha o arquivo PDF do termo assinado."}), 400
    conteudo = arquivo.read()
    if len(conteudo) > TERMO_MAX_BYTES:
        return jsonify({"error": "O arquivo passa de 4 MB. Gere o PDF assinado de novo, em tamanho menor."}), 413
    if not conteudo.startswith(b"%PDF"):
        return jsonify({"error": "Envie o termo em PDF."}), 400

    try:
        db = get_client()
        ciclo_id = _ciclo_ativo_id(db)
        linhas = (
            db.table("adesoes").select("*").eq("ciclo_id", ciclo_id).eq("coordenador_id", user.id).limit(1).execute().data or []
        ) if ciclo_id else []
        if not linhas:
            return jsonify({"error": "Salve a ficha antes de anexar o termo assinado."}), 400
        adesao = linhas[0]
        if adesao["status"] == "aprovada":
            return jsonify({"error": "Esta adesão já foi aprovada."}), 403
        if not adesao.get("municipio_id"):
            return jsonify({"error": "Escolha o município antes de anexar o termo."}), 400
        itens = db.table("adesao_escolas").select("*").eq("adesao_id", adesao["id"]).execute().data or []
        if not itens:
            return jsonify({"error": "Marque as escolas participantes antes de anexar o termo."}), 400

        mun = db.table("municipios").select("nome").eq("id", adesao["municipio_id"]).limit(1).execute().data or []
        nome_mun = mun[0]["nome"] if mun else str(adesao["municipio_id"])
        agora = datetime.now(timezone.utc)
        nome_arquivo = f"Termo de Adesão assinado - {nome_mun} - {agora.strftime('%Y-%m-%d %H-%M')}.pdf"

        service = get_drive_service()
        pasta_municipio = garantir_pasta_municipio(db, adesao["municipio_id"], service)
        pasta_termo = get_or_create_subfolder(service, pasta_municipio, "Termo de Adesão")
        novo_id = upload_arquivo_privado(service, pasta_termo, nome_arquivo, conteudo, "application/pdf")

        antigo = adesao.get("termo_assinado_drive_id")
        db.table("adesoes").update({
            "termo_assinado_drive_id": novo_id,
            "termo_assinado_nome": nome_arquivo,
            "termo_assinado_em": agora.isoformat(),
            "termo_assinado_hash": _hash_conteudo_adesao(adesao, adesao["municipio_id"], itens),
        }).eq("id", adesao["id"]).execute()
        if antigo:
            try:
                apagar_arquivo(service, antigo)
            except Exception as e:  # noqa: BLE001 - o arquivo antigo sobrando não atrapalha
                print(f"[termo] não consegui apagar o termo anterior {antigo}: {e}")
        return jsonify({"ok": True, "termo_assinado": {"nome": nome_arquivo, "em": agora.isoformat(), "atualizado": True}})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.get("/api/adesao/termo-assinado")
def baixar_termo_assinado():
    """Abre o PDF assinado: o próprio coordenador (sem parâmetro) ou o admin (?id=<adesão>)."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    try:
        db = get_client()
        adesao_id = request.args.get("id")
        if adesao_id:
            if not require_admin(jwt, user):
                return jsonify({"error": "Apenas administradores."}), 403
            linhas = db.table("adesoes").select("termo_assinado_drive_id").eq("id", adesao_id).limit(1).execute().data or []
        else:
            if not _eh_coordenador(user):
                return jsonify({"error": "Apenas coordenadores."}), 403
            ciclo_id = _ciclo_ativo_id(db)
            linhas = (
                db.table("adesoes").select("termo_assinado_drive_id").eq("ciclo_id", ciclo_id).eq("coordenador_id", user.id).limit(1).execute().data or []
            ) if ciclo_id else []
        if not linhas or not linhas[0].get("termo_assinado_drive_id"):
            return jsonify({"error": "Nenhum termo assinado foi anexado."}), 404
        drive_id = linhas[0]["termo_assinado_drive_id"]
        if str(drive_id).startswith("teste:"):  # dados de teste (seed_dados_teste.py): o PDF é montado na hora, sem Google Drive
            pedido_id = str(drive_id).split(":", 1)[1]
            ped = (db.table("assinatura_pedidos").select("*").eq("id", pedido_id).limit(1).execute().data or [None])[0]
            if not ped:
                return jsonify({"error": "Pedido de assinatura de teste não encontrado."}), 404
            sigs_t = db.table("assinatura_signatarios").select("*").eq("pedido_id", pedido_id).execute().data or []
            conteudo = gerar_pdf_termo(ped["snapshot"], sigs_t, ped["hash_termo"], ped["id"])
        else:
            conteudo = baixar_arquivo(get_drive_service(), drive_id)
        disposicao = "attachment" if request.args.get("baixar") else "inline"
        return Response(conteudo, mimetype="application/pdf", headers={
            "Content-Disposition": f'{disposicao}; filename="termo-de-adesao-assinado.pdf"',
            "Cache-Control": "private, no-store",
        })
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.get("/api/adesao")
def obter_adesao():
    """A adesão do coordenador logado no ciclo ativo (ou, para o admin, ?id=<adesão>)."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    try:
        db = get_client()
        adesao_id = request.args.get("id")
        if adesao_id:
            if not require_admin(jwt, user):
                return jsonify({"error": "Apenas administradores."}), 403
            linhas = db.table("adesoes").select("*").eq("id", adesao_id).limit(1).execute().data or []
            if not linhas:
                return jsonify({"error": "Adesão não encontrada."}), 404
            return jsonify({"adesao": _adesao_com_escolas(db, linhas[0])})

        if not _eh_coordenador(user):
            return jsonify({"error": "Apenas coordenadores preenchem a ficha de adesão."}), 403
        ciclos, cad, perfil = _em_paralelo(
            lambda: db.table("ciclos").select("id, nome").eq("ativo", True).limit(1).execute().data or [],
            lambda: db.table("coordenadores_cadastro").select("*").eq("user_id", user.id).limit(1).execute().data or [],
            lambda: carregar_perfil(user),
        )
        ciclo = ciclos[0] if ciclos else None
        coordenador = cad[0] if cad else {"nome": perfil.get("nome"), "email": getattr(user, "email", None)}
        adesao = None
        if ciclo:
            linhas = (
                db.table("adesoes").select("*").eq("ciclo_id", ciclo["id"]).eq("coordenador_id", user.id)
                .limit(1).execute().data or []
            )
            adesao = _adesao_com_escolas(db, linhas[0], coord=cad[0] if cad else None, ciclo_nome=ciclo["nome"]) if linhas else None
        return jsonify({
            "ciclo": ciclo,
            "coordenador": coordenador,
            "municipio_fixo": perfil.get("municipio_id") or coordenador.get("municipio_id"),
            "adesao": adesao,
        })
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


CAMPOS_ADESAO = {
    "prefeito_nome": 150, "prefeito_rg": 30, "prefeito_cpf": 20, "prefeitura_endereco": 200,
    "prefeitura_cep": 10, "prefeitura_telefone": 20, "prefeitura_email": 120,
    "secretario_nome": 150, "secretario_cpf": 20, "secretaria_endereco": 200,
    "secretaria_telefone": 20, "secretaria_email": 120, "responsavel_preenchimento": 150,
}


@app.post("/api/adesao")
def salvar_adesao():
    """Salva como rascunho (acao='rascunho') ou envia para aprovação (acao='enviar')."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, _ = auth
    if not _eh_coordenador(user):
        return jsonify({"error": "Apenas coordenadores preenchem a ficha de adesão."}), 403

    body = request.get_json(force=True, silent=True) or {}
    enviar = body.get("acao") == "enviar"
    municipio_id = body.get("municipio_id")
    try:
        municipio_id = int(municipio_id) if municipio_id not in (None, "") else None
    except (TypeError, ValueError):
        return jsonify({"error": "Município inválido."}), 400
    campos = {k: _texto(body.get(k), lim) for k, lim in CAMPOS_ADESAO.items()}
    escolas_in = body.get("escolas") or []

    try:
        db = get_client()
        perfil = carregar_perfil(user)
        fixo = perfil.get("municipio_id")
        if fixo is None:
            cad_mun = db.table("coordenadores_cadastro").select("municipio_id").eq("user_id", user.id).limit(1).execute().data or []
            fixo = cad_mun[0].get("municipio_id") if cad_mun else None
        if fixo is not None:
            municipio_id = int(fixo)  # o município escolhido no cadastro é o da adesão

        ciclo_id = _ciclo_ativo_id(db)
        if not ciclo_id:
            return jsonify({"error": "Não há edição ativa no momento. Fale com o administrador."}), 400

        existente = (
            db.table("adesoes").select("id, status, termo_assinado_drive_id, termo_assinado_nome, termo_assinado_em, termo_assinado_hash").eq("ciclo_id", ciclo_id).eq("coordenador_id", user.id)
            .limit(1).execute().data or []
        )
        existente = existente[0] if existente else None
        if existente and existente["status"] == "aprovada":
            return jsonify({"error": "Esta adesão já foi aprovada. Para mudar algo, fale com o administrador."}), 403

        if municipio_id:
            if not (db.table("municipios").select("id").eq("id", municipio_id).limit(1).execute().data or []):
                return jsonify({"error": "Município não encontrado."}), 400
            outro = (
                db.table("adesoes").select("id, coordenador_id, status").eq("ciclo_id", ciclo_id).eq("municipio_id", municipio_id)
                .in_("status", ["enviada", "aprovada"]).neq("coordenador_id", user.id).execute().data or []
            )
            if _adesoes_que_reservam(db, outro):
                return jsonify({"error": "Este município já tem uma adesão enviada por outro coordenador."}), 409

        # escolas: só do município escolhido, sem repetir
        itens, vistos = [], set()
        for e in escolas_in:
            escola_id = e.get("escola_id")
            if not escola_id or escola_id in vistos:
                continue
            vistos.add(escola_id)
            itens.append({
                "escola_id": escola_id,
                "quantidade_professores": _inteiro(e.get("professores")),
                "matricula_infantil_3": _inteiro(e.get("infantil3")),
                "matricula_infantil_4": _inteiro(e.get("infantil4")),
                "matricula_infantil_5": _inteiro(e.get("infantil5")),
            })
        if itens:
            if not municipio_id:
                return jsonify({"error": "Escolha o município antes de marcar as escolas."}), 400
            validas = {x["id"] for x in _escolas_por_ids(db, [i["escola_id"] for i in itens], "id, municipio_id")
                       if x["municipio_id"] == municipio_id}
            if len(validas) != len(itens):
                return jsonify({"error": "Há escola marcada que não pertence ao município escolhido."}), 400

        if enviar:
            faltando = []
            if not municipio_id:
                faltando.append("município")
            for chave, rotulo in (("prefeito_nome", "nome do prefeito(a)"), ("secretario_nome", "nome do secretário(a) de educação"),
                                  ("responsavel_preenchimento", "responsável pelo preenchimento")):
                if not campos.get(chave):
                    faltando.append(rotulo)
            if not itens:
                faltando.append("pelo menos uma escola participante")
            if faltando:
                return jsonify({"error": "Para enviar, preencha: " + ", ".join(faltando) + "."}), 400
            for chave, rotulo in (("prefeito_cpf", "CPF do prefeito(a)"), ("secretario_cpf", "CPF do secretário(a)")):
                if campos.get(chave) and not _cpf_valido(campos[chave]):
                    return jsonify({"error": f"{rotulo} inválido."}), 400
            # o termo assinado (PDF) é obrigatório e precisa ser o desta versão da ficha
            if not (existente and existente.get("termo_assinado_drive_id")):
                return jsonify({"error": "Anexe o termo assinado (PDF) antes de enviar a adesão."}), 400
            if _hash_conteudo_adesao(campos, municipio_id, itens) != existente.get("termo_assinado_hash"):
                return jsonify({"error": "Os dados da ficha mudaram depois do termo assinado. Gere o termo de novo, assine e anexe o novo PDF."}), 400

        agora = datetime.now(timezone.utc).isoformat()
        dados = {
            **campos,
            "ciclo_id": ciclo_id,
            "coordenador_id": user.id,
            "municipio_id": municipio_id,
            "total_escolas_informado": len(itens),
            "total_professores_informado": sum(i["quantidade_professores"] for i in itens),
            "status": "enviada" if enviar else "rascunho",
            "updated_at": agora,
        }
        if enviar:
            dados["enviada_em"] = agora
            dados["observacao_admin"] = None  # o recado do admin só some quando o coordenador reenvia
        if existente:
            db.table("adesoes").update(dados).eq("id", existente["id"]).execute()
            adesao_id = existente["id"]
        else:
            adesao_id = db.table("adesoes").insert(dados).execute().data[0]["id"]

        db.table("adesao_escolas").delete().eq("adesao_id", adesao_id).execute()
        if itens:
            db.table("adesao_escolas").insert([{**i, "adesao_id": adesao_id} for i in itens]).execute()

        _CACHE_RESUMO.clear()
        _CACHE_GERAL.pop("cadastro_municipios", None)  # a lista pública de municípios depende das adesões enviadas
        termo = None
        if existente and existente.get("termo_assinado_drive_id"):
            termo = {"nome": existente.get("termo_assinado_nome"), "em": existente.get("termo_assinado_em"),
                     "atualizado": _hash_conteudo_adesao(campos, municipio_id, itens) == existente.get("termo_assinado_hash")}
        return jsonify({"ok": True, "id": adesao_id, "status": dados["status"], "termo_assinado": termo})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


# ------------------------------------------------------------
# Assinatura do Termo de Adesão por e-mail
#
# O coordenador envia o termo para 3 pessoas (prefeito, presidente do sindicato, coordenador).
# Cada uma recebe um link único, pede um código de 6 dígitos (enviado ao mesmo e-mail) e assina.
# Com as 3 assinaturas, o PDF final é gerado, guardado no Drive e preenche termo_assinado_* da adesão.
# Tabelas: assinatura_pedidos e assinatura_signatarios (sql/migration_assinatura_email.sql).
# ------------------------------------------------------------
PAPEIS_ASSINATURA = {
    "prefeito": "Prefeito(a) Municipal",
    "secretario": "Secretário(a) de Educação",
    "sindicato": "Presidente do Sindicato Rural",
    "coordenador": "Coordenador(a) do Projeto",
}
ORDEM_PAPEIS = ["prefeito", "secretario", "sindicato", "coordenador"]


def _papeis_ativos():
    """Quem assina por e-mail neste momento. O coordenador sempre assina; prefeito e sindicato são liberados depois,
    sem mexer no código: ASSINATURA_PAPEIS=coordenador,prefeito,secretario,sindicato (no .env e no Vercel)."""
    pedidos = [x.strip().lower() for x in (os.environ.get("ASSINATURA_PAPEIS") or "coordenador,prefeito").split(",")]
    ativos = [p for p in ORDEM_PAPEIS if p in pedidos or p == "coordenador"]
    return ativos


def _papeis_opcionais():
    """Papéis cuja assinatura NÃO é obrigatória: o nome e o CPF aparecem no termo, mas o PDF final não espera por eles.
    Para tornar o prefeito obrigatório, use ASSINATURA_OPCIONAIS= (vazio) no .env e no Vercel."""
    bruto = os.environ.get("ASSINATURA_OPCIONAIS")
    if bruto is None:
        bruto = "prefeito"
    return {x.strip().lower() for x in bruto.split(",") if x.strip()}


def _so_obrigatorios(sigs):
    opc = _papeis_opcionais()
    return [s for s in sigs if s.get("papel") not in opc]


CODIGO_VALIDADE_MIN = 15
CODIGO_MAX_TENTATIVAS = 5
CODIGO_INTERVALO_S = 60


def _sha(texto):
    return hashlib.sha256(str(texto).encode("utf-8")).hexdigest()


def _email_valido(email):
    return bool(re.fullmatch(r"[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+", email or ""))


def _agora():
    return datetime.now(timezone.utc)


def _dt(valor):
    """Lê a data que o Supabase devolve (aceita frações de segundo de qualquer tamanho)."""
    if not valor:
        return None
    texto = re.sub(r"(\.\d{1,6})\d*", lambda m: m.group(1).ljust(7, "0"), str(valor).replace("Z", "+00:00"))
    try:
        return datetime.fromisoformat(texto)
    except ValueError:
        return None


def _mascarar_email(email):
    usuario, _, dominio = (email or "").partition("@")
    return f"{usuario[:1]}{'*' * max(len(usuario) - 1, 3)}@{dominio}"


_ULTIMO_PEDIDO_SENHA: dict = {}


@app.post("/api/esqueci-senha")
def esqueci_senha():
    """Envia o link para criar nova senha pelo nosso e-mail (sem o limite do e-mail do Supabase)."""
    corpo = request.get_json(silent=True) or {}
    email = str(corpo.get("email") or "").strip().lower()
    resposta = jsonify({"ok": True})  # sempre a mesma resposta: não revela quais e-mails existem
    if "@" not in email or len(email) > 200:
        return resposta
    agora = time.time()
    if agora - _ULTIMO_PEDIDO_SENHA.get(email, 0) < 45:
        return resposta
    _ULTIMO_PEDIDO_SENHA[email] = agora
    try:
        db = get_client()
        gerado = db.auth.admin.generate_link({
            "type": "recovery", "email": email,
            "options": {"redirect_to": f"{_link_base()}/redefinir-senha"},
        })
        link = getattr(getattr(gerado, "properties", None), "action_link", None)
        if not link:
            return resposta
        nome = email
        try:
            cad = (db.table("coordenadores_cadastro").select("nome").ilike("email", email).limit(1).execute().data or [])
            if cad and cad[0].get("nome"):
                nome = cad[0]["nome"].split()[0]
        except Exception:
            pass
        assunto, texto, html = montar_redefinicao_senha(nome, link)
        enviar_email(email, assunto, texto, html)
    except Exception as erro:  # usuário inexistente ou e-mail fora do ar: só registra
        print(f"[esqueci-senha] não enviou para {email}: {erro}")
    return resposta


def _link_base():
    return (os.environ.get("APP_URL") or request.headers.get("Origin") or request.host_url).rstrip("/")


def _adesao_do_coordenador(db, user):
    ciclo_id = _ciclo_ativo_id(db)
    if not ciclo_id:
        return None
    linhas = db.table("adesoes").select("*").eq("ciclo_id", ciclo_id).eq("coordenador_id", user.id).limit(1).execute().data or []
    return linhas[0] if linhas else None


def _snapshot_termo(db, adesao):
    """Cópia do termo como as pessoas vão ler e assinar (fica guardada no pedido)."""
    completo = _adesao_com_escolas(db, dict(adesao))
    snap = {k: completo.get(k) for k in list(CAMPOS_ADESAO) + ["municipio_nome", "ciclo_nome"]}
    c = completo.get("coordenador") or {}
    snap["coordenador"] = {k: c.get(k) for k in ("nome", "email", "rg", "cpf", "telefone1", "telefone2")}
    snap["escolas"] = [
        {k: e.get(k) for k in ("escola_id", "nome", "tipo", "endereco", "quantidade_professores",
                               "matricula_infantil_3", "matricula_infantil_4", "matricula_infantil_5")}
        for e in completo["escolas"]
    ]
    return snap


def _resumo_pedido(db, adesao, pedido):
    sigs = db.table("assinatura_signatarios").select("papel, nome, email, assinado_em, convite_enviado_em") \
        .eq("pedido_id", pedido["id"]).execute().data or []
    sigs.sort(key=lambda s: ORDEM_PAPEIS.index(s["papel"]) if s["papel"] in ORDEM_PAPEIS else 9)
    itens = db.table("adesao_escolas").select("*").eq("adesao_id", adesao["id"]).execute().data or []
    return {
        "id": pedido["id"],
        "status": pedido["status"],
        "criado_em": pedido["created_at"],
        "concluido_em": pedido.get("concluido_em"),
        "atualizado": _hash_conteudo_adesao(adesao, adesao.get("municipio_id"), itens) == pedido["hash_termo"],
        "todos_assinaram": bool(_so_obrigatorios(sigs)) and all(s.get("assinado_em") for s in _so_obrigatorios(sigs)),
        "signatarios": [dict(s, opcional=s.get("papel") in _papeis_opcionais()) for s in sigs],
    }


def _pedido_vigente(db, adesao_id):
    linhas = db.table("assinatura_pedidos").select("*").eq("adesao_id", adesao_id).in_("status", ["pendente", "concluido"]) \
        .order("created_at", desc=True).limit(1).execute().data or []
    return linhas[0] if linhas else None


def _motivo_falha_email(erro):
    """Explica em português por que o e-mail não saiu (para aparecer na tela, sem precisar olhar o terminal)."""
    if isinstance(erro, smtplib.SMTPAuthenticationError):
        return ("O Gmail recusou o login. Confira se SMTP_PASSWORD é a SENHA DE APP de 16 letras (não a senha normal) "
                "e se a verificação em duas etapas está ativa na conta que envia.")
    if isinstance(erro, smtplib.SMTPRecipientsRefused):
        return "O servidor recusou o endereço de destino."
    if isinstance(erro, (smtplib.SMTPConnectError, smtplib.SMTPServerDisconnected, TimeoutError, ConnectionError, OSError)):
        return ("Não consegui conectar ao servidor de e-mail (smtp.gmail.com). Pode ser internet, firewall ou antivírus "
                "bloqueando a porta 465; tente SMTP_PORT=587.")
    if isinstance(erro, RuntimeError):
        return str(erro)
    return f"Erro do servidor de e-mail: {str(erro)[:200]}"


def _exige_codigo_compromisso() -> bool:
    """Termo de compromisso: por padrão o coordenador assina logado, SEM código por e-mail.
    Para voltar a exigir o código de 6 dígitos no e-mail, coloque COMPROMISSO_EXIGE_CODIGO=1 no .env / Vercel."""
    return os.environ.get("COMPROMISSO_EXIGE_CODIGO", "").strip() == "1"


def _modo_teste() -> bool:
    """MODO_TESTE=1 no .env (só no seu computador): o código aparece na tela e o link de assinatura no terminal, sem enviar e-mail."""
    return os.environ.get("MODO_TESTE", "").strip() == "1"


def _enviar_convite(sig, token, pedido, quem_enviou):
    snap = pedido["snapshot"]
    link = f"{_link_base()}/assinar?t={token}"
    if _modo_teste():
        print(f"\n[TESTE] Link de assinatura de {sig['nome']} ({PAPEIS_ASSINATURA[sig['papel']]}): {link}\n", flush=True)
        return
    assunto, texto, html = montar_convite(
        sig["nome"], PAPEIS_ASSINATURA[sig["papel"]], snap.get("municipio_nome") or "", snap.get("ciclo_nome") or "", link, quem_enviou,
        opcional=sig["papel"] in _papeis_opcionais(),
    )
    enviar_email(sig["email"], assunto, texto, html)


@app.get("/api/adesao/assinaturas")
def assinatura_status():
    """Situação das assinaturas por e-mail da adesão do coordenador logado."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, _ = auth
    if not _eh_coordenador(user):
        return jsonify({"error": "Apenas coordenadores."}), 403
    try:
        db = get_client()
        adesao = _adesao_do_coordenador(db, user)
        resposta = {"configurado": email_configurado(), "papeis_ativos": _papeis_ativos(), "papeis_opcionais": sorted(_papeis_opcionais()), "modo_teste": _modo_teste(), "pedido": None, "sugestoes": {}}
        if not adesao:
            return jsonify(resposta)
        pedido = _pedido_vigente(db, adesao["id"])
        if pedido:
            resposta["pedido"] = _resumo_pedido(db, adesao, pedido)
        # reaproveita o que já foi digitado numa rodada anterior (inclusive cancelada)
        ultimo = db.table("assinatura_pedidos").select("id").eq("adesao_id", adesao["id"]).order("created_at", desc=True).limit(1).execute().data or []
        if ultimo:
            antigos = db.table("assinatura_signatarios").select("papel, nome, email, cpf").eq("pedido_id", ultimo[0]["id"]).execute().data or []
            resposta["sugestoes"] = {s["papel"]: {"nome": s["nome"], "email": s["email"], "cpf": s.get("cpf")} for s in antigos}
        # presidente do sindicato rural do município (cadastro do sindicato): preenche nome e e-mail; o CPF o coordenador informa
        try:
            mun = (db.table("municipios").select("presidente_nome, email1, sindicato_id").eq("id", adesao["municipio_id"]).limit(1).execute().data or [{}])[0]
            sind_nome = None
            try:
                sind_nome = (db.table("vw_municipio_sindicato").select("sindicato_nome").eq("municipio_id", adesao["municipio_id"]).limit(1).execute().data or [{}])[0].get("sindicato_nome")
            except Exception as e_sind:  # noqa: BLE001
                print(f"[sindicato] não consegui ler o nome do sindicato: {e_sind}")
            if mun.get("presidente_nome") or sind_nome:
                atual = resposta["sugestoes"].get("sindicato") or {}
                p_nome, p_email, p_cpf = _presidente_sindicato(db, adesao["municipio_id"])
                resposta["sugestoes"]["sindicato"] = {
                    "nome": p_nome or atual.get("nome"),
                    "email": p_email or atual.get("email"),
                    "cpf": p_cpf or atual.get("cpf"),
                    "sindicato_nome": sind_nome,
                    "fixo": bool(p_nome and p_email),  # nome e e-mail definidos pelo administrador
                    "cpf_fixo": bool(p_nome and p_email and p_cpf),  # CPF também definido pelo administrador
                }
        except Exception as e_mun:  # noqa: BLE001
            print(f"[sindicato] não consegui ler o presidente do município: {e_mun}")
        return jsonify(resposta)
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.post("/api/adesao/assinaturas/enviar")
def assinatura_enviar():
    """Cria um pedido de assinatura (cancelando o anterior pendente) e envia o convite aos 3 e-mails."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, _ = auth
    if not _eh_coordenador(user):
        return jsonify({"error": "Apenas coordenadores enviam o termo para assinatura."}), 403
    if not email_configurado():
        return jsonify({"error": "O envio de e-mail ainda não foi configurado no sistema. Fale com o administrador."}), 503

    body = request.get_json(force=True, silent=True) or {}
    try:
        db = get_client()
        adesao = _adesao_do_coordenador(db, user)
        if not adesao:
            return jsonify({"error": "Salve a ficha antes de enviar o termo para assinatura."}), 400
        if adesao["status"] == "aprovada":
            return jsonify({"error": "Esta adesão já foi aprovada."}), 403
        if not adesao.get("municipio_id"):
            return jsonify({"error": "Escolha o município antes de enviar o termo para assinatura."}), 400
        ativos = _papeis_ativos()
        if "prefeito" in ativos and not adesao.get("prefeito_nome"):
            return jsonify({"error": "Preencha o nome do(a) prefeito(a) na ficha antes de enviar o termo."}), 400
        if "secretario" in ativos and not adesao.get("secretario_nome"):
            return jsonify({"error": "Preencha o nome do(a) secretário(a) de educação na ficha antes de enviar o termo."}), 400
        itens = db.table("adesao_escolas").select("*").eq("adesao_id", adesao["id"]).execute().data or []
        if not itens:
            return jsonify({"error": "Marque as escolas participantes antes de enviar o termo para assinatura."}), 400

        cad = db.table("coordenadores_cadastro").select("nome, email, cpf").eq("user_id", user.id).limit(1).execute().data or []
        coord_nome = (cad[0].get("nome") if cad else None) or carregar_perfil(user).get("nome") or "Coordenador(a)"
        coord_email = ((cad[0].get("email") if cad else None) or getattr(user, "email", "") or "").strip().lower()

        _pres_nome, _pres_email, _pres_cpf = _presidente_sindicato(db, adesao["municipio_id"])
        if not (_pres_nome and _pres_email):
            _pres_nome = _pres_email = _pres_cpf = None  # sem cadastro completo do presidente: vale o que o coordenador digitou
        candidatos = {
            "prefeito": ("prefeito", adesao.get("prefeito_nome"), _texto(body.get("prefeito_email"), 120),
                         _so_digitos(adesao.get("prefeito_cpf"))),
            "secretario": ("secretario", adesao.get("secretario_nome"),
                           _texto(body.get("secretario_email"), 120) or adesao.get("secretaria_email"),
                           _so_digitos(adesao.get("secretario_cpf"))),
            "sindicato": ("sindicato", _pres_nome or _texto(body.get("sindicato_nome"), 150), _pres_email or _texto(body.get("sindicato_email"), 120),
                          _so_digitos(_pres_cpf) or _so_digitos(body.get("sindicato_cpf"))),
            "coordenador": ("coordenador", coord_nome, coord_email, _so_digitos(cad[0].get("cpf") if cad else "")),
        }
        onde_corrigir = {
            "prefeito": "Corrija na aba Município e prefeitura da ficha.",
            "secretario": "Corrija na aba Secretaria de Educação da ficha.",
            "sindicato": "Informe o CPF do(a) presidente do sindicato.",
            "coordenador": "Corrija o CPF no cadastro do coordenador.",
        }
        opcionais = _papeis_opcionais()
        previstos = []
        incluir = body.get("incluir")  # lista de papéis opcionais que o coordenador marcou para assinar
        for p in ativos:
            if p in opcionais and isinstance(incluir, list) and p not in incluir:
                continue  # o coordenador não marcou esta pessoa: o nome e o CPF aparecem no termo, sem convite
            if p in opcionais and not (candidatos[p][2] or "").strip():
                continue  # assinatura opcional sem e-mail: o nome e o CPF aparecem no termo, sem convite
            previstos.append(candidatos[p])
        for papel, nome, email, cpf in previstos:
            rotulo = PAPEIS_ASSINATURA[papel]
            if not nome:
                return jsonify({"error": f"Informe o nome de: {rotulo}."}), 400
            if not _email_valido((email or "").lower()):
                return jsonify({"error": f"Informe um e-mail válido para: {rotulo}."}), 400
            if not _cpf_valido(cpf):
                return jsonify({"error": f"O CPF de {rotulo} está vazio ou inválido (ele precisa constar no termo). {onde_corrigir[papel]}"}), 400
        emails = [(e or "").lower() for _, _, e, _ in previstos]
        # dentro do mesmo termo (município) o e-mail não pode repetir; o mesmo e-mail pode ser usado em OUTRO município
        if len(set(emails)) != len(emails):
            return jsonify({"error": "Cada pessoa deste termo precisa de um e-mail diferente (o link e o código vão para o e-mail de quem assina). O mesmo e-mail pode ser usado em outro município."}), 400

        db.table("assinatura_pedidos").update({"status": "cancelado"}).eq("adesao_id", adesao["id"]).eq("status", "pendente").execute()
        pedido = db.table("assinatura_pedidos").insert({
            "adesao_id": adesao["id"],
            "hash_termo": _hash_conteudo_adesao(adesao, adesao["municipio_id"], itens),
            "snapshot": _snapshot_termo(db, adesao),
        }).execute().data[0]

        falhas = []
        for (papel, nome, _, cpf), email in zip(previstos, emails):
            token = secrets.token_urlsafe(32)
            sig = db.table("assinatura_signatarios").insert({
                "pedido_id": pedido["id"], "papel": papel, "nome": nome, "email": email, "cpf": cpf, "token_hash": _sha(token),
            }).execute().data[0]
            try:
                _enviar_convite(sig, token, pedido, coord_nome)
                db.table("assinatura_signatarios").update({"convite_enviado_em": _agora().isoformat()}).eq("id", sig["id"]).execute()
            except Exception as erro:  # noqa: BLE001
                print(f"[assinatura] falha ao enviar convite para {email}: {erro!r}")
                falhas.append({"papel": papel, "email": email, "motivo": _motivo_falha_email(erro)})
        if len(falhas) == len(previstos):
            db.table("assinatura_pedidos").update({"status": "cancelado"}).eq("id", pedido["id"]).execute()
            return jsonify({"error": "Não consegui enviar os e-mails. " + falhas[0]["motivo"]}), 502
        return jsonify({"ok": True, "falhas": falhas, "pedido": _resumo_pedido(db, adesao, pedido)})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.post("/api/adesao/assinaturas/simular")
def assinatura_simular():
    """SÓ NO MODO DE TESTE (MODO_TESTE=1): registra a assinatura de um signatário sem abrir o link, para testar o fluxo."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, _ = auth
    if not _modo_teste():
        return jsonify({"error": "A simulação só existe no modo de teste."}), 403
    if not _eh_coordenador(user):
        return jsonify({"error": "Apenas coordenadores."}), 403
    body = request.get_json(force=True, silent=True) or {}
    papel = (body.get("papel") or "").strip().lower()
    try:
        db = get_client()
        adesao = _adesao_do_coordenador(db, user)
        pedido = _pedido_vigente(db, adesao["id"]) if adesao else None
        if not pedido or pedido["status"] != "pendente":
            return jsonify({"error": "Não há pedido de assinatura em andamento."}), 404
        sig = (db.table("assinatura_signatarios").select("*").eq("pedido_id", pedido["id"]).eq("papel", papel).limit(1).execute().data or [None])[0]
        if not sig:
            return jsonify({"error": "Esse signatário não está neste pedido."}), 404
        if not sig.get("assinado_em"):
            db.table("assinatura_signatarios").update({
                "assinado_em": _agora().isoformat(), "assinado_nome_digitado": sig["nome"],
                "ip": "teste", "user_agent": "simulação (modo de teste)", "codigo_hash": None, "codigo_expira_em": None,
            }).eq("id", sig["id"]).is_("assinado_em", "null").execute()
        todos = db.table("assinatura_signatarios").select("papel, assinado_em").eq("pedido_id", pedido["id"]).execute().data or []
        obrig = _so_obrigatorios(todos)
        if obrig and all(s.get("assinado_em") for s in obrig):
            _concluir_pedido(db, pedido["id"])
        _CACHE_RESUMO.clear()
        pedido = _pedido_vigente(db, adesao["id"]) or pedido
        return jsonify({"ok": True, "pedido": _resumo_pedido(db, adesao, pedido)})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.post("/api/adesao/assinaturas/reenviar")
def assinatura_reenviar():
    """Reenvia o convite de quem ainda não assinou (novo link; o anterior deixa de valer). Pode corrigir o e-mail."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, _ = auth
    if not _eh_coordenador(user):
        return jsonify({"error": "Apenas coordenadores."}), 403
    if not email_configurado():
        return jsonify({"error": "O envio de e-mail ainda não foi configurado no sistema."}), 503
    body = request.get_json(force=True, silent=True) or {}
    papel = body.get("papel")
    if papel not in PAPEIS_ASSINATURA:
        return jsonify({"error": "Escolha quem vai receber o e-mail."}), 400
    try:
        db = get_client()
        adesao = _adesao_do_coordenador(db, user)
        pedido = _pedido_vigente(db, adesao["id"]) if adesao else None
        if not pedido or pedido["status"] != "pendente":
            return jsonify({"error": "Não há pedido de assinatura em andamento."}), 404
        sig = (db.table("assinatura_signatarios").select("*").eq("pedido_id", pedido["id"]).eq("papel", papel).limit(1).execute().data or [None])[0]
        if not sig:
            return jsonify({"error": "Signatário não encontrado."}), 404
        if sig.get("assinado_em"):
            return jsonify({"error": "Esta pessoa já assinou."}), 409
        novo_email = (_texto(body.get("email"), 120) or sig["email"]).lower()
        if not _email_valido(novo_email):
            return jsonify({"error": "Informe um e-mail válido."}), 400
        outros = db.table("assinatura_signatarios").select("email").eq("pedido_id", pedido["id"]).neq("papel", papel).execute().data or []
        if novo_email in {o["email"].lower() for o in outros}:
            return jsonify({"error": "Outra pessoa deste termo já usa esse e-mail."}), 400
        token = secrets.token_urlsafe(32)
        atual = {**sig, "email": novo_email}
        db.table("assinatura_signatarios").update({
            "email": novo_email, "token_hash": _sha(token), "codigo_hash": None, "codigo_expira_em": None, "codigo_tentativas": 0,
        }).eq("id", sig["id"]).execute()
        cad = db.table("coordenadores_cadastro").select("nome").eq("user_id", user.id).limit(1).execute().data or []
        try:
            _enviar_convite(atual, token, pedido, (cad[0].get("nome") if cad else None) or "O(A) coordenador(a)")
        except Exception as erro:  # noqa: BLE001
            print(f"[assinatura] falha ao reenviar convite para {novo_email}: {erro!r}")
            return jsonify({"error": "Não consegui reenviar. " + _motivo_falha_email(erro)}), 502
        db.table("assinatura_signatarios").update({"convite_enviado_em": _agora().isoformat()}).eq("id", sig["id"]).execute()
        return jsonify({"ok": True, "pedido": _resumo_pedido(db, adesao, pedido)})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": f"Não consegui reenviar: {e}"}), 500


@app.post("/api/adesao/assinaturas/cancelar")
def assinatura_cancelar():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, _ = auth
    if not _eh_coordenador(user):
        return jsonify({"error": "Apenas coordenadores."}), 403
    try:
        db = get_client()
        adesao = _adesao_do_coordenador(db, user)
        if adesao:
            db.table("assinatura_pedidos").update({"status": "cancelado"}).eq("adesao_id", adesao["id"]).eq("status", "pendente").execute()
        return jsonify({"ok": True})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.post("/api/adesao/assinaturas/finalizar")
def assinatura_finalizar():
    """Tenta de novo gerar o PDF/guardar no Drive quando as 3 assinaturas já existem mas a conclusão falhou."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, _ = auth
    if not _eh_coordenador(user):
        return jsonify({"error": "Apenas coordenadores."}), 403
    try:
        db = get_client()
        adesao = _adesao_do_coordenador(db, user)
        pedido = _pedido_vigente(db, adesao["id"]) if adesao else None
        if not pedido:
            return jsonify({"error": "Não há pedido de assinatura."}), 404
        if pedido["status"] == "pendente":
            _concluir_pedido(db, pedido["id"])
        return jsonify({"ok": True, "pedido": _resumo_pedido(db, adesao, _pedido_vigente(db, adesao["id"]))})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": f"Não consegui concluir: {e}"}), 500


def _concluir_pedido(db, pedido_id):
    """Quando as 3 pessoas assinaram: gera o PDF, guarda no Drive e atualiza a adesão. Só uma chamada vence."""
    agora = _agora()
    reivindicado = db.table("assinatura_pedidos").update({"status": "concluido", "concluido_em": agora.isoformat()}) \
        .eq("id", pedido_id).eq("status", "pendente").execute().data
    if not reivindicado:
        return False
    pedido = reivindicado[0]
    try:
        sigs = db.table("assinatura_signatarios").select("*").eq("pedido_id", pedido_id).execute().data or []
        obrig = _so_obrigatorios(sigs)
        if not obrig or not all(s.get("assinado_em") for s in obrig):
            raise RuntimeError("Faltam assinaturas.")
        snap = pedido["snapshot"]
        # quem não assinou (assinatura opcional) sai da comprovação: no termo fica só o nome e o CPF, com a linha para assinar
        pdf = gerar_pdf_termo(snap, [x for x in sigs if x.get("assinado_em")], pedido["hash_termo"], pedido["id"])
        adesao = db.table("adesoes").select("*").eq("id", pedido["adesao_id"]).limit(1).execute().data[0]
        nome_mun = snap.get("municipio_nome") or str(adesao["municipio_id"])
        nome_arquivo = f"Termo de Adesão assinado - {nome_mun} - {agora.strftime('%Y-%m-%d %H-%M')}.pdf"

        service = get_drive_service()
        pasta_municipio = garantir_pasta_municipio(db, adesao["municipio_id"], service)
        pasta_termo = get_or_create_subfolder(service, pasta_municipio, "Termo de Adesão")
        novo_id = upload_arquivo_privado(service, pasta_termo, nome_arquivo, pdf, "application/pdf")

        antigo = adesao.get("termo_assinado_drive_id")
        db.table("adesoes").update({
            "termo_assinado_drive_id": novo_id,
            "termo_assinado_nome": nome_arquivo,
            "termo_assinado_em": agora.isoformat(),
            "termo_assinado_hash": pedido["hash_termo"],
        }).eq("id", adesao["id"]).execute()
        # a adesão só segue para análise quando o coordenador clicar em "Enviar adesão" (depois de assinar)
        db.table("assinatura_pedidos").update({"pdf_drive_id": novo_id}).eq("id", pedido_id).execute()
        if antigo:
            try:
                apagar_arquivo(service, antigo)
            except Exception as e:  # noqa: BLE001
                print(f"[assinatura] não consegui apagar o termo anterior {antigo}: {e}")
    except Exception:
        # volta a "pendente": o coordenador pode tentar de novo (botão "Concluir")
        db.table("assinatura_pedidos").update({"status": "pendente", "concluido_em": None}).eq("id", pedido_id).execute()
        raise

    for s in sigs:  # aviso final com o PDF; se algum e-mail falhar, o termo já está guardado
        if _modo_teste():
            print(f"[TESTE] Aviso final NÃO enviado para {s['email']} (modo de teste).", flush=True)
            continue
        try:
            assunto, texto, html = montar_concluido(s["nome"], nome_mun)
            enviar_email(s["email"], assunto, texto, html, anexos=[(nome_arquivo, pdf, "application/pdf")])
        except Exception as erro:  # noqa: BLE001
            print(f"[assinatura] aviso final não enviado para {s['email']}: {erro}")
    _CACHE_RESUMO.clear()
    return True


# ---- páginas PÚBLICAS (quem assina não tem login; o link único é a credencial) ----
def _signatario_por_token(db, token):
    token = (token or "").strip()
    if not token or len(token) > 200:
        return None, None
    sigs = db.table("assinatura_signatarios").select("*").eq("token_hash", _sha(token)).limit(1).execute().data or []
    if not sigs:
        return None, None
    pedidos = db.table("assinatura_pedidos").select("*").eq("id", sigs[0]["pedido_id"]).limit(1).execute().data or []
    return sigs[0], (pedidos[0] if pedidos else None)


_ERRO_LINK = ({"error": "Link inválido ou expirado. Peça ao coordenador para reenviar o e-mail."}, 404)
_ERRO_CANCELADO = ({"error": "Este pedido de assinatura foi substituído ou cancelado. Use o e-mail mais recente que você recebeu ou peça um novo ao coordenador."}, 410)


@app.get("/api/assinar/info")
def assinar_info():
    try:
        db = get_client()
        sig, pedido = _signatario_por_token(db, request.args.get("t"))
        if not sig or not pedido:
            return jsonify(_ERRO_LINK[0]), _ERRO_LINK[1]
        if pedido["status"] == "cancelado":
            return jsonify(_ERRO_CANCELADO[0]), _ERRO_CANCELADO[1]
        todos = db.table("assinatura_signatarios").select("papel, nome, cpf, assinado_em").eq("pedido_id", pedido["id"]).execute().data or []
        todos = [{k: x.get(k) for k in ("papel", "nome", "cpf", "assinado_em")} for x in todos]
        for x in todos:
            x["cpf"] = x.get("cpf") or _cpf_do_papel(pedido["snapshot"], x["papel"]) or None
        todos.sort(key=lambda s: ORDEM_PAPEIS.index(s["papel"]) if s["papel"] in ORDEM_PAPEIS else 9)
        return jsonify({
            "papel": sig["papel"], "papel_rotulo": PAPEIS_ASSINATURA[sig["papel"]], "nome": sig["nome"],
            "email_mascarado": _mascarar_email(sig["email"]),
            "assinado_em": sig.get("assinado_em"), "pedido_status": pedido["status"],
            "opcional": sig["papel"] in _papeis_opcionais(),
            "termo": pedido["snapshot"], "assinaturas": todos,
        })
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.post("/api/assinar/codigo")
def assinar_pedir_codigo():
    """Envia um código de 6 dígitos para o e-mail de quem vai assinar."""
    body = request.get_json(force=True, silent=True) or {}
    try:
        db = get_client()
        sig, pedido = _signatario_por_token(db, body.get("t"))
        if not sig or not pedido:
            return jsonify(_ERRO_LINK[0]), _ERRO_LINK[1]
        if pedido["status"] == "cancelado":
            return jsonify(_ERRO_CANCELADO[0]), _ERRO_CANCELADO[1]
        if pedido["status"] == "concluido" and not sig.get("assinado_em"):
            return jsonify({"error": "O termo já foi concluído e o PDF final já foi gerado sem a sua assinatura (que era opcional)."}), 409
        if sig.get("assinado_em"):
            return jsonify({"error": "Você já assinou este termo."}), 409
        ultimo = _dt(sig.get("codigo_enviado_em"))
        if ultimo and (_agora() - ultimo).total_seconds() < CODIGO_INTERVALO_S:
            return jsonify({"error": "Aguarde um minuto antes de pedir outro código."}), 429
        codigo = f"{secrets.randbelow(10 ** 6):06d}"
        agora = _agora()
        db.table("assinatura_signatarios").update({
            "codigo_hash": _sha(f"{sig['token_hash']}:{codigo}"),
            "codigo_expira_em": (agora + timedelta(minutes=CODIGO_VALIDADE_MIN)).isoformat(),
            "codigo_tentativas": 0,
            "codigo_enviado_em": agora.isoformat(),
        }).eq("id", sig["id"]).execute()
        contexto = f"{(pedido.get('snapshot') or {}).get('municipio_nome') or ''} - {PAPEIS_ASSINATURA.get(sig['papel'], '')}".strip(" -")
        if _modo_teste():
            print(f"\n[TESTE] Código de {sig['nome']}: {codigo}\n", flush=True)
            return jsonify({"ok": True, "email_mascarado": _mascarar_email(sig["email"]), "validade_minutos": CODIGO_VALIDADE_MIN, "codigo_teste": codigo})
        assunto, texto, html = montar_codigo(sig["nome"], codigo, contexto)
        try:
            enviar_email(sig["email"], assunto, texto, html)
        except Exception as erro:  # noqa: BLE001
            print(f"[assinatura] falha ao enviar código para {sig['email']}: {erro!r}")
            return jsonify({"error": "Não consegui enviar o código agora. Tente de novo em instantes."}), 502
        return jsonify({"ok": True, "email_mascarado": _mascarar_email(sig["email"]), "validade_minutos": CODIGO_VALIDADE_MIN})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.post("/api/assinar/confirmar")
def assinar_confirmar():
    """Confere o código e registra a assinatura (data, hora, IP e navegador)."""
    body = request.get_json(force=True, silent=True) or {}
    codigo = _so_digitos(body.get("codigo"))
    try:
        db = get_client()
        sig, pedido = _signatario_por_token(db, body.get("t"))
        if not sig or not pedido:
            return jsonify(_ERRO_LINK[0]), _ERRO_LINK[1]
        if pedido["status"] == "cancelado":
            return jsonify(_ERRO_CANCELADO[0]), _ERRO_CANCELADO[1]
        if pedido["status"] == "concluido" and not sig.get("assinado_em"):
            return jsonify({"error": "O termo já foi concluído e o PDF final já foi gerado sem a sua assinatura (que era opcional)."}), 409
        if sig.get("assinado_em"):
            return jsonify({"error": "Você já assinou este termo."}), 409
        if body.get("aceito") is not True:
            return jsonify({"error": "Marque a declaração de que leu e concorda com o termo."}), 400
        if not sig.get("codigo_hash"):
            return jsonify({"error": "Peça o código de confirmação primeiro."}), 400
        if int(sig.get("codigo_tentativas") or 0) >= CODIGO_MAX_TENTATIVAS:
            return jsonify({"error": "Muitas tentativas erradas. Peça um novo código."}), 429
        expira = _dt(sig.get("codigo_expira_em"))
        if not expira or _agora() > expira:
            return jsonify({"error": "O código expirou. Peça um novo código."}), 400
        if not hmac.compare_digest(_sha(f"{sig['token_hash']}:{codigo}"), sig["codigo_hash"]):
            tentativas = int(sig.get("codigo_tentativas") or 0) + 1
            db.table("assinatura_signatarios").update({"codigo_tentativas": tentativas}).eq("id", sig["id"]).execute()
            restantes = CODIGO_MAX_TENTATIVAS - tentativas
            return jsonify({"error": "Código incorreto." + (f" Restam {restantes} tentativa(s)." if restantes > 0 else " Peça um novo código.")}), 400

        gravado = db.table("assinatura_signatarios").update({
            "assinado_em": _agora().isoformat(),
            "assinado_nome_digitado": sig["nome"],  # o nome já cadastrado para este signatário
            "ip": _ip_da_requisicao(),
            "user_agent": (request.headers.get("User-Agent") or "")[:300],
            "codigo_hash": None, "codigo_expira_em": None,
        }).eq("id", sig["id"]).is_("assinado_em", "null").execute().data
        if not gravado:
            return jsonify({"error": "Você já assinou este termo."}), 409

        concluido = False
        todos = db.table("assinatura_signatarios").select("papel, assinado_em").eq("pedido_id", pedido["id"]).execute().data or []
        obrig = _so_obrigatorios(todos)
        if obrig and all(s.get("assinado_em") for s in obrig):
            try:
                concluido = _concluir_pedido(db, pedido["id"])
            except Exception as erro:  # noqa: BLE001 - a assinatura já foi registrada; o coordenador pode concluir depois
                print(f"[assinatura] pedido {pedido['id']} assinado por todos, mas a conclusão falhou: {erro}")
        return jsonify({"ok": True, "concluido": concluido})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


def _cpf_do_papel(snap, papel):
    """CPF de quem assina, tirado dos dados do termo (vale também para pedidos criados antes de o CPF ser gravado na assinatura)."""
    snap = snap or {}
    if papel == "prefeito":
        return _so_digitos(snap.get("prefeito_cpf"))
    if papel == "secretario":
        return _so_digitos(snap.get("secretario_cpf"))
    if papel == "coordenador":
        return _so_digitos((snap.get("coordenador") or {}).get("cpf"))
    return ""


def _resumo_assinaturas_por_adesao(db, adesao_ids):
    """Para o painel do admin: a rodada de assinatura mais recente (pendente ou concluída) de cada adesão."""
    if not adesao_ids:
        return {}
    try:
        ultimo = {}
        for i in range(0, len(adesao_ids), 60):  # em lotes, para a consulta não ficar grande demais
            lote = adesao_ids[i:i + 60]
            pedidos = db.table("assinatura_pedidos").select("id, adesao_id, status, created_at, concluido_em") \
                .in_("adesao_id", lote).in_("status", ["pendente", "concluido"]).order("created_at", desc=True).execute().data or []
            for p in pedidos:
                ultimo.setdefault(p["adesao_id"], p)
        if not ultimo:
            return {}
        ids_pedidos = [p["id"] for p in ultimo.values()]
        por_pedido = {}
        for i in range(0, len(ids_pedidos), 60):
            sigs = db.table("assinatura_signatarios").select("pedido_id, papel, nome, email, assinado_em") \
                .in_("pedido_id", ids_pedidos[i:i + 60]).execute().data or []
            for sg in sigs:
                por_pedido.setdefault(sg["pedido_id"], []).append(sg)
        saida = {}
        for adesao_id, p in ultimo.items():
            ss = sorted(por_pedido.get(p["id"], []), key=lambda x: ORDEM_PAPEIS.index(x["papel"]) if x["papel"] in ORDEM_PAPEIS else 9)
            ss = [{k: x.get(k) for k in ("papel", "nome", "email", "assinado_em")} for x in ss]
            saida[adesao_id] = {
                "pedido_id": p["id"], "status": p["status"], "criado_em": p["created_at"], "concluido_em": p.get("concluido_em"),
                "total": len(_so_obrigatorios(ss)), "assinados": sum(1 for x in _so_obrigatorios(ss) if x.get("assinado_em")), "signatarios": ss,
            }
        return saida
    except Exception as e:  # noqa: BLE001 - se as tabelas novas ainda não existem, a lista de adesões continua funcionando
        print(f"[assinatura] não consegui montar o resumo de assinaturas: {e}")
        return {}


@app.get("/api/admin/adesoes/assinatura")
def admin_ver_assinatura():
    """ADMIN: o termo exatamente como foi enviado para assinatura por e-mail, com quem já assinou."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    adesao_id = request.args.get("id")
    if not adesao_id:
        return jsonify({"error": "Informe a adesão."}), 400
    try:
        db = get_client()
        pedido = _pedido_vigente(db, adesao_id)
        if not pedido:
            return jsonify({"error": "Esta adesão não foi enviada para assinatura por e-mail."}), 404
        sigs = db.table("assinatura_signatarios").select("papel, nome, email, cpf, assinado_em, assinado_nome_digitado, ip, convite_enviado_em") \
            .eq("pedido_id", pedido["id"]).execute().data or []
        sigs.sort(key=lambda x: ORDEM_PAPEIS.index(x["papel"]) if x["papel"] in ORDEM_PAPEIS else 9)
        publicos = ("papel", "nome", "email", "cpf", "assinado_em", "assinado_nome_digitado", "ip", "convite_enviado_em")
        sigs = [{k: x.get(k) for k in publicos} for x in sigs]  # nunca devolve hashes de link/código
        for x in sigs:
            x["cpf"] = x.get("cpf") or _cpf_do_papel(pedido["snapshot"], x["papel"]) or None
        adesao = (db.table("adesoes").select("*").eq("id", adesao_id).limit(1).execute().data or [None])[0]
        atualizado = None
        if adesao:
            itens = db.table("adesao_escolas").select("*").eq("adesao_id", adesao_id).execute().data or []
            atualizado = _hash_conteudo_adesao(adesao, adesao.get("municipio_id"), itens) == pedido["hash_termo"]
        return jsonify({
            "pedido": {"id": pedido["id"], "status": pedido["status"], "criado_em": pedido["created_at"],
                       "concluido_em": pedido.get("concluido_em"), "atualizado": atualizado},
            "termo": pedido["snapshot"],
            "assinaturas": sigs,
        })
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.get("/api/admin/adesoes")
def listar_adesoes_admin():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    try:
        db = get_client()
        ciclo_id = request.args.get("ciclo_id") or _ciclo_ativo_id(db)
        query = db.table("adesoes").select("*").order("updated_at", desc=True)
        if ciclo_id:
            query = query.eq("ciclo_id", ciclo_id)
        adesoes = query.execute().data or []
        ids_mun = list({a["municipio_id"] for a in adesoes if a.get("municipio_id")})
        nomes_mun = {}
        if ids_mun:
            nomes_mun = {m["id"]: m["nome"] for m in db.table("municipios").select("id, nome").in_("id", ids_mun).execute().data or []}
        ids_coord = list({a["coordenador_id"] for a in adesoes})
        coords = {}
        if ids_coord:
            coords = {c["user_id"]: c for c in db.table("coordenadores_cadastro").select("user_id, nome, telefone1, email").in_("user_id", ids_coord).execute().data or []}
        assinaturas = _resumo_assinaturas_por_adesao(db, [a["id"] for a in adesoes])
        compromissos = {}
        try:
            if ids_coord and ciclo_id:
                compromissos = {c["coordenador_id"]: c.get("assinado_em") for c in db.table("compromissos").select("coordenador_id, assinado_em").eq("ciclo_id", ciclo_id).in_("coordenador_id", ids_coord).execute().data or []}
        except Exception as e_comp:  # noqa: BLE001 - tabela ainda não criada: a lista continua funcionando
            print(f"[compromisso] não consegui ler os compromissos: {e_comp}")
        # total de alunos de cada ficha = soma das matrículas (infantil 3, 4 e 5 anos) das escolas marcadas
        alunos = {}
        try:
            if adesoes:
                for l in db.table("adesao_escolas").select("adesao_id, matricula_infantil_3, matricula_infantil_4, matricula_infantil_5").in_("adesao_id", [a["id"] for a in adesoes]).limit(10000).execute().data or []:
                    alunos[l["adesao_id"]] = alunos.get(l["adesao_id"], 0) + sum(int(l.get(c) or 0) for c in ("matricula_infantil_3", "matricula_infantil_4", "matricula_infantil_5"))
        except Exception as e_alu:  # noqa: BLE001 - a lista continua funcionando sem o total de alunos
            print(f"[adesoes] não consegui somar os alunos: {e_alu}")
        for a in adesoes:
            a["total_alunos_informado"] = alunos.get(a["id"], 0)
            a["compromisso_assinado_em"] = compromissos.get(a["coordenador_id"])
            a["assinatura"] = assinaturas.get(a["id"])
            a["municipio_nome"] = nomes_mun.get(a.get("municipio_id"))
            c = coords.get(a["coordenador_id"]) or {}
            a["coordenador_nome"] = c.get("nome")
            a["coordenador_telefone"] = c.get("telefone1")
            a["coordenador_email"] = c.get("email")
        return jsonify(adesoes)
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


# ------------------------------------------------------------
# TERMO DE COMPROMISSO DO COORDENADOR (assinatura eletrônica com código por e-mail)
# + ATIVAR / DESATIVAR coordenador (troca de coordenador)
# Tabela: compromissos (sql/migration_termo_compromisso.sql). O texto fica em lib/termo_compromisso.py.
# ------------------------------------------------------------
def _contexto_compromisso(db, user):
    """Dados de quem vai assinar + texto do termo. None se não houver edição ativa."""
    ciclo_id = _ciclo_ativo_id(db)
    if not ciclo_id:
        return None
    perfil = carregar_perfil(user)
    cad_r, ciclo_r = _em_paralelo(
        lambda: db.table("coordenadores_cadastro").select("nome, cpf, email, municipio_id").eq("user_id", user.id).limit(1).execute().data or [{}],
        lambda: db.table("ciclos").select("nome").eq("id", ciclo_id).limit(1).execute().data or [{}],
    )
    cad = cad_r[0]
    municipio_id = perfil.get("municipio_id") or cad.get("municipio_id")
    municipio_nome = None
    if municipio_id:
        municipio_nome = (db.table("municipios").select("nome").eq("id", municipio_id).limit(1).execute().data or [{}])[0].get("nome")
    ciclo_nome = ciclo_r[0].get("nome")
    # escolas que ele coordena: as marcadas na ficha de adesão dele (edição ativa)
    escolas = []
    try:
        ades = (db.table("adesoes").select("id").eq("ciclo_id", ciclo_id).eq("coordenador_id", user.id).limit(1).execute().data or [])
        if not ades and municipio_id:  # sem ficha própria: usa a do município (ex.: ficha deixada por quem saiu)
            ades = (db.table("adesoes").select("id").eq("ciclo_id", ciclo_id).eq("municipio_id", municipio_id).limit(1).execute().data or [])
        if not ades:
            print(f"[compromisso] {user.id}: nenhuma ficha de adesão encontrada na edição ativa (município {municipio_id})", flush=True)
        if ades:
            itens = db.table("adesao_escolas").select("escola_id").eq("adesao_id", ades[0]["id"]).execute().data or []
            nomes = _escolas_por_ids(db, [i["escola_id"] for i in itens], "id, nome")
            escolas = sorted({(n.get("nome") or "").strip() for n in nomes if n.get("nome")}, key=str.lower)
            print(f"[compromisso] {user.id}: {len(itens)} escola(s) na ficha, {len(escolas)} com nome", flush=True)
    except Exception as e_esc:  # noqa: BLE001
        print(f"[compromisso] não consegui ler as escolas: {e_esc}")
    return {
        "escolas": escolas,
        "ciclo_id": ciclo_id, "municipio_id": municipio_id, "municipio_nome": municipio_nome, "ciclo_nome": ciclo_nome,
        "nome": cad.get("nome") or perfil.get("nome") or "", "cpf": _so_digitos(cad.get("cpf")),
        "email": (cad.get("email") or getattr(user, "email", None) or "").strip().lower(),
    }


def _linha_compromisso(db, ciclo_id, user_id):
    linhas = db.table("compromissos").select("*").eq("ciclo_id", ciclo_id).eq("coordenador_id", user_id).limit(1).execute().data or []
    return linhas[0] if linhas else None


# ------------------------------------------------------------
# CERTIFICADO DO COORDENADOR: liberado quando as 4 formações estão concluídas
# (relatório e lista de presença de cada uma, já enviados). Carga horária fixa: 32 horas.
# ------------------------------------------------------------
_CERT_CARGA_HORARIA = 32


def _cert_docs(db, ciclo_id, nomes_docs, municipio_id=None):
    """Relatórios e listas das formações já ENVIADOS (mesma regra da grade de Entregas: PDF não passa por aprovação)."""
    def consulta():
        q = db.table("documentos").select("municipio_id, subtipo, created_at, ciclo_id").in_("subtipo", nomes_docs)
        if municipio_id:
            q = q.eq("municipio_id", municipio_id)
        return q.order("id")
    return [d for d in fetch_all(consulta) if not (d.get("ciclo_id") and ciclo_id and d["ciclo_id"] != ciclo_id)]


def _portfolios_validados(db, ciclo_id, municipio_id=None):
    """Municípios cujo Portfólio já foi validado (documento com status "aprovado")."""
    def consulta():
        q = db.table("documentos").select("municipio_id, ciclo_id, arquivado").eq("subtipo", "Portfólio").eq("status", "aprovado")
        if municipio_id:
            q = q.eq("municipio_id", municipio_id)
        return q.order("id")
    return {int(d["municipio_id"]) for d in fetch_all(consulta)
            if d.get("municipio_id") and not d.get("arquivado") and not (d.get("ciclo_id") and ciclo_id and d["ciclo_id"] != ciclo_id)}


def _cert_codigo(user_id, ciclo_id, ano=None):
    """Código de validação do certificado (sempre o mesmo para o mesmo coordenador e edição)."""
    return f"PV{ano or _hoje_br().year}-{_sha(f'cert:{user_id}:{ciclo_id}')[:6].upper()}"


def _periodo_texto(datas):
    """"dd/mm/aaaa a dd/mm/aaaa": da primeira à última formação."""
    d = sorted(str(x)[:10] for x in datas if x)
    if not d:
        return None
    br = lambda x: "/".join(reversed(x.split("-")))
    return f"{br(d[0])} a {br(d[-1])}"


def _datas_formacoes(db, ciclo_id):
    """Datas das formações (lista de frequência) por município."""
    saida = {}
    try:
        for f in fetch_all(lambda: db.table("frequencia_formacoes").select("municipio_id, formacao, data")
                           .eq("ciclo_id", ciclo_id).order("municipio_id").order("formacao")):
            saida.setdefault(int(f["municipio_id"]), []).append(f.get("data"))
    except Exception:  # noqa: BLE001 - tabela ainda não criada
        pass
    return saida


def _cert_liberados(db, ciclo_id):
    """Coordenadores (user_id) cujo certificado o administrador já liberou nesta edição."""
    try:
        return {r["coordenador_id"]: r.get("liberado_em") for r in _com_tentativas(lambda: db.table("certificados_liberados").select("coordenador_id, liberado_em").eq("ciclo_id", ciclo_id).execute()).data or []}
    except Exception:  # noqa: BLE001 - tabela ainda não criada: nada liberado
        return {}


@app.get("/api/certificado")
def certificado_status():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, _ = auth
    if not _eh_coordenador(user):
        return jsonify({"error": "Apenas coordenadores têm certificado."}), 403
    try:
        db = get_client()
        ctx = _com_tentativas(lambda: _contexto_compromisso(db, user))
        if not ctx:
            return jsonify({"sem_edicao": True})
        formacoes = [{"nome": n, "relatorio": False, "lista": False} for n, _a, _p in _FORMACOES_PROJETO]
        datas = []
        if ctx["municipio_id"]:
            nomes_docs = [f"Relatório de Formação - {f['nome']}" for f in formacoes] + [f"Lista de Presença - {f['nome']}" for f in formacoes]
            docs = _cert_docs(db, ctx["ciclo_id"], nomes_docs, ctx["municipio_id"])
            ok = {d["subtipo"] for d in docs}
            for f in formacoes:
                f["relatorio"] = f"Relatório de Formação - {f['nome']}" in ok
                f["lista"] = f"Lista de Presença - {f['nome']}" in ok
            validadas = _formacoes_validadas(db, ctx["ciclo_id"], ctx["municipio_id"])
            for i, f in enumerate(formacoes):
                f["validada"] = (i + 1) in validadas
            datas = [_data_br(d.get("created_at")).isoformat() if _data_br(d.get("created_at")) else "" for d in docs]
        concluidas = sum(1 for f in formacoes if f["relatorio"] and f["lista"])
        formacoes_ok = concluidas == len(formacoes)
        liberado = user.id in _cert_liberados(db, ctx["ciclo_id"])  # o administrador precisa liberar
        portfolio_ok = bool(ctx["municipio_id"]) and bool(_portfolios_validados(db, ctx["ciclo_id"], ctx["municipio_id"]))
        return jsonify({
            "sem_edicao": False, "liberado": liberado, "formacoes_ok": formacoes_ok, "portfolio_ok": portfolio_ok, "concluidas": concluidas, "total": len(formacoes),
            "formacoes": formacoes, "carga_horaria": _CERT_CARGA_HORARIA,
            "nome": ctx["nome"], "municipio": ctx["municipio_nome"], "edicao": ctx["ciclo_nome"],
            "codigo": _cert_codigo(user.id, ctx["ciclo_id"]),
            "conferencia": _codigo_conferencia("c", user.id, ctx["ciclo_id"]) if liberado else None,
            "periodo": _periodo_texto(_datas_formacoes(db, ctx["ciclo_id"]).get(int(ctx["municipio_id"] or 0), [])),
            "data_conclusao": max([d for d in datas if d]) if formacoes_ok and any(datas) else None,
        })
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500



def _alcance_certificados(user, jwt):
    """Quem lida com os certificados: (permitido, municipios). Administrador vê todos (municipios=None);
    o Apoiador de Relatórios só os municípios aos quais está vinculado."""
    if require_admin(jwt, user):
        return True, None
    perfil = carregar_perfil(user)
    if perfil.get("role") == "apoiador_relatorios":
        return True, {int(m) for m in (perfil.get("municipios_ids") or [])}
    return False, None


@app.get("/api/admin/certificados")
def certificados_admin():
    """Administrador (todos) ou Apoiador de Relatórios (só os municípios dele): situação das 4 formações de cada coordenador."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    permitido, meus_municipios = _alcance_certificados(user, jwt)
    if not permitido:
        return jsonify({"error": "Apenas administradores ou apoiadores de relatórios."}), 403
    try:
        db = get_client()
        ciclo_id = _com_tentativas(lambda: _ciclo_ativo_id(db))
        if not ciclo_id:
            return jsonify({"sem_edicao": True, "coordenadores": []})
        ciclo_nome = (_com_tentativas(lambda: db.table("ciclos").select("nome").eq("id", ciclo_id).limit(1).execute()).data or [{}])[0].get("nome")
        try:
            inativos = {p["id"] for p in (_com_tentativas(lambda: db.table("perfis").select("id").eq("ativo", False).execute()).data or [])}
        except Exception:  # noqa: BLE001 - coluna ativo ainda não criada
            inativos = set()
        cads = [c for c in fetch_all(lambda: db.table("coordenadores_cadastro").select("user_id, nome, email, municipio_id").order("user_id"))
                if c.get("municipio_id") and c["user_id"] not in inativos
                and (meus_municipios is None or int(c["municipio_id"]) in meus_municipios)]
        liberados = _cert_liberados(db, ciclo_id)
        nomes_mun = {m["id"]: m["nome"] for m in fetch_all(lambda: db.table("municipios").select("id, nome").order("id"))}
        nomes_docs = [f"{t} - {n}" for n, _a, _p in _FORMACOES_PROJETO for t in ("Relatório de Formação", "Lista de Presença")]
        docs = _cert_docs(db, ciclo_id, nomes_docs)
        por_mun = {}
        for d in docs:
            por_mun.setdefault(d["municipio_id"], []).append(d)
        com_portfolio = _portfolios_validados(db, ciclo_id)
        datas_mun = _datas_formacoes(db, ciclo_id)
        saida = []
        for c in cads:
            dm = por_mun.get(c["municipio_id"], [])
            ok = {d["subtipo"] for d in dm}
            formacoes = [{"nome": n, "relatorio": f"Relatório de Formação - {n}" in ok, "lista": f"Lista de Presença - {n}" in ok} for n, _a, _p in _FORMACOES_PROJETO]
            concluidas = sum(1 for f in formacoes if f["relatorio"] and f["lista"])
            pode_liberar = concluidas == len(formacoes) and int(c["municipio_id"]) in com_portfolio
            datas = [_data_br(d.get("created_at")).isoformat() if _data_br(d.get("created_at")) else "" for d in dm]
            saida.append({
                "user_id": c["user_id"], "nome": c.get("nome") or "", "email": c.get("email") or "", "municipio": nomes_mun.get(c["municipio_id"], ""),
                "formacoes": formacoes, "concluidas": concluidas, "total": len(formacoes),
                "pode_liberar": pode_liberar, "liberado": c["user_id"] in liberados,
                "carga_horaria": _CERT_CARGA_HORARIA, "edicao": ciclo_nome, "codigo": _cert_codigo(c["user_id"], ciclo_id),
                "conferencia": _codigo_conferencia("c", c["user_id"], ciclo_id) if c["user_id"] in liberados else None,
                "periodo": _periodo_texto(datas_mun.get(int(c["municipio_id"]), [])),
                "data_conclusao": max([x for x in datas if x]) if concluidas == len(formacoes) and any(datas) else None,
            })
        saida.sort(key=lambda x: (not x["pode_liberar"], x["liberado"], x["municipio"].lower()))
        return jsonify({"sem_edicao": False, "coordenadores": saida})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.post("/api/admin/certificados/liberar")
def certificado_liberar():
    """Administrador (qualquer coordenador) ou Apoiador de Relatórios (só os dos municípios dele) libera ou retira a liberação
    do certificado. Só libera com as 4 formações concluídas."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    permitido, meus_municipios = _alcance_certificados(user, jwt)
    if not permitido:
        return jsonify({"error": "Apenas administradores ou apoiadores de relatórios."}), 403
    body = request.get_json(force=True, silent=True) or {}
    coord_id = body.get("user_id")
    if not coord_id:
        return jsonify({"error": "Informe o coordenador."}), 400
    try:
        db = get_client()
        ciclo_id = _com_tentativas(lambda: _ciclo_ativo_id(db))
        if not ciclo_id:
            return jsonify({"error": "Não há edição ativa."}), 400
        cad = (_com_tentativas(lambda: db.table("coordenadores_cadastro").select("municipio_id").eq("user_id", coord_id).limit(1).execute()).data or [{}])[0]
        if meus_municipios is not None and (not cad.get("municipio_id") or int(cad["municipio_id"]) not in meus_municipios):
            return jsonify({"error": "Este coordenador não é de um município ao qual você está vinculado."}), 403
        if body.get("liberar", True):
            nomes_docs = [f"{t} - {n}" for n, _a, _p in _FORMACOES_PROJETO for t in ("Relatório de Formação", "Lista de Presença")]
            ok = set()
            if cad.get("municipio_id"):
                ok = {d["subtipo"] for d in _cert_docs(db, ciclo_id, nomes_docs, cad["municipio_id"])}
            if len(ok) < len(nomes_docs):
                return jsonify({"error": "O coordenador ainda não concluiu as 4 formações."}), 400
            if not _portfolios_validados(db, ciclo_id, cad["municipio_id"]):
                return jsonify({"error": "O portfólio do município ainda não foi validado."}), 400
            _com_tentativas(lambda: db.table("certificados_liberados").upsert({"ciclo_id": ciclo_id, "coordenador_id": coord_id, "liberado_por": user.id}, on_conflict="ciclo_id,coordenador_id").execute())
        else:
            _com_tentativas(lambda: db.table("certificados_liberados").delete().eq("ciclo_id", ciclo_id).eq("coordenador_id", coord_id).execute())
        return jsonify({"ok": True})
    except Exception as e:  # noqa: BLE001
        msg = str(e)
        if "certificados_liberados" in msg:
            msg = "Falta criar a tabela certificados_liberados (rode sql/migration_certificados.sql no Supabase)."
        return jsonify({"error": msg}), 500


# ------------------------------------------------------------
# AVALIAÇÃO DO PROJETO (coordenador): aparece depois das 4 formações concluídas; uma por escola.
# As perguntas ficam em src/lib/avaliacaoPerguntas.ts. Se mudar as obrigatórias, mude aqui também.
# ------------------------------------------------------------
_AVAL_OBRIGATORIAS = ["q2", "q3", "q4", "q5", "q6", "q7", "q8", "q9", "q10", "q11"]
_AVAL_ASPECTOS_Q5 = ["respeito", "cooperacao", "autonomia", "conflitos", "clima", "professores"]
_CACHE_AVAL = {}


def _formacoes_concluidas(db, ciclo_id, municipio_id):
    nomes_docs = [f"{t} - {n}" for n, _a, _p in _FORMACOES_PROJETO for t in ("Relatório de Formação", "Lista de Presença")]
    ok = {d["subtipo"] for d in _cert_docs(db, ciclo_id, nomes_docs, municipio_id)}
    return all(n in ok for n in nomes_docs)


def _avaliacao_liberada(db, municipio_id, user_id):
    em_cache = _CACHE_AVAL.get(user_id)
    if em_cache and em_cache[1] > time.time():
        return em_cache[0]
    ciclo_id = _com_tentativas(lambda: _ciclo_ativo_id(db))
    liberada = bool(ciclo_id) and _formacoes_concluidas(db, ciclo_id, municipio_id)
    _CACHE_AVAL[user_id] = (liberada, time.time() + 60)
    return liberada


def _escolas_do_coordenador(db, ctx):
    """Escolas da ficha de adesão do coordenador: [{id, nome}]."""
    ades = _com_tentativas(lambda: db.table("adesoes").select("id").eq("ciclo_id", ctx["ciclo_id"]).eq("coordenador_id", ctx["user_id"]).limit(1).execute()).data or []
    if not ades and ctx["municipio_id"]:
        ades = _com_tentativas(lambda: db.table("adesoes").select("id").eq("ciclo_id", ctx["ciclo_id"]).eq("municipio_id", ctx["municipio_id"]).limit(1).execute()).data or []
    if not ades:
        return []
    itens = _com_tentativas(lambda: db.table("adesao_escolas").select("escola_id").eq("adesao_id", ades[0]["id"]).execute()).data or []
    escolas = _escolas_por_ids(db, [i["escola_id"] for i in itens], "id, nome")
    return sorted(({"id": e["id"], "nome": (e.get("nome") or "").strip()} for e in escolas), key=lambda e: e["nome"].lower())


@app.get("/api/avaliacao")
def avaliacao_status():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, _ = auth
    if not _eh_coordenador(user):
        return jsonify({"error": "Apenas coordenadores respondem a avaliação."}), 403
    try:
        db = get_client()
        ctx = _com_tentativas(lambda: _contexto_compromisso(db, user))
        if not ctx or not ctx["municipio_id"]:
            return jsonify({"liberada": False, "escolas": []})
        ctx["user_id"] = user.id
        if not _formacoes_concluidas(db, ctx["ciclo_id"], ctx["municipio_id"]):
            return jsonify({"liberada": False, "escolas": []})
        escolas = _escolas_do_coordenador(db, ctx)
        feitas = {r["escola_id"]: r for r in _com_tentativas(lambda: db.table("avaliacoes_coordenador").select("escola_id, respostas, concluida_em").eq("ciclo_id", ctx["ciclo_id"]).eq("coordenador_id", user.id).execute()).data or []} if _tabela_existe(db, "avaliacoes_coordenador") else {}
        escola_id = request.args.get("escola_id")
        saida = [{"id": e["id"], "nome": e["nome"], "respondida": bool(feitas.get(e["id"], {}).get("concluida_em")), "rascunho": e["id"] in feitas and not feitas[e["id"]].get("concluida_em")} for e in escolas]
        resp = {"liberada": True, "escolas": saida}
        if escola_id and escola_id in feitas:
            resp["respostas"] = feitas[escola_id].get("respostas") or {}
            resp["concluida"] = bool(feitas[escola_id].get("concluida_em"))
        return jsonify(resp)
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


def _tabela_existe(db, nome):
    try:
        db.table(nome).select("*").limit(1).execute()
        return True
    except Exception:  # noqa: BLE001
        return False


@app.post("/api/avaliacao")
def avaliacao_salvar():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, _ = auth
    if not _eh_coordenador(user):
        return jsonify({"error": "Apenas coordenadores respondem a avaliação."}), 403
    body = request.get_json(force=True, silent=True) or {}
    escola_id = body.get("escola_id")
    respostas = body.get("respostas")
    concluir = bool(body.get("concluida"))
    if not escola_id or not isinstance(respostas, dict):
        return jsonify({"error": "Escolha a escola e responda as perguntas."}), 400
    try:
        db = get_client()
        ctx = _com_tentativas(lambda: _contexto_compromisso(db, user))
        if not ctx or not ctx["municipio_id"]:
            return jsonify({"error": "Sem edição ativa."}), 400
        ctx["user_id"] = user.id
        if not _formacoes_concluidas(db, ctx["ciclo_id"], ctx["municipio_id"]):
            return jsonify({"error": "A avaliação abre depois das 4 formações concluídas."}), 403
        if escola_id not in {e["id"] for e in _escolas_do_coordenador(db, ctx)}:
            return jsonify({"error": "Esta escola não é do seu município."}), 400
        # depois de enviada, a avaliação não pode mais ser alterada
        ja = _com_tentativas(lambda: db.table("avaliacoes_coordenador").select("concluida_em").eq("ciclo_id", ctx["ciclo_id"]).eq("coordenador_id", user.id).eq("escola_id", escola_id).limit(1).execute()).data or []
        if ja and ja[0].get("concluida_em"):
            return jsonify({"error": "Esta avaliação já foi enviada e não pode mais ser alterada."}), 409
        if concluir:
            faltam = [q for q in _AVAL_OBRIGATORIAS if respostas.get(q) in (None, "", {})]
            q5 = respostas.get("q5") if isinstance(respostas.get("q5"), dict) else {}
            if "q5" not in faltam and any(q5.get(a) in (None, "") for a in _AVAL_ASPECTOS_Q5):
                faltam.append("q5")
            if faltam:
                return jsonify({"error": "Falta responder perguntas obrigatórias.", "faltam": faltam}), 400
        agora = datetime.now(timezone.utc).isoformat()
        _com_tentativas(lambda: db.table("avaliacoes_coordenador").upsert({
            "ciclo_id": ctx["ciclo_id"], "coordenador_id": user.id, "municipio_id": ctx["municipio_id"], "escola_id": escola_id,
            "respostas": respostas, "concluida_em": agora if concluir else None, "updated_at": agora,
        }, on_conflict="ciclo_id,coordenador_id,escola_id").execute())
        return jsonify({"ok": True})
    except Exception as e:  # noqa: BLE001
        msg = str(e)
        if "avaliacoes_coordenador" in msg:
            msg = "Falta criar a tabela das avaliações (rode sql/migration_avaliacoes.sql no Supabase)."
        return jsonify({"error": msg}), 500


@app.get("/api/admin/avaliacoes")
def avaliacoes_admin():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    try:
        db = get_client()
        ciclo_id = _com_tentativas(lambda: _ciclo_ativo_id(db))
        if not ciclo_id:
            return jsonify({"respostas": []})
        linhas = fetch_all(lambda: db.table("avaliacoes_coordenador").select("coordenador_id, municipio_id, escola_id, respostas, concluida_em").eq("ciclo_id", ciclo_id).not_.is_("concluida_em", "null").order("escola_id"))
        muns = {m["id"]: m["nome"] for m in fetch_all(lambda: db.table("municipios").select("id, nome").order("id"))}
        escolas = {e["id"]: e["nome"] for e in _escolas_por_ids(db, {l["escola_id"] for l in linhas}, "id, nome")}
        coords = {c["user_id"]: c.get("nome") for c in fetch_all(lambda: db.table("coordenadores_cadastro").select("user_id, nome").order("user_id"))}
        return jsonify({"respostas": [{
            "municipio": muns.get(l["municipio_id"], ""), "escola": escolas.get(l["escola_id"], ""),
            "coordenador": coords.get(l["coordenador_id"], ""), "respostas": l.get("respostas") or {}, "concluida_em": l.get("concluida_em"),
        } for l in linhas]})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


# ---------------------------------------------------------------------------
# Avaliação das famílias (formulário público, sem login; as famílias entram por um link)
# ---------------------------------------------------------------------------
_FAM_OBRIGATORIAS = ["q2", "q3", "q4", "q5", "q6", "q7", "q8"]
_FAM_ASPECTOS_Q5 = ["respeito", "cooperacao", "carinho", "sentimentos", "autonomia", "responsabilidade"]
_FAM_LIMITE_POR_HORA = 40  # envios por endereço de rede (evita robô/spam, mas deixa uma escola inteira usar o mesmo wi-fi)
_FAM_ENVIOS = {}  # ip -> horários dos envios na última hora


def _escolas_do_programa(db, ciclo_id):
    """Escolas das adesões aprovadas da edição, por município: [{id, nome, escolas: [{id, nome}]}]."""
    ades = fetch_all(lambda: db.table("adesoes").select("id, municipio_id").eq("status", "aprovada").eq("ciclo_id", ciclo_id).order("id"))
    mun_da_adesao = {a["id"]: a["municipio_id"] for a in ades}
    ids_ades = list(mun_da_adesao)
    ligacoes = []
    for i in range(0, len(ids_ades), 100):
        parte = ids_ades[i:i + 100]
        ligacoes += _com_tentativas(lambda: db.table("adesao_escolas").select("adesao_id, escola_id").in_("adesao_id", parte).execute()).data or []
    escolas = {e["id"]: (e.get("nome") or "").strip() for e in _escolas_por_ids(db, {l["escola_id"] for l in ligacoes}, "id, nome")}
    muns = {m["id"]: m["nome"] for m in fetch_all(lambda: db.table("municipios").select("id, nome").order("id"))}
    por_mun = {}
    for l in ligacoes:
        mid = mun_da_adesao.get(l["adesao_id"])
        nome = escolas.get(l["escola_id"])
        if mid is None or not nome:
            continue
        por_mun.setdefault(mid, {})[l["escola_id"]] = nome
    saida = [{"id": mid, "nome": muns.get(mid, ""), "escolas": sorted(({"id": eid, "nome": n} for eid, n in esc.items()), key=lambda e: e["nome"].lower())} for mid, esc in por_mun.items()]
    return sorted(saida, key=lambda m: m["nome"].lower())


@app.get("/api/publico/familias/escolas")
def familias_escolas():
    try:
        def calcular():
            db = get_client()
            ciclo_id = _ciclo_ativo_id(db)
            return {"edicao": ciclo_id, "municipios": _escolas_do_programa(db, ciclo_id) if ciclo_id else []}
        return jsonify(_em_cache("familias_escolas", 120, calcular))
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.post("/api/publico/familias")
def familias_enviar():
    dados = request.get_json(silent=True) or {}
    if dados.get("site"):  # campo-isca: só robô preenche
        return jsonify({"ok": True})
    ip = _ip_da_requisicao()
    agora = time.time()
    recentes = [t for t in _FAM_ENVIOS.get(ip, []) if t > agora - 3600]
    if len(recentes) >= _FAM_LIMITE_POR_HORA:
        return jsonify({"error": "Muitos envios deste aparelho em pouco tempo. Tente novamente mais tarde."}), 429
    escola_id = str(dados.get("escola_id") or "")
    respostas = dados.get("respostas")
    if not escola_id or not isinstance(respostas, dict):
        return jsonify({"error": "Escolha a escola e responda o formulário."}), 400
    faltam = [q for q in _FAM_OBRIGATORIAS if respostas.get(q) in (None, "", {})]
    q5 = respostas.get("q5") if isinstance(respostas.get("q5"), dict) else {}
    if any(not q5.get(a) for a in _FAM_ASPECTOS_Q5):
        faltam.append("q5")
    if faltam:
        return jsonify({"error": "Falta responder: " + ", ".join(sorted(set(faltam)))}), 400
    # guarda só as perguntas conhecidas, com texto curto
    limpas = {}
    for q in _FAM_OBRIGATORIAS + ["q9", "q10"]:
        v = respostas.get(q)
        if isinstance(v, dict):
            limpas[q] = {str(k)[:30]: str(x)[:10] for k, x in v.items()}
        elif v not in (None, ""):
            limpas[q] = str(v)[:2000]
    try:
        db = get_client()
        ciclo_id = _ciclo_ativo_id(db)
        if not ciclo_id:
            return jsonify({"error": "Não há edição em andamento."}), 400
        escolas = _em_cache("familias_escolas", 120, lambda: {"edicao": ciclo_id, "municipios": _escolas_do_programa(db, ciclo_id)})
        municipio_id = next((m["id"] for m in escolas["municipios"] if any(e["id"] == escola_id for e in m["escolas"])), None)
        if municipio_id is None:
            return jsonify({"error": "Escola não encontrada no programa."}), 400
        db.table("avaliacoes_familias").insert({"ciclo_id": ciclo_id, "municipio_id": municipio_id, "escola_id": escola_id, "respostas": limpas}).execute()
        _FAM_ENVIOS[ip] = recentes + [agora]
        return jsonify({"ok": True})
    except Exception as e:  # noqa: BLE001
        texto = str(e)
        if "avaliacoes_familias" in texto and ("does not exist" in texto or "PGRST" in texto or "schema cache" in texto):
            return jsonify({"error": "A tabela das avaliações das famílias ainda não foi criada (rode sql/migration_familias.sql)."}), 500
        return jsonify({"error": texto}), 500


# ---------------------------------------------------------------------------
# Pesquisa de satisfação dos professores (formulário público, sem login)
# ---------------------------------------------------------------------------
_PROF_OBRIGATORIAS = ["q2", "q3", "q4", "q5", "q6", "q7", "q8", "q9", "q10", "q11"]
_PROF_ASPECTOS_Q4 = ["respeito", "empatia", "cooperacao", "autonomia", "emocoes", "responsabilidade"]
_PROF_ENVIOS = {}  # ip -> horários dos envios na última hora


@app.post("/api/publico/professores")
def professores_enviar():
    dados = request.get_json(silent=True) or {}
    if dados.get("site"):  # campo-isca: só robô preenche
        return jsonify({"ok": True})
    ip = _ip_da_requisicao()
    agora = time.time()
    recentes = [t for t in _PROF_ENVIOS.get(ip, []) if t > agora - 3600]
    if len(recentes) >= _FAM_LIMITE_POR_HORA:
        return jsonify({"error": "Muitos envios deste aparelho em pouco tempo. Tente novamente mais tarde."}), 429
    escola_id = str(dados.get("escola_id") or "")
    respostas = dados.get("respostas")
    if not escola_id or not isinstance(respostas, dict):
        return jsonify({"error": "Escolha a escola e responda o formulário."}), 400
    faltam = [q for q in _PROF_OBRIGATORIAS if respostas.get(q) in (None, "", {}, [])]
    q4 = respostas.get("q4") if isinstance(respostas.get("q4"), dict) else {}
    if any(not q4.get(a) for a in _PROF_ASPECTOS_Q4):
        faltam.append("q4")
    if faltam:
        return jsonify({"error": "Falta responder: " + ", ".join(sorted(set(faltam)))}), 400
    limpas = {}
    for q in _PROF_OBRIGATORIAS:
        v = respostas.get(q)
        if isinstance(v, dict):
            limpas[q] = {str(k)[:30]: str(x)[:10] for k, x in v.items()}
        elif isinstance(v, list):
            limpas[q] = [str(x)[:10] for x in v[:20]]
        else:
            limpas[q] = str(v)[:2000]
    try:
        db = get_client()
        ciclo_id = _ciclo_ativo_id(db)
        if not ciclo_id:
            return jsonify({"error": "Não há edição em andamento."}), 400
        escolas = _em_cache("familias_escolas", 120, lambda: {"edicao": ciclo_id, "municipios": _escolas_do_programa(db, ciclo_id)})
        municipio_id = next((m["id"] for m in escolas["municipios"] if any(e["id"] == escola_id for e in m["escolas"])), None)
        if municipio_id is None:
            return jsonify({"error": "Escola não encontrada no programa."}), 400
        db.table("avaliacoes_professores").insert({"ciclo_id": ciclo_id, "municipio_id": municipio_id, "escola_id": escola_id, "respostas": limpas}).execute()
        _PROF_ENVIOS[ip] = recentes + [agora]
        return jsonify({"ok": True})
    except Exception as e:  # noqa: BLE001
        texto = str(e)
        if "avaliacoes_professores" in texto and ("does not exist" in texto or "PGRST" in texto or "schema cache" in texto):
            return jsonify({"error": "A tabela da pesquisa dos professores ainda não foi criada (rode sql/migration_professores.sql)."}), 500
        return jsonify({"error": texto}), 500


_DECL_CONSULTAS = {}


# ---------- Conferência do certificado (QR Code) ----------
# O QR leva um código assinado: não dá para inventar um nem trocar o nome de outro.
def _codigo_conferencia(*partes) -> str:
    base = ".".join(str(p) for p in partes)
    chave = (os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or "local").encode()
    return f"{base}.{hmac.new(chave, ('conferir:' + base).encode(), hashlib.sha256).hexdigest()[:20]}"


@app.get("/api/publico/conferir")
def conferir_certificado():
    """Página pública do QR: diz se o certificado é verdadeiro (mostra nome e município, nunca o CPF)."""
    codigo = (request.args.get("c") or "")[:200]
    partes = codigo.split(".")
    invalido = jsonify({"valido": False})
    if len(partes) < 3 or not hmac.compare_digest(codigo.encode(), _codigo_conferencia(*partes[:-1]).encode()):
        return invalido
    try:
        db = get_client()
        if partes[0] == "p":  # professor
            linha = db.table("frequencia_professores").select("id, nome, municipio_id, ciclo_id").eq("id", partes[1]).limit(1).execute().data or []
            if not linha:
                return invalido
            nome, mid, ciclo_id = linha[0]["nome"], int(linha[0]["municipio_id"]), linha[0]["ciclo_id"]
            presencas = {int(x["formacao"]) for x in (db.table("frequencia_presencas").select("formacao").eq("professor_id", partes[1]).execute().data or [])}
            if len(presencas & _formacoes_validadas(db, ciclo_id, mid)) < 4 or not _portfolios_validados(db, ciclo_id, mid):
                return invalido
        else:  # coordenador
            user_id, ciclo_id = partes[1], partes[2]
            if user_id not in _cert_liberados(db, ciclo_id):
                return invalido
            cad = db.table("coordenadores_cadastro").select("nome, municipio_id").eq("user_id", user_id).limit(1).execute().data or []
            if not cad:
                return invalido
            nome, mid = cad[0]["nome"], int(cad[0]["municipio_id"])
        mun = db.table("municipios").select("nome").eq("id", mid).limit(1).execute().data or []
        ciclo = db.table("ciclos").select("nome").eq("id", ciclo_id).limit(1).execute().data or []
        return jsonify({"valido": True, "nome": nome, "municipio": mun[0]["nome"] if mun else "",
                        "edicao": ciclo[0]["nome"] if ciclo else "", "carga_horaria": _CERT_CARGA_HORARIA})
    except Exception:  # noqa: BLE001
        return jsonify({"error": "Não foi possível conferir agora."}), 500


@app.post("/api/publico/declaracoes")
def declaracoes_publico():
    """Página pública: o professor digita o CPF e vê só as declarações/certificado já liberados para ele."""
    dados = request.get_json(silent=True) or {}
    if dados.get("site"):
        return jsonify({"registros": []})
    ip = _ip_da_requisicao()
    agora = time.time()
    recentes = [t for t in _DECL_CONSULTAS.get(ip, []) if t > agora - 3600]
    if len(recentes) >= 30:
        return jsonify({"error": "Muitas consultas deste aparelho. Tente novamente mais tarde."}), 429
    recentes.append(agora)
    _DECL_CONSULTAS[ip] = recentes
    if len(_DECL_CONSULTAS) > 2000:
        _DECL_CONSULTAS.clear()
    cpf = "".join(c for c in str(dados.get("cpf") or "") if c.isdigit())
    if len(cpf) != 11:
        return jsonify({"error": "Informe o CPF com 11 números."}), 400
    try:
        db = get_client()
        ciclo_id = _ciclo_ativo_id(db)
        if not ciclo_id:
            return jsonify({"registros": []})
        profs = db.table("frequencia_professores").select("id, escola_id, municipio_id, nome, cpf").eq("ciclo_id", ciclo_id).eq("cpf", cpf).execute().data or []
        registros = []
        for p in profs:
            mid = int(p["municipio_id"])
            validadas = _formacoes_validadas(db, ciclo_id, mid)
            presencas = {int(x["formacao"]) for x in (db.table("frequencia_presencas").select("formacao").eq("professor_id", p["id"]).execute().data or [])}
            datas = {int(f["formacao"]): f.get("data") for f in (db.table("frequencia_formacoes").select("formacao, data").eq("ciclo_id", ciclo_id).eq("municipio_id", mid).execute().data or [])}
            esc = _escolas_por_ids(db, [p["escola_id"]], "id, nome")
            mun = db.table("municipios").select("nome").eq("id", mid).limit(1).execute().data or []
            liberadas = sorted(n for n in presencas if n in validadas)
            registros.append({
                "nome": p["nome"], "cpf": p["cpf"], "escola": esc[0]["nome"] if esc else "", "municipio": mun[0]["nome"] if mun else "",
                "conferencia": _codigo_conferencia("p", p["id"]),
                "liberadas": liberadas, "datas": {str(n): datas.get(n) for n in liberadas},
                "certificado": len(liberadas) == 4 and bool(_portfolios_validados(db, ciclo_id, mid)),
                "datas_todas": {str(n): datas.get(n) for n in (1, 2, 3, 4)},
            })
        return jsonify({"registros": registros})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": "Não foi possível consultar agora."}), 500


@app.get("/api/admin/avaliacoes-familias")
def avaliacoes_familias_admin():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    try:
        db = get_client()
        ciclo_id = _com_tentativas(lambda: _ciclo_ativo_id(db))
        if not ciclo_id:
            return jsonify({"respostas": []})
        if not _tabela_existe(db, "avaliacoes_familias"):
            return jsonify({"respostas": [], "sem_tabela": True})
        linhas = fetch_all(lambda: db.table("avaliacoes_familias").select("municipio_id, escola_id, respostas, created_at").eq("ciclo_id", ciclo_id).order("created_at"))
        muns = {m["id"]: m["nome"] for m in fetch_all(lambda: db.table("municipios").select("id, nome").order("id"))}
        escolas = {e["id"]: e["nome"] for e in _escolas_por_ids(db, {l["escola_id"] for l in linhas}, "id, nome")}
        return jsonify({"respostas": [{"municipio": muns.get(l["municipio_id"], ""), "escola": escolas.get(l["escola_id"], ""), "coordenador": "", "respostas": l.get("respostas") or {}, "concluida_em": l.get("created_at")} for l in linhas]})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.get("/api/admin/avaliacoes-professores")
def avaliacoes_professores_admin():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    try:
        db = get_client()
        ciclo_id = _com_tentativas(lambda: _ciclo_ativo_id(db))
        if not ciclo_id:
            return jsonify({"respostas": []})
        if not _tabela_existe(db, "avaliacoes_professores"):
            return jsonify({"respostas": [], "sem_tabela": True})
        linhas = fetch_all(lambda: db.table("avaliacoes_professores").select("municipio_id, escola_id, respostas, created_at").eq("ciclo_id", ciclo_id).order("created_at"))
        muns = {m["id"]: m["nome"] for m in fetch_all(lambda: db.table("municipios").select("id, nome").order("id"))}
        escolas = {e["id"]: e["nome"] for e in _escolas_por_ids(db, {l["escola_id"] for l in linhas}, "id, nome")}
        return jsonify({"respostas": [{"municipio": muns.get(l["municipio_id"], ""), "escola": escolas.get(l["escola_id"], ""), "coordenador": "", "respostas": l.get("respostas") or {}, "concluida_em": l.get("created_at")} for l in linhas]})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


def registrar_auditoria(user, acao, entidade=None, entidade_id=None, detalhes=None):
    """Registro de atividades: quem fez o quê. Nunca derruba a ação principal se der erro (ou se a tabela não existir)."""
    try:
        nome = None
        try:
            nome = (carregar_perfil(user) or {}).get("nome")
        except Exception:  # noqa: BLE001
            pass
        ip = (request.headers.get("X-Forwarded-For") or request.remote_addr or "").split(",")[0].strip()
        get_client().table("auditoria").insert({
            "usuario_id": str(getattr(user, "id", "")) or None,
            "usuario_nome": nome or getattr(user, "email", None),
            "acao": acao,
            "entidade": entidade,
            "entidade_id": None if entidade_id is None else str(entidade_id),
            "detalhes": detalhes or None,
            "ip": ip or None,
        }).execute()
    except Exception as e:  # noqa: BLE001
        print(f"[auditoria] não consegui registrar '{acao}': {e}")


@app.get("/api/admin/auditoria")
def listar_auditoria():
    """Registro de atividades para o administrador (mais recentes primeiro)."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    if not eh_superusuario(user):
        return jsonify({"error": "O Histórico do sistema é só para o superusuário."}), 403
    try:
        db = get_client()
        q = db.table("auditoria").select("id, criado_em, usuario_nome, acao, entidade, entidade_id, detalhes, ip").order("id", desc=True)
        de = (request.args.get("de") or "").strip()
        ate = (request.args.get("ate") or "").strip()
        if de:
            q = q.gte("criado_em", de)
        if ate:
            q = q.lte("criado_em", ate + "T23:59:59")
        linhas = q.limit(1000).execute().data or []
        return jsonify({"registros": linhas})
    except Exception as e:  # noqa: BLE001
        msg = str(e)
        if "auditoria" in msg and ("does not exist" in msg or "relation" in msg or "PGRST" in msg):
            return jsonify({"error": "Falta rodar sql/migration_auditoria.sql no Supabase."}), 500
        return jsonify({"error": msg}), 500


@app.post("/api/auditoria/acesso")
def registrar_acesso():
    """Chamado pela tela de login logo depois de entrar: registra quem entrou no sistema."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, _ = auth
    try:
        papel = (carregar_perfil(user) or {}).get("role")
    except Exception:  # noqa: BLE001
        papel = None
    registrar_auditoria(user, "Entrou no sistema", "usuario", getattr(user, "id", None), {"papel": papel})
    return jsonify({"ok": True})


@app.get("/api/admin/documentos/novos")
def documentos_novos():
    """Quantos relatórios/ações chegaram depois de `desde` (para o aviso no menu do administrador)."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    desde = (request.args.get("desde") or "").strip()
    if not desde:
        return jsonify({"novos": 0})
    try:
        db = get_client()
        tipo = (request.args.get("tipo") or "").strip()  # "relatorios" (PDF) ou "acoes" (imagens/vídeos); vazio = todos
        if tipo in ("relatorios", "acoes"):
            linhas = db.table("documentos").select("id, acoes_pedagogicas(exige_pdf)").gt("created_at", desde).limit(1000).execute().data or []
            def _eh_pdf(l):
                ap = l.get("acoes_pedagogicas")
                return bool(ap.get("exige_pdf")) if isinstance(ap, dict) else False
            return jsonify({"novos": sum(1 for l in linhas if _eh_pdf(l) == (tipo == "relatorios"))})
        r = db.table("documentos").select("id", count="exact").gt("created_at", desde).limit(1).execute()
        return jsonify({"novos": int(r.count or 0)})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.get("/api/admin/pendentes-validacao")
def pendentes_validacao():
    """Quantos envios aguardam validação, separados em relatórios/documentos (PDF) e ações pedagógicas (imagens e vídeos)."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    try:
        db = get_client()
        ciclo_id = _com_tentativas(lambda: _ciclo_ativo_id(db))
        def consulta():
            q = db.table("documentos").select("id, ciclo_id, arquivado, acoes_pedagogicas(exige_pdf)").eq("status", "pendente").order("id")
            return q
        linhas = fetch_all(consulta)
        relatorios = acoes = 0
        for l in linhas:
            if l.get("arquivado") or (ciclo_id and l.get("ciclo_id") and l["ciclo_id"] != ciclo_id):
                continue
            ap = l.get("acoes_pedagogicas")
            if isinstance(ap, dict) and ap.get("exige_pdf"):
                relatorios += 1
            else:
                acoes += 1
        return jsonify({"relatorios": relatorios, "acoes": acoes})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.get("/api/admin/atividade-recente")
def atividade_recente():
    """Os últimos envios recebidos (para a lista "Atividade recente" do painel do administrador)."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    try:
        db = get_client()
        edicao = _com_tentativas(lambda: _ciclo_ativo_id(db))
        def _ultimos():
            q = db.table("documentos").select(
                "id, created_at, municipio_id, subtipo, status, escolas(nome), acoes_pedagogicas(nome, exige_pdf)"
            )
            if edicao:
                q = q.eq("ciclo_id", edicao)
            return q.order("created_at", desc=True).limit(6).execute()
        linhas = _com_tentativas(_ultimos).data or []
        ids = list({l["municipio_id"] for l in linhas if l.get("municipio_id")})
        nomes = {}
        if ids:
            nomes = {m["id"]: m["nome"] for m in (db.table("municipios").select("id, nome").in_("id", ids).execute().data or [])}
        itens = []
        for l in linhas:
            ap = l.get("acoes_pedagogicas") if isinstance(l.get("acoes_pedagogicas"), dict) else {}
            esc = l.get("escolas") if isinstance(l.get("escolas"), dict) else {}
            itens.append({
                "id": l["id"],
                "quando": l.get("created_at"),
                "municipio": nomes.get(l.get("municipio_id"), ""),
                "escola": esc.get("nome") or "",
                "o_que": l.get("subtipo") or ap.get("nome") or "Envio",
                "pdf": bool(ap.get("exige_pdf")),
                "status": l.get("status"),
            })
        return jsonify({"itens": itens})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.get("/api/admin/decisao")
def decisao_admin():
    """Base do painel de decisão: cada escola do programa com a avaliação do coordenador e as respostas das famílias."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    try:
        db = get_client()
        ciclo_id = _com_tentativas(lambda: _ciclo_ativo_id(db))
        if not ciclo_id:
            return jsonify({"escolas": []})
        escolas = {}
        # a lista de escolas é a parte mais demorada: reaproveita a mesma dos formulários públicos (2 min)
        for m in _em_cache("familias_escolas", 120, lambda: {"edicao": ciclo_id, "municipios": _escolas_do_programa(db, ciclo_id)})["municipios"]:
            for e in m["escolas"]:
                escolas[e["id"]] = {"escola_id": e["id"], "escola": e["nome"], "municipio": m["nome"], "coordenador": "", "coord": None, "familias": [], "professores": []}
        linhas = fetch_all(lambda: db.table("avaliacoes_coordenador").select("coordenador_id, escola_id, respostas, concluida_em").eq("ciclo_id", ciclo_id).not_.is_("concluida_em", "null").order("escola_id"))
        coords = {c["user_id"]: c.get("nome") for c in fetch_all(lambda: db.table("coordenadores_cadastro").select("user_id, nome").order("user_id"))}
        for l in linhas:
            e = escolas.get(l["escola_id"])
            if e:
                e["coord"] = l.get("respostas") or {}
                e["coordenador"] = coords.get(l["coordenador_id"], "") or ""
        if _tabela_existe(db, "avaliacoes_familias"):
            for l in fetch_all(lambda: db.table("avaliacoes_familias").select("escola_id, respostas").eq("ciclo_id", ciclo_id).order("created_at")):
                e = escolas.get(l["escola_id"])
                if e:
                    e["familias"].append(l.get("respostas") or {})
        if _tabela_existe(db, "avaliacoes_professores"):
            for l in fetch_all(lambda: db.table("avaliacoes_professores").select("escola_id, respostas").eq("ciclo_id", ciclo_id).order("created_at")):
                e = escolas.get(l["escola_id"])
                if e:
                    e["professores"].append(l.get("respostas") or {})
        return jsonify({"escolas": sorted(escolas.values(), key=lambda e: (e["municipio"].lower(), e["escola"].lower()))})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.get("/api/compromisso")
def compromisso_status():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, _ = auth
    if not _eh_coordenador(user):
        return jsonify({"error": "Apenas coordenadores assinam o termo de compromisso."}), 403
    if _aguardando_adesao(user):
        return jsonify({"error": MSG_COMPROMISSO_DEPOIS}), 403
    try:
        db = get_client()
        ctx = _contexto_compromisso(db, user)
        if not ctx:
            return jsonify({"sem_edicao": True})
        linha = _linha_compromisso(db, ctx["ciclo_id"], user.id)
        if linha and linha.get("assinado_em"):
            snap = linha.get("snapshot") or {}
            texto = snap if (snap.get("titulo") and snap.get("paragrafos")) else {**montar_texto_compromisso(ctx), **{k: v for k, v in snap.items() if v}}
        else:
            texto = montar_texto_compromisso(ctx)
        return jsonify({
            "sem_edicao": False,
            "texto": texto,
            "sem_escolas": not ctx["escolas"],
            "precisa_cpf": not _cpf_valido(ctx["cpf"]),
            "email_mascarado": _mascarar_email(ctx["email"]),
            "exige_codigo": _exige_codigo_compromisso(),
            "assinado": bool(linha and linha.get("assinado_em")),
            "assinado_em": linha.get("assinado_em") if linha else None,
            "nome": ctx["nome"],
        })
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.post("/api/compromisso/codigo")
def compromisso_pedir_codigo():
    """Envia o código de 6 dígitos para o e-mail do coordenador."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, _ = auth
    if not _eh_coordenador(user):
        return jsonify({"error": "Apenas coordenadores."}), 403
    if _aguardando_adesao(user):
        return jsonify({"error": MSG_COMPROMISSO_DEPOIS}), 403
    try:
        db = get_client()
        ctx = _contexto_compromisso(db, user)
        if not ctx:
            return jsonify({"error": "Não há edição ativa no momento."}), 400
        if not ctx["escolas"]:
            return jsonify({"error": "Marque as escolas na ficha de adesão (aba 4 · Escolas) e salve o rascunho antes de assinar o termo."}), 400
        if not _exige_codigo_compromisso():
            return jsonify({"ok": True, "sem_codigo": True})  # assinatura sem código por e-mail
        if not _email_valido(ctx["email"]):
            return jsonify({"error": "Seu cadastro está sem e-mail válido. Fale com o administrador."}), 400
        linha = _linha_compromisso(db, ctx["ciclo_id"], user.id)
        if linha and linha.get("assinado_em"):
            return jsonify({"error": "Você já assinou este termo."}), 409
        ultimo = _dt(linha.get("codigo_enviado_em")) if linha else None
        if ultimo and (_agora() - ultimo).total_seconds() < CODIGO_INTERVALO_S:
            return jsonify({"error": "Aguarde um minuto antes de pedir outro código."}), 429
        codigo = f"{secrets.randbelow(10 ** 6):06d}"
        agora = _agora()
        db.table("compromissos").upsert({
            "ciclo_id": ctx["ciclo_id"], "coordenador_id": user.id, "municipio_id": ctx["municipio_id"],
            "nome": ctx["nome"], "email": ctx["email"],
            "codigo_hash": _sha(f"{user.id}:{codigo}"),
            "codigo_expira_em": (agora + timedelta(minutes=CODIGO_VALIDADE_MIN)).isoformat(),
            "codigo_tentativas": 0, "codigo_enviado_em": agora.isoformat(),
        }, on_conflict="ciclo_id,coordenador_id").execute()
        if _modo_teste():
            print(f"\n[TESTE] Código do termo de compromisso de {ctx['nome']}: {codigo}\n", flush=True)
            return jsonify({"ok": True, "email_mascarado": _mascarar_email(ctx["email"]), "validade_minutos": CODIGO_VALIDADE_MIN, "codigo_teste": codigo})
        assunto, texto, html = montar_codigo(ctx["nome"] or "coordenador(a)", codigo, f"Termo de Compromisso - {ctx['municipio_nome'] or ''}".strip(" -"))
        try:
            enviar_email(ctx["email"], assunto, texto, html)
        except Exception as erro:  # noqa: BLE001
            print(f"[compromisso] falha ao enviar código para {ctx['email']}: {erro!r}")
            return jsonify({"error": "Não consegui enviar o código agora. " + _motivo_falha_email(erro)}), 502
        return jsonify({"ok": True, "email_mascarado": _mascarar_email(ctx["email"]), "validade_minutos": CODIGO_VALIDADE_MIN})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.post("/api/compromisso/assinar")
def compromisso_assinar():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, _ = auth
    if not _eh_coordenador(user):
        return jsonify({"error": "Apenas coordenadores."}), 403
    if _aguardando_adesao(user):
        return jsonify({"error": MSG_COMPROMISSO_DEPOIS}), 403
    body = request.get_json(force=True, silent=True) or {}
    codigo = _so_digitos(body.get("codigo"))
    try:
        db = get_client()
        ctx = _contexto_compromisso(db, user)
        if not ctx:
            return jsonify({"error": "Não há edição ativa no momento."}), 400
        if not ctx["escolas"]:
            return jsonify({"error": "Marque as escolas na ficha de adesão (aba 4 · Escolas) e salve o rascunho antes de assinar o termo."}), 400
        linha = _linha_compromisso(db, ctx["ciclo_id"], user.id)
        exige_codigo = _exige_codigo_compromisso()
        if not exige_codigo and not linha:
            # sem código por e-mail: cria o registro do termo na hora de assinar
            db.table("compromissos").upsert({
                "ciclo_id": ctx["ciclo_id"], "coordenador_id": user.id, "municipio_id": ctx["municipio_id"],
                "nome": ctx["nome"], "email": ctx["email"],
            }, on_conflict="ciclo_id,coordenador_id").execute()
            linha = _linha_compromisso(db, ctx["ciclo_id"], user.id)
        if exige_codigo and (not linha or not linha.get("codigo_hash")):
            return jsonify({"error": "Peça o código de confirmação primeiro."}), 400
        if not linha:
            return jsonify({"error": "Não foi possível iniciar a assinatura. Tente de novo."}), 500
        if linha.get("assinado_em"):
            return jsonify({"error": "Você já assinou este termo."}), 409
        if body.get("aceito") is not True:
            return jsonify({"error": "Marque a declaração de que leu e concorda com o termo."}), 400
        if not _cpf_valido(ctx["cpf"]):
            cpf_digitado = _so_digitos(body.get("cpf"))
            if not _cpf_valido(cpf_digitado):
                return jsonify({"error": "Informe o seu CPF (número válido) para assinar."}), 400
            ctx["cpf"] = cpf_digitado
        if exige_codigo:
            if int(linha.get("codigo_tentativas") or 0) >= CODIGO_MAX_TENTATIVAS:
                return jsonify({"error": "Muitas tentativas erradas. Peça um novo código."}), 429
            expira = _dt(linha.get("codigo_expira_em"))
            if not expira or _agora() > expira:
                return jsonify({"error": "O código expirou. Peça um novo código."}), 400
            if not hmac.compare_digest(_sha(f"{user.id}:{codigo}"), linha["codigo_hash"]):
                tentativas = int(linha.get("codigo_tentativas") or 0) + 1
                db.table("compromissos").update({"codigo_tentativas": tentativas}).eq("id", linha["id"]).execute()
                restantes = CODIGO_MAX_TENTATIVAS - tentativas
                return jsonify({"error": "Código incorreto." + (f" Restam {restantes} tentativa(s)." if restantes > 0 else " Peça um novo código.")}), 400

        # CPF informado agora vira parte do cadastro (identifica quem assinou)
        if ctx["cpf"] and not _cpf_valido(_so_digitos((db.table("coordenadores_cadastro").select("cpf").eq("user_id", user.id).limit(1).execute().data or [{}])[0].get("cpf"))):
            try:
                db.table("coordenadores_cadastro").upsert(
                    {"user_id": user.id, "nome": ctx["nome"] or "(sem nome)", "cpf": ctx["cpf"], "email": ctx["email"], "municipio_id": ctx["municipio_id"]},
                    on_conflict="user_id").execute()
            except Exception as e_cpf:  # noqa: BLE001
                if "duplicate" in str(e_cpf).lower() or "unique" in str(e_cpf).lower():
                    return jsonify({"error": "Já existe um cadastro com este CPF. Confira o número."}), 409
                raise

        texto = montar_texto_compromisso(ctx)
        agora = _agora()
        dados = {
            "assinado_em": agora.isoformat(), "ip": _ip_da_requisicao(), "user_agent": (request.headers.get("User-Agent") or "")[:300],
            "texto_hash": hash_texto_compromisso(texto), "snapshot": texto, "cpf": ctx["cpf"], "nome": ctx["nome"],
            "codigo_hash": None, "codigo_expira_em": None,
        }
        gravado = db.table("compromissos").update(dados).eq("id", linha["id"]).is_("assinado_em", "null").execute().data
        if not gravado:
            return jsonify({"error": "Você já assinou este termo."}), 409
        linha = gravado[0]

        # PDF no Drive (município > Termo de Compromisso). Se o Drive falhar, a assinatura vale e o PDF é refeito na hora de abrir.
        pdf = gerar_pdf_compromisso(texto, {**linha, "email": ctx["email"]})
        aviso = None
        try:
            nome_arquivo = f"Termo de Compromisso - {ctx['nome']} - {ctx['municipio_nome'] or ''} - {agora.astimezone().strftime('%Y-%m-%d %H-%M')}.pdf".replace("  ", " ")
            if ctx["municipio_id"]:
                service = get_drive_service()
                pasta_mun = garantir_pasta_municipio(db, ctx["municipio_id"], service)
                pasta = get_or_create_subfolder(service, pasta_mun, "Termo de Compromisso")
                drive_id = upload_arquivo_privado(service, pasta, nome_arquivo, pdf, "application/pdf")
                db.table("compromissos").update({"pdf_drive_id": drive_id, "pdf_nome": nome_arquivo}).eq("id", linha["id"]).execute()
        except Exception as e_drive:  # noqa: BLE001
            print(f"[compromisso] PDF não foi para o Drive: {e_drive}")
            aviso = "Assinado. O PDF não foi guardado no Drive agora, mas pode ser aberto normalmente."
        try:
            assunto, txt, html = montar_compromisso_assinado(ctx["nome"] or "coordenador(a)", ctx["municipio_nome"] or "seu município")
            enviar_email(ctx["email"], assunto, txt, html, anexos=[("termo-de-compromisso.pdf", pdf, "application/pdf")])
        except Exception as e_mail:  # noqa: BLE001
            print(f"[compromisso] aviso final não enviado: {e_mail}")
        _CACHE_RESUMO.clear()
        return jsonify({"ok": True, "aviso": aviso})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.get("/api/compromisso/arquivo")
def compromisso_arquivo():
    """PDF do termo assinado: o próprio coordenador ou o admin (?user_id=)."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    try:
        db = get_client()
        alvo = request.args.get("user_id") or user.id
        if str(alvo) != str(user.id) and not require_admin(jwt, user):
            return jsonify({"error": "Apenas administradores."}), 403
        ciclo_id = _ciclo_ativo_id(db)
        linha = _linha_compromisso(db, ciclo_id, alvo) if ciclo_id else None
        if not linha or not linha.get("assinado_em"):
            if str(alvo) == str(user.id) or not require_admin(jwt, user):
                return jsonify({"error": "Este termo de compromisso ainda não foi assinado."}), 404
            # administrador vendo o termo de quem ainda não assinou: prévia com o texto que a pessoa vai assinar
            from types import SimpleNamespace
            cad = (db.table("coordenadores_cadastro").select("email").eq("user_id", alvo).limit(1).execute().data or [{}])[0]
            ctx = _contexto_compromisso(db, SimpleNamespace(id=alvo, email=cad.get("email")))
            if not ctx:
                return jsonify({"error": "Não há edição ativa no momento."}), 400
            pdf = gerar_pdf_compromisso(montar_texto_compromisso(ctx), {**ctx, "previa": True})
            return Response(pdf, mimetype="application/pdf", headers={
                "Content-Disposition": 'inline; filename="termo-de-compromisso-previa.pdf"', "Cache-Control": "private, no-store"})
        if linha.get("pdf_drive_id"):
            pdf = baixar_arquivo(get_drive_service(), linha["pdf_drive_id"])
        else:
            snap = linha.get("snapshot") or {}
            if not (snap.get("titulo") and snap.get("paragrafos") and snap.get("identificacao")):
                from types import SimpleNamespace
                cad = (db.table("coordenadores_cadastro").select("email").eq("user_id", alvo).limit(1).execute().data or [{}])[0]
                ctx2 = _contexto_compromisso(db, SimpleNamespace(id=alvo, email=cad.get("email")))
                if ctx2:
                    snap = {**montar_texto_compromisso(ctx2), **{k: v for k, v in snap.items() if v}}
            pdf = gerar_pdf_compromisso(snap, linha)
        disposicao = "attachment" if request.args.get("baixar") else "inline"
        return Response(pdf, mimetype="application/pdf", headers={
            "Content-Disposition": f'{disposicao}; filename="termo-de-compromisso.pdf"', "Cache-Control": "private, no-store"})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.get("/api/admin/coordenadores-situacao")
def coordenadores_situacao():
    """Por coordenador: ativo ou desativado, e se já assinou o termo de compromisso da edição ativa."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    try:
        db = get_client()
        saida = {}
        try:
            perfis = fetch_all(lambda: db.table("perfis").select("id, ativo").eq("role", "municipio").order("id"))
        except Exception:  # noqa: BLE001 - coluna ativo ainda não criada
            perfis = fetch_all(lambda: db.table("perfis").select("id").eq("role", "municipio").order("id"))
        for p in perfis:
            saida[p["id"]] = {"ativo": p.get("ativo") is not False, "compromisso_em": None}
        try:
            for c in fetch_all(lambda: db.table("coordenadores_cadastro").select("user_id, nome, email, cpf, rg, telefone1, telefone2, created_at").order("user_id")):
                if c["user_id"] in saida:
                    saida[c["user_id"]].update({k: c.get(k) for k in ("email", "cpf", "rg", "telefone1", "telefone2")})
                    saida[c["user_id"]]["cadastrado_em"] = c.get("created_at")
        except Exception as e_cad:  # noqa: BLE001
            print(f"[coordenadores] não consegui ler os cadastros: {e_cad}")
        try:  # ficha/termo de adesão de cada coordenador NA EDIÇÃO ATIVA (para o menu "Ver termo de adesão")
            edicao = _ciclo_ativo_id(db)
            def consulta_adesoes():
                q = db.table("adesoes").select("id, coordenador_id, status, termo_assinado_nome")
                if edicao:
                    q = q.eq("ciclo_id", edicao)
                return q.order("id")
            for a in fetch_all(consulta_adesoes):
                if a.get("coordenador_id") in saida and a.get("status") != "rascunho":
                    saida[a["coordenador_id"]].update({"adesao_id": a["id"], "adesao_status": a.get("status"),
                                                       "adesao_assinada": bool(a.get("termo_assinado_nome"))})
        except Exception as e_ades:  # noqa: BLE001
            print(f"[coordenadores] não consegui ler as adesões: {e_ades}")
        ciclo_id = _ciclo_ativo_id(db)
        if ciclo_id:
            try:
                for c in fetch_all(lambda: db.table("compromissos").select("coordenador_id, assinado_em").eq("ciclo_id", ciclo_id).order("coordenador_id")):
                    if c["coordenador_id"] in saida:
                        saida[c["coordenador_id"]]["compromisso_em"] = c.get("assinado_em")
            except Exception as e_comp:  # noqa: BLE001
                print(f"[compromisso] não consegui ler os compromissos: {e_comp}")
        return jsonify(saida)
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.get("/api/admin/municipio-sindicato")
def municipio_sindicato():
    """Só o administrador: região, sindicato rural e presidente (com contatos) de um município."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    try:
        municipio_id = int(request.args.get("municipio_id") or 0)
    except ValueError:
        municipio_id = 0
    if not municipio_id:
        return jsonify({"error": "municipio_id é obrigatório."}), 400
    try:
        db = get_client()
        campos = ("nome, regiao_faec, regiao_sebrae, presidente_nome, vice_presidente_texto, telefone_vice_presidente, "
                  "email_vice_presidente, secretario_nome, telefone1, telefone2, email1, email2, email3, email4")
        mun = (db.table("municipios").select(campos).eq("id", municipio_id).limit(1).execute().data or [None])[0]
        if not mun:
            return jsonify({"error": "Município não encontrado."}), 404
        try:
            sind = (db.table("vw_municipio_sindicato").select("sindicato_nome").eq("municipio_id", municipio_id).limit(1).execute().data or [{}])[0]
            mun["sindicato_nome"] = sind.get("sindicato_nome")
        except Exception as e_sind:  # noqa: BLE001
            print(f"[sindicato] {e_sind}")
            mun["sindicato_nome"] = None
        escolha = _escolha_termo_sindicato(db, municipio_id)
        mun["email_termo"] = escolha.get("email")
        mun["cpf_termo"] = escolha.get("cpf")
        return jsonify(mun)
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


def _presidente_sindicato(db, municipio_id):
    """(nome, e-mail, cpf) do presidente do sindicato para o termo: quem decide é o administrador
    (e-mail e CPF escolhidos; sem escolha, o primeiro e-mail cadastrado). Valores None quando não há."""
    try:
        mun = (db.table("municipios").select("presidente_nome, email1, email2, email3, email4").eq("id", municipio_id).limit(1).execute().data or [{}])[0]
    except Exception as e:  # noqa: BLE001
        print(f"[sindicato] {e}")
        return None, None, None
    nome = (mun.get("presidente_nome") or "").strip() or None
    escolha = _escolha_termo_sindicato(db, municipio_id)
    primeiro = next((mun.get(k).strip() for k in ("email1", "email2", "email3", "email4") if (mun.get(k) or "").strip()), None)
    return nome, (escolha.get("email") or primeiro), (escolha.get("cpf") or None)


def _escolha_termo_sindicato(db, municipio_id):
    try:
        r = db.table("sindicato_email_termo").select("email, cpf").eq("municipio_id", municipio_id).limit(1).execute().data or []
        return r[0] if r else {}
    except Exception as e:  # noqa: BLE001
        print(f"[sindicato] não consegui ler a escolha do administrador: {e}")
        return {}


def _email_termo_sindicato(db, municipio_id):
    return _escolha_termo_sindicato(db, municipio_id).get("email")


@app.get("/api/admin/sindicatos")
def listar_sindicatos():
    """Só o administrador: por município, o sindicato rural, o presidente, os e-mails e o que já foi definido para o termo."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    if not eh_superusuario(user):
        return jsonify({"error": "Os Sindicatos são só para o superusuário."}), 403
    try:
        db = get_client()
        campos = "id, nome, regiao_faec, regiao_sebrae, presidente_nome, telefone1, telefone2, email1, email2, email3, email4"
        muns, sinds, escolhas, contemplados = _em_paralelo(
            lambda: fetch_all(lambda: db.table("municipios").select(campos).order("id")),
            lambda: fetch_all(lambda: db.table("vw_municipio_sindicato").select("municipio_id, sindicato_nome").order("municipio_id")),
            lambda: fetch_all(lambda: db.table("sindicato_email_termo").select("municipio_id, email, cpf").order("municipio_id")),
            lambda: _municipios_contemplados(db),
        )
        nome_sind = {x["municipio_id"]: x["sindicato_nome"] for x in sinds}
        escolha = {x["municipio_id"]: x for x in escolhas}
        saida = []
        for m in muns:
            e = escolha.get(m["id"]) or {}
            saida.append({**m, "sindicato_nome": nome_sind.get(m["id"]), "email_termo": e.get("email"), "cpf_termo": e.get("cpf"),
                          "no_programa": int(m["id"]) in contemplados})
        saida.sort(key=lambda x: (x["nome"] or "").lower())
        return jsonify(saida)
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.post("/api/admin/municipio-sindicato")
def escolher_email_sindicato():
    """O administrador escolhe qual dos e-mails do presidente do sindicato vai para o termo de adesão."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    body = request.get_json(force=True, silent=True) or {}
    try:
        municipio_id = int(body.get("municipio_id") or 0)
    except (TypeError, ValueError):
        municipio_id = 0
    email = (body.get("email") or "").strip().lower()
    cpf = _so_digitos(body.get("cpf"))
    if not municipio_id or not email:
        return jsonify({"error": "Escolha um e-mail."}), 400
    if cpf and not _cpf_valido(cpf):
        return jsonify({"error": "O CPF do presidente é inválido."}), 400
    try:
        db = get_client()
        mun = (db.table("municipios").select("email1, email2, email3, email4").eq("id", municipio_id).limit(1).execute().data or [None])[0]
        if not mun:
            return jsonify({"error": "Município não encontrado."}), 404
        validos = {(mun.get(k) or "").strip().lower() for k in ("email1", "email2", "email3", "email4")} - {""}
        if email not in validos:
            return jsonify({"error": "Esse e-mail não é um dos cadastrados para o presidente."}), 400
        db.table("sindicato_email_termo").upsert({"municipio_id": municipio_id, "email": email, "cpf": cpf or None}, on_conflict="municipio_id").execute()
        return jsonify({"ok": True, "email": email, "cpf": cpf or None})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.get("/api/admin/coordenadores-historico")
def coordenadores_historico():
    """Todos os coordenadores que já passaram por um município (o atual e os desativados), do mais novo para o mais antigo."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    try:
        municipio_id = int(request.args.get("municipio_id") or 0)
        if not municipio_id:
            return jsonify({"error": "municipio_id é obrigatório."}), 400
        db = get_client()
        atual = ((db.table("municipios_extra").select("responsavel_id").eq("municipio_id", municipio_id).limit(1).execute().data or [{}])[0]).get("responsavel_id")
        cads = db.table("coordenadores_cadastro").select("user_id, nome, email, cpf, telefone1, created_at").eq("municipio_id", municipio_id).order("created_at", desc=False).execute().data or []
        ids = [c["user_id"] for c in cads]
        ativos, assinados = {}, {}
        if ids:
            try:
                ativos = {p["id"]: p.get("ativo") is not False for p in db.table("perfis").select("id, ativo").in_("id", ids).execute().data or []}
            except Exception:  # noqa: BLE001 - coluna ativo ainda não criada
                ativos = {}
            try:
                for c in db.table("compromissos").select("coordenador_id, assinado_em").in_("coordenador_id", ids).execute().data or []:
                    if c.get("assinado_em"):
                        assinados[c["coordenador_id"]] = c["assinado_em"]
            except Exception:  # noqa: BLE001
                pass
        saida = []
        for i, c in enumerate(cads):
            proximo = cads[i + 1] if i + 1 < len(cads) else None
            e_atual = str(c["user_id"]) == str(atual)
            saida.append({
                "user_id": c["user_id"], "nome": c.get("nome"), "email": c.get("email"), "cpf": c.get("cpf"), "telefone1": c.get("telefone1"),
                "desde": c.get("created_at"),
                # o dia da troca é o dia em que o coordenador seguinte foi cadastrado
                "ate": None if e_atual else (proximo or {}).get("created_at"),
                "atual": e_atual, "ativo": ativos.get(c["user_id"], True),
                "compromisso_em": assinados.get(c["user_id"]),
            })
        saida.reverse()
        return jsonify(saida)
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.get("/api/admin/relatorio-participantes")
def relatorio_participantes():
    """Relatório: municípios e as escolas que participam (as do termo de adesão aprovado), com o que cada uma já enviou."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    try:
        db = get_client()
        ciclo_id = _ciclo_ativo_id(db)
        consulta = db.table("adesoes").select("id, municipio_id, status, coordenador_id, aprovada_em, ciclo_id")
        if ciclo_id:
            consulta = consulta.eq("ciclo_id", ciclo_id)
        ades = consulta.execute().data or []
        # um município pode ter mais de uma ficha: vale a mais avançada
        ordem = {"aprovada": 3, "enviada": 2, "rascunho": 1}
        por_mun = {}
        for a in ades:
            atual = por_mun.get(a["municipio_id"])
            if not atual or ordem.get(a["status"], 0) > ordem.get(atual["status"], 0):
                por_mun[a["municipio_id"]] = a
        vinc = {}
        numeros = {}  # escola_id -> professores e matrículas do Infantil 3, 4 e 5 (da ficha de adesão)
        ids_ades = [a["id"] for a in por_mun.values()]
        if ids_ades:
            for v in fetch_all(lambda: db.table("adesao_escolas").select("adesao_id, escola_id, quantidade_professores, matricula_infantil_3, matricula_infantil_4, matricula_infantil_5").in_("adesao_id", ids_ades).order("escola_id")):
                vinc.setdefault(v["adesao_id"], []).append(v["escola_id"])
                numeros[v["escola_id"]] = {k: int(v.get(c) or 0) for k, c in (("professores", "quantidade_professores"), ("infantil_3", "matricula_infantil_3"), ("infantil_4", "matricula_infantil_4"), ("infantil_5", "matricula_infantil_5"))}
        todas_escolas = {eid for lst in vinc.values() for eid in lst}
        escolas = {e["id"]: e for e in _escolas_por_ids(db, todas_escolas, "id, nome")} if todas_escolas else {}
        # documentos enviados por escola (um envio pode valer para várias escolas)
        docs_por_escola = {}
        docs = fetch_all(lambda: db.table("documentos").select("escola_id, escolas_ids, ciclo_id").order("id"))
        for d in docs:
            if ciclo_id and d.get("ciclo_id") not in (ciclo_id, None):
                continue
            ids = set(d.get("escolas_ids") or [])
            if d.get("escola_id"):
                ids.add(d["escola_id"])
            for eid in ids:
                docs_por_escola[eid] = docs_por_escola.get(eid, 0) + 1
        municipios = db.table("municipios").select("id, nome").order("nome").execute().data or []
        coord = {}
        try:
            for c in db.table("municipios_extra").select("municipio_id, responsavel_nome").execute().data or []:
                coord[c["municipio_id"]] = c.get("responsavel_nome")
        except Exception:  # noqa: BLE001
            pass
        saida = []
        for m in municipios:
            a = por_mun.get(m["id"])
            if not a:
                continue
            lista = sorted(
                ({"id": eid, "nome": (escolas.get(eid) or {}).get("nome") or "—", "documentos": docs_por_escola.get(eid, 0), **numeros.get(eid, {"professores": 0, "infantil_3": 0, "infantil_4": 0, "infantil_5": 0})} for eid in vinc.get(a["id"], [])),
                key=lambda x: x["nome"],
            )
            saida.append({
                "municipio_id": m["id"], "municipio": m["nome"], "coordenador": coord.get(m["id"]),
                "adesao_status": a["status"], "aprovada_em": a.get("aprovada_em"), "escolas": lista,
            })
        return jsonify({"municipios": saida})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.get("/api/admin/coordenadores-desativados")
def coordenadores_desativados():
    """Coordenadores que perderam o acesso: desativados ou substituídos por outro no município."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    try:
        db = get_client()
        cads = db.table("coordenadores_cadastro").select("user_id, nome, email, cpf, telefone1, municipio_id, created_at").not_.is_("municipio_id", "null").execute().data or []
        atuais = {r["municipio_id"]: r.get("responsavel_id") for r in (db.table("municipios_extra").select("municipio_id, responsavel_id").execute().data or [])}
        ids = [c["user_id"] for c in cads]
        ativos = {}
        if ids:
            try:
                ativos = {p["id"]: p.get("ativo") is not False for p in db.table("perfis").select("id, ativo").in_("id", ids).execute().data or []}
            except Exception:  # noqa: BLE001
                ativos = {}
        nomes = {m["id"]: m["nome"] for m in (db.table("municipios").select("id, nome").execute().data or [])}
        saida = []
        for c in cads:
            ativo = ativos.get(c["user_id"], True)
            substituido = bool(atuais.get(c["municipio_id"])) and str(atuais.get(c["municipio_id"])) != str(c["user_id"])
            if ativo and not substituido:
                continue
            # data da troca = dia em que o coordenador seguinte do município foi cadastrado
            seguintes = sorted((x["created_at"] for x in cads if x["municipio_id"] == c["municipio_id"] and str(x["created_at"]) > str(c["created_at"])), key=str)
            saida.append({**c, "municipio_nome": nomes.get(c["municipio_id"]), "ativo": ativo, "substituido": substituido, "desativado_em": seguintes[0] if (substituido and seguintes) else None})
        saida.sort(key=lambda x: (x.get("municipio_nome") or ""))
        return jsonify(saida)
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.post("/api/admin/compromisso/enviar")
def enviar_termo_compromisso():
    """O administrador manda (de novo) o e-mail para o coordenador entrar e assinar o Termo de Compromisso."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    body = request.get_json(force=True, silent=True) or {}
    alvo = str(body.get("user_id") or "")
    if not alvo:
        return jsonify({"error": "Escolha um coordenador."}), 400
    try:
        db = get_client()
        cad = (db.table("coordenadores_cadastro").select("nome, email, municipio_id").eq("user_id", alvo).limit(1).execute().data or [None])[0]
        if not cad:
            return jsonify({"error": "Coordenador não encontrado."}), 404
        if not _email_valido(cad.get("email")):
            return jsonify({"error": "Este coordenador está sem e-mail válido. Corrija em Editar dados."}), 400
        ciclo_id = _ciclo_ativo_id(db)
        if ciclo_id:
            linha = _linha_compromisso(db, ciclo_id, alvo)
            if linha and linha.get("assinado_em"):
                return jsonify({"error": "Este coordenador já assinou o termo de compromisso."}), 409
        nome_mun = ""
        if cad.get("municipio_id"):
            nome_mun = (db.table("municipios").select("nome").eq("id", cad["municipio_id"]).limit(1).execute().data or [{}])[0].get("nome") or ""
        assunto, texto, html = montar_convite_compromisso(
            cad.get("nome") or "coordenador(a)", nome_mun, cad["email"], f"{_link_base()}/compromisso",
            getattr(user, "email", None) or "A administração do projeto")
        try:
            enviar_email(cad["email"], assunto, texto, html)
        except Exception as e_mail:  # noqa: BLE001
            print(f"[compromisso] falha ao enviar o termo para {cad['email']}: {e_mail!r}", flush=True)
            return jsonify({"error": "Não consegui enviar o e-mail. " + _motivo_falha_email(e_mail)}), 502
        return jsonify({"ok": True, "email": cad["email"]})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.post("/api/admin/coordenadores/ativo")
def coordenador_ativar_desativar():
    """Liga ou desliga o acesso de um coordenador ou apoiador (nada é apagado: cadastro, termos e documentos continuam guardados)."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    body = request.get_json(force=True, silent=True) or {}
    alvo = str(body.get("user_id") or "")
    ativo = body.get("ativo") is True
    if not alvo or alvo == str(getattr(user, "id", "")):
        return jsonify({"error": "Escolha um coordenador (você não pode desativar o seu próprio acesso)."}), 400
    try:
        db = get_client()
        perfil = (db.table("perfis").select("id, role").eq("id", alvo).limit(1).execute().data or [None])[0]
        papel = (perfil or {}).get("role")
        if papel != "municipio" and papel not in PAPEIS_APOIADOR:
            return jsonify({"error": "Só é possível ativar ou desativar coordenadores e apoiadores."}), 400
        if ativo and papel in PAPEIS_APOIADOR:  # não pode voltar se o município já passou para outro
            meus = [l["municipio_id"] for l in (db.table("perfil_municipios").select("municipio_id").eq("perfil_id", alvo).execute().data or [])]
            inativos = _ids_inativos(db)
            colegas = [p["id"] for p in (db.table("perfis").select("id").eq("role", papel).execute().data or [])
                       if p["id"] != alvo and p["id"] not in inativos]
            if meus and colegas and db.table("perfil_municipios").select("municipio_id").in_("perfil_id", colegas).in_("municipio_id", meus).limit(1).execute().data:
                return jsonify({"error": f"Os municípios desta pessoa já estão com outro {ROTULO_PAPEL_APOIADOR[papel]}. Tire-os de um dos dois antes de reativar."}), 400
        quem = "coordenador" if papel == "municipio" else "apoiador"
        try:
            db.table("perfis").update({"ativo": ativo}).eq("id", alvo).execute()
        except Exception as e_col:  # noqa: BLE001
            if "ativo" in str(e_col).lower():
                return jsonify({"error": "Falta rodar sql/migration_termo_compromisso.sql no Supabase (coluna ativo)."}), 500
            raise
        try:  # bloqueia/libera também o login no Supabase
            db.auth.admin.update_user_by_id(alvo, {"ban_duration": "none" if ativo else "876000h"})
        except Exception as e_ban:  # noqa: BLE001
            print(f"[ativo] não consegui {'liberar' if ativo else 'bloquear'} o login de {alvo}: {e_ban}")
        registrar_auditoria(user, f"Ativou acesso de {quem}" if ativo else f"Desativou acesso de {quem}", "usuario", alvo)
        limpar_caches_perfil()
        _municipios_cache.clear()
        return jsonify({"ok": True, "ativo": ativo})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.get("/api/admin/coordenadores-cadastros")
def listar_coordenadores_cadastrados():
    """Coordenadores que se cadastraram sozinhos em /adesao e ainda NÃO foram liberados.

    Aparecem na tela Coordenadores (aba "Aguardando"). Saem daqui quando o admin aprova
    a adesão deles (aí viram o Coordenador Geral do município). Traz a situação da ficha
    no ciclo ativo: sem ficha, rascunho ou enviada (com o id para abrir o termo).
    """
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    try:
        db = get_client()
        cadastros = fetch_all(lambda: db.table("coordenadores_cadastro").select("*").order("created_at", desc=True).order("user_id"))
        liberados = {
            r["responsavel_id"]
            for r in (db.table("municipios_extra").select("responsavel_id").execute().data or [])
            if r.get("responsavel_id")
        }
        edicao = _ciclo_ativo_id(db)
        if edicao:  # só continua liberado quem tem adesão validada pelo administrador na edição ativa
            validados = {a["coordenador_id"] for a in fetch_all(lambda: db.table("adesoes").select("id, coordenador_id").eq("status", "aprovada").eq("ciclo_id", edicao).order("id"))}
            liberados &= validados
        liberados |= _coordenadores_de_outra_edicao(db)  # só o cadastro: não estão esperando liberação
        cadastros = [c for c in cadastros if c["user_id"] not in liberados]
        # quem está desativado não espera liberação: aparece na aba "Desativados"
        try:
            inativos = {p["id"] for p in (db.table("perfis").select("id").eq("ativo", False).execute().data or [])}
            cadastros = [c for c in cadastros if c["user_id"] not in inativos]
        except Exception:  # noqa: BLE001 - coluna ativo ainda não criada
            pass

        ids_mun = list({c["municipio_id"] for c in cadastros if c.get("municipio_id")})
        nomes_mun = {}
        if ids_mun:
            nomes_mun = {m["id"]: m["nome"] for m in db.table("municipios").select("id, nome").in_("id", ids_mun).execute().data or []}

        adesoes = {}
        ciclo_id = _ciclo_ativo_id(db)
        if ciclo_id and cadastros:
            linhas = db.table("adesoes").select("id, coordenador_id, status, enviada_em").eq("ciclo_id", ciclo_id).in_("coordenador_id", [c["user_id"] for c in cadastros]).execute().data or []
            adesoes = {l["coordenador_id"]: l for l in linhas}

        return jsonify([
            {
                "user_id": c["user_id"],
                "nome": c.get("nome"),
                "email": c.get("email"),
                "cpf": c.get("cpf"),
                "telefone1": c.get("telefone1"),
                "telefone2": c.get("telefone2"),
                "municipio_id": c.get("municipio_id"),
                "municipio_nome": nomes_mun.get(c.get("municipio_id")),
                "cadastrado_em": c.get("created_at"),
                "adesao_id": (adesoes.get(c["user_id"]) or {}).get("id"),
                "adesao_status": (adesoes.get(c["user_id"]) or {}).get("status") or "sem_ficha",
                "adesao_enviada_em": (adesoes.get(c["user_id"]) or {}).get("enviada_em"),
            }
            for c in cadastros
        ])
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.post("/api/admin/adesoes/aprovar")
def aprovar_adesao():
    """Aprova: liga o coordenador ao município e coloca as escolas escolhidas no programa do ciclo."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    body = request.get_json(force=True, silent=True) or {}
    try:
        db = get_client()
        linhas = db.table("adesoes").select("*").eq("id", body.get("id")).limit(1).execute().data or []
        if not linhas:
            return jsonify({"error": "Adesão não encontrada."}), 404
        adesao = linhas[0]
        if adesao["status"] not in ("enviada", "aprovada"):
            return jsonify({"error": "Só dá para aprovar uma adesão que já foi enviada."}), 400
        if not adesao.get("municipio_id"):
            return jsonify({"error": "A adesão está sem município."}), 400

        extra = db.table("municipios_extra").select("responsavel_id, responsavel_nome").eq("municipio_id", adesao["municipio_id"]).limit(1).execute().data or []
        atual = extra[0].get("responsavel_id") if extra else None
        if atual and atual != adesao["coordenador_id"] and atual not in _coordenadores_de_outra_edicao(db):
            return jsonify({"error": f"Este município já tem outro coordenador ({extra[0].get('responsavel_nome') or 'sem nome'}). Remova-o em Coordenadores antes de aprovar."}), 409

        itens = db.table("adesao_escolas").select("escola_id").eq("adesao_id", adesao["id"]).execute().data or []
        for i in range(0, len(itens), 100):
            db.table("escolas_ciclos").upsert(
                [{"escola_id": x["escola_id"], "ciclo_id": adesao["ciclo_id"]} for x in itens[i:i + 100]],
                on_conflict="escola_id,ciclo_id", ignore_duplicates=True,
            ).execute()

        cad = db.table("coordenadores_cadastro").select("nome, email").eq("user_id", adesao["coordenador_id"]).limit(1).execute().data or []
        cad = cad[0] if cad else {}
        db.table("perfis").update({"municipio_id": adesao["municipio_id"]}).eq("id", adesao["coordenador_id"]).execute()
        db.table("municipios_extra").upsert(
            {"municipio_id": adesao["municipio_id"], "responsavel_id": adesao["coordenador_id"],
             "responsavel_nome": cad.get("nome"), "responsavel_email": cad.get("email")},
            on_conflict="municipio_id",
        ).execute()
        db.table("adesoes").update({
            "status": "aprovada", "aprovada_em": datetime.now(timezone.utc).isoformat(),
            "aprovada_por": getattr(user, "id", None), "observacao_admin": None,
        }).eq("id", adesao["id"]).execute()
        try:
            garantir_pasta_municipio(db, adesao["municipio_id"])
        except Exception as drive_error:  # noqa: BLE001
            print(f"[drive] Não consegui criar a pasta do município {adesao['municipio_id']}: {drive_error}")

        limpar_caches_perfil()
        _CACHE_GERAL.pop("cadastro_municipios", None)
        _CACHE_ESCOLAS.clear()
        _CACHE_GERAL.clear()
        return jsonify({"ok": True, "escolas_no_programa": len(itens)})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.post("/api/admin/adesoes/devolver")
def devolver_adesao():
    """Devolve para o coordenador corrigir (volta a rascunho, com um recado)."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    body = request.get_json(force=True, silent=True) or {}
    try:
        db = get_client()
        linhas = db.table("adesoes").select("id, status").eq("id", body.get("id")).limit(1).execute().data or []
        if not linhas:
            return jsonify({"error": "Adesão não encontrada."}), 404
        if linhas[0]["status"] != "enviada":
            return jsonify({"error": "Só dá para devolver uma adesão que está aguardando aprovação."}), 400
        recado = _texto(body.get("observacao"), 500)
        if not recado:
            return jsonify({"error": "Escreva o que o coordenador precisa corrigir."}), 400
        db.table("adesoes").update({
            "status": "rascunho", "observacao_admin": recado,
        }).eq("id", linhas[0]["id"]).execute()
        _CACHE_GERAL.pop("cadastro_municipios", None)  # o município volta a ficar disponível
        return jsonify({"ok": True})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500



def _aquecer_escolas():
    """Busca a lista completa de escolas logo ao ligar o servidor (visão do administrador)."""
    try:
        db = get_client()

        def build_query(com_total=False):
            q = db.table("escolas").select(COLUNAS_ESCOLA, count="exact") if com_total else db.table("escolas").select(COLUNAS_ESCOLA)
            return q.eq("tipo", TIPO_ESCOLA_PAINEL).order("nome").order("id")

        _CACHE_ESCOLAS["|todos"] = (time.time(), fetch_all_paralelo(build_query))
        print(f"[escolas] lista pronta em memória ({len(_CACHE_ESCOLAS['|todos'][1])} escolas)")
    except Exception as erro:  # noqa: BLE001
        print(f"[escolas] não deu para aquecer o cache: {erro}")


# ------------------------------------------------------------
# CANAL DE COMUNICAÇÃO
# O administrador envia comunicados (avisos) para um ou mais públicos:
#   - Coordenadores e equipe de apoio: recebem DENTRO do sistema (têm login, com "Novo" e controle de leitura)
#     e TAMBÉM por e-mail;
#   - Secretários de educação: NÃO têm login (são contatos da ficha de adesão), então recebem SÓ por e-mail.
# Tabelas em sql/migration_comunicados.sql. Só o servidor acessa essas tabelas:
# aqui conferimos o perfil de quem está logado antes de qualquer coisa.
# ------------------------------------------------------------
_COLUNA_DO_PAPEL = {  # que "caixinha" do comunicado cada perfil precisa ter para enxergá-lo no sistema
    "municipio": "para_coordenadores",
    "apoiador_visitas": "para_apoiadores",
    "apoiador_relatorios": "para_apoiadores",
}
_UUID_RE = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")
_EMAIL_COMUNICADO_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_COLUNAS_COMUNICADO = (
    "id, titulo, mensagem, link, para_coordenadores, para_apoiadores, para_secretarios, "
    "fixado, criado_por_nome, criado_em, atualizado_em"
)
_LOTE_EMAILS = 8  # e-mails por chamada: o servidor da Vercel tem limite de 60 s; a tela chama de novo até acabar
_ROTULO_TIPO_EMAIL = {"coordenador": "Coordenador(a)", "apoiador": "Apoiador(a)", "secretario": "Secretário(a) de Educação"}


def _alcance(role):
    """(eh_admin, coluna). `coluna` = o que o comunicado precisa ter marcado para este perfil ver; None = não recebe nada."""
    if role == "admin":
        return True, None
    return False, _COLUNA_DO_PAPEL.get(role)


def _edicao_dos_comunicados(db):
    """Edição ativa, se os comunicados já são separados por edição (sql/migration_comunicados_edicao.sql)."""
    try:
        db.table("comunicados").select("ciclo_id").limit(1).execute()
    except Exception:  # noqa: BLE001 - coluna ainda não criada: mostra todos, como antes
        return None
    return _ciclo_ativo_id(db)


def _comunicados_visiveis(db, role, colunas, limite=100, usuario_id=None):
    """Comunicados que este perfil enxerga. Se o comunicado tem `destinatarios_ids` (pessoas escolhidas),
    só essas pessoas o veem; sem a lista, vale o grupo inteiro."""
    eh_admin, coluna = _alcance(role)
    if not eh_admin and not coluna:
        return []

    edicao = _edicao_dos_comunicados(db)

    def _buscar(cols):
        consulta = db.table("comunicados").select(cols).eq("arquivado", False)
        if edicao:  # comunicado de outra edição não aparece na atual
            consulta = consulta.eq("ciclo_id", edicao)
        if coluna:
            consulta = consulta.eq(coluna, True)
        return consulta.order("fixado", desc=True).order("criado_em", desc=True).limit(limite).execute().data or []

    try:
        itens = _buscar(colunas + ", destinatarios_ids, anexo_nome")
    except Exception:  # coluna ainda não criada no banco (veja sql/migration_comunicados_anexo.sql)
        try:
            itens = _buscar(colunas + ", destinatarios_ids")
        except Exception:  # coluna ainda não criada no banco (veja sql/migration_comunicados_destinatarios.sql)
            return _buscar(colunas)
    if eh_admin:
        return itens
    visiveis = []
    for i in itens:
        escolhidos = i.pop("destinatarios_ids", None)
        if escolhidos and str(usuario_id) not in {str(x) for x in escolhidos}:
            continue
        visiveis.append(i)
    return visiveis


def _ids_lidos(db, usuario_id, ids):
    if not ids or not usuario_id:
        return set()
    linhas = (
        db.table("comunicados_leituras").select("comunicado_id")
        .eq("usuario_id", usuario_id).in_("comunicado_id", ids).execute().data or []
    )
    return {r["comunicado_id"] for r in linhas}


def _contar_perfis(db, roles):
    resposta = db.table("perfis").select("id", count="exact").in_("role", list(roles)).limit(1).execute()
    return int(resposta.count or 0)


def _roles_do_comunicado(c):
    """Perfis que recebem o comunicado DENTRO do sistema (secretários recebem só por e-mail)."""
    roles = []
    if c.get("para_coordenadores"):
        roles.append("municipio")
    if c.get("para_apoiadores"):
        roles.extend(PAPEIS_APOIADOR)
    return roles


# ---- Anexo do comunicado: o arquivo fica no Drive (pasta "Anexos dos Comunicados"); no banco só nome, tipo e id ----
PASTA_ANEXOS_COMUNICADOS = "Anexos dos Comunicados"
_ANEXO_MAX_BYTES = 3 * 1024 * 1024  # a Vercel aceita ~4,5 MB por envio e o arquivo viaja em base64 (+33%)
_ANEXO_TIPOS = {
    "pdf": "application/pdf", "jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png",
    "doc": "application/msword", "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "xls": "application/vnd.ms-excel", "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "ppt": "application/vnd.ms-powerpoint", "pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
}


def _ler_anexo_comunicado(body):
    """Devolve (anexo, None), (None, None) quando não veio anexo, ou (None, mensagem de erro). anexo = (nome, bytes, mime)."""
    bruto = body.get("anexo")
    if not bruto:
        return None, None
    import base64
    nome = re.sub(r"[^\w .()\-]", "_", str((bruto or {}).get("nome") or "anexo"))[:120].strip() or "anexo"
    ext = nome.rsplit(".", 1)[-1].lower() if "." in nome else ""
    if ext not in _ANEXO_TIPOS:
        return None, "Anexo não aceito. Use PDF, imagem (JPG/PNG), Word, Excel ou PowerPoint."
    dados = str((bruto or {}).get("dados") or "")
    try:
        conteudo = base64.b64decode(dados.split(",", 1)[1] if dados.startswith("data:") else dados, validate=False)
    except Exception:  # noqa: BLE001
        return None, "Não consegui ler o anexo. Escolha o arquivo de novo."
    if not conteudo:
        return None, "O anexo está vazio."
    if len(conteudo) > _ANEXO_MAX_BYTES:
        return None, "O anexo é grande demais: o limite é 3 MB. Reduza o arquivo ou use o campo Link."
    return (nome, conteudo, _ANEXO_TIPOS[ext]), None


def _guardar_anexo_comunicado(anexo):
    nome, conteudo, mime = anexo
    service = get_drive_service()
    raiz = os.environ.get("DRIVE_ROOT_FOLDER_ID")
    if not raiz:
        raise RuntimeError("DRIVE_ROOT_FOLDER_ID não está configurado no .env.")
    pasta = get_or_create_subfolder(service, raiz, PASTA_ANEXOS_COMUNICADOS)
    return upload_arquivo_privado(service, pasta, nome, conteudo, mime)


def _apagar_anexo_comunicado(drive_id):
    if not drive_id:
        return
    try:
        apagar_arquivo(get_drive_service(), drive_id)
    except Exception as e:  # noqa: BLE001
        print(f"[comunicado] não consegui apagar o anexo {drive_id} do Drive: {e}")


def _validar_comunicado(body):
    """Confere os campos enviados pelo administrador. Devolve (campos, None) ou (None, mensagem de erro)."""
    titulo = (body.get("titulo") or "").strip()
    mensagem = (body.get("mensagem") or "").strip()
    link = (body.get("link") or "").strip() or None
    para_coord = bool(body.get("para_coordenadores"))
    para_apoio = bool(body.get("para_apoiadores"))
    para_secr = bool(body.get("para_secretarios"))
    if not titulo:
        return None, "Escreva o título do comunicado."
    if len(titulo) > 150:
        return None, "O título pode ter no máximo 150 caracteres."
    if not mensagem:
        return None, "Escreva a mensagem do comunicado."
    if len(mensagem) > 5000:
        return None, "A mensagem pode ter no máximo 5000 caracteres."
    if not (para_coord or para_apoio or para_secr):
        return None, "Escolha para quem o comunicado será enviado (coordenadores, equipe de apoio, secretários ou mais de um)."
    if link and not re.match(r"^https?://\S+$", link):
        return None, "O link precisa começar com http:// ou https:// (ou deixe o campo vazio)."
    escolhidos = []
    for x in (body.get("destinatarios_ids") or [])[:500]:
        x = str(x)
        if _UUID_RE.match(x) and x not in escolhidos:
            escolhidos.append(x)
    if escolhidos and not (para_coord or para_apoio):
        return None, "Para escolher pessoas, marque Coordenadores e/ou Equipe de apoio."
    campos = {
        "titulo": titulo, "mensagem": mensagem, "link": link, "fixado": bool(body.get("fixado")),
        "para_coordenadores": para_coord, "para_apoiadores": para_apoio, "para_secretarios": para_secr,
    }
    if escolhidos:
        campos["destinatarios_ids"] = escolhidos
    return campos, None


def _emails_dos_usuarios(db, ids):
    """E-mail de login de cada usuário (id -> e-mail). Lê a lista do Supabase Auth em páginas, de uma vez só."""
    alvo = set(ids)
    achados = {}
    pagina = 1
    while alvo - set(achados) and pagina <= 20:
        usuarios = db.auth.admin.list_users(page=pagina, per_page=1000) or []
        for u in usuarios:
            email = (getattr(u, "email", None) or "").strip().lower()
            if u.id in alvo and email:
                achados[u.id] = email
        if len(usuarios) < 1000:
            break
        pagina += 1
    return achados


def _perfis_destinatarios(db, roles, tipo, so_ids=None):
    """Pessoas com login (coordenadores ou equipe de apoio) com e-mail válido. Devolve (lista, sem_email)."""
    pessoas = db.table("perfis").select("id, nome, role, municipio_id").in_("role", list(roles)).limit(1000).execute().data or []
    if so_ids:
        pessoas = [p for p in pessoas if str(p["id"]) in so_ids]
    emails = _emails_dos_usuarios(db, [p["id"] for p in pessoas])
    lista, sem_email = [], 0
    for p in pessoas:
        email = emails.get(p["id"])
        if not email or not _EMAIL_COMUNICADO_RE.match(email):
            sem_email += 1
            continue
        lista.append({
            "tipo": tipo, "usuario_id": p["id"], "municipio_id": p.get("municipio_id"),
            "nome": (p.get("nome") or "").strip() or _ROTULO_TIPO_EMAIL[tipo], "email": email,
        })
    return lista, sem_email


def _secretarios_destinatarios(db):
    """Secretários(as) de educação com e-mail válido na ficha de adesão (enviada ou aprovada) da edição ativa.
    Devolve (lista, sem_email). Um mesmo e-mail só aparece uma vez."""
    ciclo_id = _ciclo_ativo_ou_recente()
    if not ciclo_id:
        return [], 0
    adesoes = (
        db.table("adesoes").select("municipio_id, secretario_nome, secretaria_email, status")
        .eq("ciclo_id", ciclo_id).in_("status", ["enviada", "aprovada"]).limit(1000).execute().data or []
    )
    vistos, lista, sem_email = set(), [], 0
    for a in adesoes:
        email = (a.get("secretaria_email") or "").strip().lower()
        if not _EMAIL_COMUNICADO_RE.match(email):
            sem_email += 1
            continue
        if email in vistos:
            continue
        vistos.add(email)
        lista.append({
            "tipo": "secretario", "usuario_id": None, "municipio_id": a.get("municipio_id"),
            "nome": (a.get("secretario_nome") or "").strip() or _ROTULO_TIPO_EMAIL["secretario"], "email": email,
        })
    return lista, sem_email


def _destinatarios_email(db, para_coordenadores, para_apoiadores, para_secretarios, so_ids=None):
    """Todos que devem receber o e-mail, sem repetir endereço. Devolve (lista, resumo_por_tipo)."""
    grupos = []
    if para_coordenadores:
        grupos.append(("coordenador",) + _perfis_destinatarios(db, ["municipio"], "coordenador", so_ids))
    if para_apoiadores:
        grupos.append(("apoiador",) + _perfis_destinatarios(db, PAPEIS_APOIADOR, "apoiador", so_ids))
    if para_secretarios:
        grupos.append(("secretario",) + _secretarios_destinatarios(db))
    vistos, lista = set(), []
    resumo = {}
    for tipo, pessoas, sem_email in grupos:
        unicos = 0
        for d in pessoas:
            if d["email"] in vistos:
                continue
            vistos.add(d["email"])
            lista.append(d)
            unicos += 1
        resumo[tipo] = {"com_email": unicos, "sem_email": sem_email}
    return lista, resumo


def _resumo_envios(linhas):
    contagem = {"pendente": 0, "enviado": 0, "erro": 0}
    for r in linhas:
        contagem[r["status"]] = contagem.get(r["status"], 0) + 1
    return {"total": sum(contagem.values()), "enviados": contagem["enviado"], "erros": contagem["erro"], "pendentes": contagem["pendente"]}


@app.get("/api/comunicados")
def listar_comunicados():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, _ = auth
    try:
        role = carregar_perfil(user).get("role")
        eh_admin, _coluna = _alcance(role)
        db = get_client()
        itens = _comunicados_visiveis(db, role, _COLUNAS_COMUNICADO, usuario_id=getattr(user, "id", None))
        ids = [i["id"] for i in itens]
        if eh_admin:
            n_coord = _contar_perfis(db, ["municipio"])
            n_apoio = _contar_perfis(db, PAPEIS_APOIADOR)
            lidos, envios = {}, {}
            if ids:
                linhas = db.table("comunicados_leituras_contagem").select("comunicado_id, lidos").in_("comunicado_id", ids).execute().data or []
                lidos = {r["comunicado_id"]: r["lidos"] for r in linhas}
                for r in db.table("comunicados_envios_contagem").select("comunicado_id, status, qtd").in_("comunicado_id", ids).execute().data or []:
                    envios.setdefault(r["comunicado_id"], []).extend([{"status": r["status"]}] * int(r["qtd"]))
            for i in itens:
                if i.get("destinatarios_ids"):
                    i["destinatarios"] = len(i["destinatarios_ids"])
                else:
                    i["destinatarios"] = (n_coord if i["para_coordenadores"] else 0) + (n_apoio if i["para_apoiadores"] else 0)
                i["lidos"] = lidos.get(i["id"], 0)
                i["emails"] = _resumo_envios(envios.get(i["id"], []))
            nao_lidos = 0
        else:
            ja_lidos = _ids_lidos(db, getattr(user, "id", None), ids)
            for i in itens:
                i["lido"] = i["id"] in ja_lidos
            nao_lidos = sum(1 for i in itens if not i["lido"])
        return jsonify({"comunicados": itens, "pode_enviar": eh_admin, "nao_lidos": nao_lidos})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.get("/api/comunicados/nao-lidos")
def contar_comunicados_nao_lidos():
    """Só o número, para a bolinha no menu (chamada leve, feita de minuto em minuto)."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, _ = auth
    try:
        role = carregar_perfil(user).get("role")
        eh_admin, coluna = _alcance(role)
        if eh_admin or not coluna:  # administrador ou perfil sem acesso: nada a ler
            return jsonify({"nao_lidos": 0})
        db = get_client()
        visiveis = [r["id"] for r in _comunicados_visiveis(db, role, "id", usuario_id=getattr(user, "id", None))]
        ja_lidos = _ids_lidos(db, getattr(user, "id", None), visiveis)
        return jsonify({"nao_lidos": sum(1 for i in visiveis if i not in ja_lidos)})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.post("/api/comunicados")
def criar_comunicado():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores podem enviar comunicados."}), 403
    corpo = request.get_json(force=True, silent=True) or {}
    campos, erro = _validar_comunicado(corpo)
    if erro:
        return jsonify({"error": erro}), 400
    anexo, erro_anexo = _ler_anexo_comunicado(corpo)
    if erro_anexo:
        return jsonify({"error": erro_anexo}), 400
    drive_id = None
    try:
        edicao = _edicao_dos_comunicados(get_client())
        if edicao:
            campos["ciclo_id"] = edicao
        campos["criado_por"] = getattr(user, "id", None)
        campos["criado_por_nome"] = carregar_perfil(user).get("nome") or getattr(user, "email", None)
        if anexo:
            drive_id = _guardar_anexo_comunicado(anexo)
            campos.update({"anexo_nome": anexo[0], "anexo_mime": anexo[2], "anexo_drive_id": drive_id})
        salvo = get_client().table("comunicados").insert(campos).execute().data or []
        return jsonify(salvo[0] if salvo else {}), 201
    except Exception as e:
        _apagar_anexo_comunicado(drive_id)
        if anexo and "anexo_" in str(e):
            return jsonify({"error": "Falta criar as colunas do anexo no banco: rode sql/migration_comunicados_anexo.sql no SQL Editor do Supabase."}), 500
        return jsonify({"error": str(e)}), 500


@app.put("/api/comunicados")
def editar_comunicado():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores podem editar comunicados."}), 403
    body = request.get_json(force=True, silent=True) or {}
    cid = str(body.get("id") or "")
    if not _UUID_RE.match(cid):
        return jsonify({"error": "Comunicado inválido."}), 400
    campos, erro = _validar_comunicado(body)
    if erro:
        return jsonify({"error": erro}), 400
    anexo, erro_anexo = _ler_anexo_comunicado(body)
    if erro_anexo:
        return jsonify({"error": erro_anexo}), 400
    novo_drive_id, antigo_drive_id = None, None
    try:
        campos["atualizado_em"] = datetime.now(timezone.utc).isoformat()
        db = get_client()
        if anexo or body.get("remover_anexo") is True:
            try:
                antigo_drive_id = ((db.table("comunicados").select("anexo_drive_id").eq("id", cid).limit(1).execute().data or [{}])[0]).get("anexo_drive_id")
            except Exception:  # noqa: BLE001 - coluna ainda não criada
                antigo_drive_id = None
            if anexo:
                novo_drive_id = _guardar_anexo_comunicado(anexo)
                campos.update({"anexo_nome": anexo[0], "anexo_mime": anexo[2], "anexo_drive_id": novo_drive_id})
            else:
                campos.update({"anexo_nome": None, "anexo_mime": None, "anexo_drive_id": None})
        salvo = db.table("comunicados").update(campos).eq("id", cid).execute().data or []
        if not salvo:
            _apagar_anexo_comunicado(novo_drive_id)
            return jsonify({"error": "Comunicado não encontrado."}), 404
        if antigo_drive_id and antigo_drive_id != novo_drive_id:
            _apagar_anexo_comunicado(antigo_drive_id)
        if "destinatarios_ids" not in campos:  # voltou a "todos do grupo": apaga a lista antiga (se a coluna existir)
            try:
                db.table("comunicados").update({"destinatarios_ids": None}).eq("id", cid).execute()
            except Exception:
                pass
        return jsonify(salvo[0])
    except Exception as e:
        _apagar_anexo_comunicado(novo_drive_id)
        if (anexo or body.get("remover_anexo")) and "anexo_" in str(e):
            return jsonify({"error": "Falta criar as colunas do anexo no banco: rode sql/migration_comunicados_anexo.sql no SQL Editor do Supabase."}), 500
        return jsonify({"error": str(e)}), 500


@app.get("/api/comunicados/anexo")
def baixar_anexo_comunicado():
    """Baixa o anexo: o administrador, ou quem enxerga o comunicado dentro do sistema."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    cid = request.args.get("id") or ""
    if not _UUID_RE.match(cid):
        return jsonify({"error": "Comunicado inválido."}), 400
    try:
        db = get_client()
        role = carregar_perfil(user).get("role")
        if cid not in {r["id"] for r in _comunicados_visiveis(db, role, "id", limite=500, usuario_id=getattr(user, "id", None))}:
            return jsonify({"error": "Sem permissão."}), 403
        achado = db.table("comunicados").select("anexo_nome, anexo_mime, anexo_drive_id").eq("id", cid).limit(1).execute().data or []
        if not achado or not achado[0].get("anexo_drive_id"):
            return jsonify({"error": "Este comunicado não tem anexo."}), 404
        a = achado[0]
        conteudo = baixar_arquivo(get_drive_service(), a["anexo_drive_id"])
        nome = a.get("anexo_nome") or "anexo"
        return Response(conteudo, mimetype=a.get("anexo_mime") or "application/octet-stream",
                        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{urllib.parse.quote(nome)}", "Cache-Control": "private, max-age=300"})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.delete("/api/comunicados")
def excluir_comunicado():
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores podem excluir comunicados."}), 403
    cid = request.args.get("id") or ""
    if not _UUID_RE.match(cid):
        return jsonify({"error": "Comunicado inválido."}), 400
    try:
        db = get_client()
        try:
            drive_id = ((db.table("comunicados").select("anexo_drive_id").eq("id", cid).limit(1).execute().data or [{}])[0]).get("anexo_drive_id")
        except Exception:  # noqa: BLE001 - coluna ainda não criada
            drive_id = None
        db.table("comunicados").delete().eq("id", cid).execute()
        _apagar_anexo_comunicado(drive_id)
        registrar_auditoria(user, "Excluiu comunicado", "comunicado", cid)
        return jsonify({"ok": True})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.post("/api/comunicados/lido")
def marcar_comunicados_lidos():
    """Quem recebe marca como lido (a página faz isso sozinha ao abrir). O administrador não é destinatário."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, _ = auth
    usuario_id = getattr(user, "id", None)
    try:
        eh_admin, coluna = _alcance(carregar_perfil(user).get("role"))
        body = request.get_json(force=True, silent=True) or {}
        ids = [str(i) for i in (body.get("ids") or []) if _UUID_RE.match(str(i))][:100]
        if eh_admin or not coluna or not ids or not usuario_id:
            return jsonify({"marcados": 0})
        db = get_client()
        validos = [
            r["id"] for r in _comunicados_visiveis(db, carregar_perfil(user).get("role"), "id", limite=500, usuario_id=usuario_id)
            if r["id"] in ids
        ]
        if validos:
            db.table("comunicados_leituras").upsert(
                [{"comunicado_id": i, "usuario_id": usuario_id} for i in validos],
                on_conflict="comunicado_id,usuario_id", ignore_duplicates=True,
            ).execute()
        return jsonify({"marcados": len(validos)})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.get("/api/comunicados/leituras")
def leituras_do_comunicado():
    """Administrador: quem já leu / ainda não leu (dentro do sistema) e como foi o envio dos e-mails."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    cid = request.args.get("id") or ""
    if not _UUID_RE.match(cid):
        return jsonify({"error": "Comunicado inválido."}), 400
    try:
        db = get_client()
        achado = db.table("comunicados").select("id, para_coordenadores, para_apoiadores, para_secretarios, destinatarios_ids").eq("id", cid).limit(1).execute().data or []
        if not achado:
            return jsonify({"error": "Comunicado não encontrado."}), 404
        roles = _roles_do_comunicado(achado[0])
        pessoas = db.table("perfis").select("id, nome, role, municipio_id").in_("role", roles).limit(1000).execute().data or [] if roles else []
        escolhidos = {str(x) for x in (achado[0].get("destinatarios_ids") or [])}
        if escolhidos:
            pessoas = [p for p in pessoas if str(p["id"]) in escolhidos]
        lidas = {
            r["usuario_id"]: r["lido_em"] for r in (
                db.table("comunicados_leituras").select("usuario_id, lido_em").eq("comunicado_id", cid).limit(1000).execute().data or []
            )
        }
        envios = db.table("comunicados_envios").select("tipo, municipio_id, nome, email, status, erro, enviado_em").eq("comunicado_id", cid).limit(1000).execute().data or []
        ids_mun = sorted({p["municipio_id"] for p in pessoas + envios if p.get("municipio_id") is not None})
        nomes_mun = {}
        if ids_mun:
            nomes_mun = {m["id"]: m["nome"] for m in (db.table("municipios").select("id, nome").in_("id", ids_mun).limit(1000).execute().data or [])}
        lista = [
            {
                "nome": p.get("nome") or "(sem nome)",
                "role": p.get("role"),
                "municipio": nomes_mun.get(p.get("municipio_id")),
                "lido": p["id"] in lidas,
                "lido_em": lidas.get(p["id"]),
            }
            for p in pessoas
        ]
        lista.sort(key=lambda x: (x["lido"], (x["nome"] or "").lower()))  # quem ainda NÃO leu aparece primeiro
        ordem = {"erro": 0, "pendente": 1, "enviado": 2}
        emails = sorted(
            [
                {"tipo": e.get("tipo"), "nome": e.get("nome"), "municipio": nomes_mun.get(e.get("municipio_id")), "email": e.get("email"),
                 "status": e.get("status"), "erro": e.get("erro"), "enviado_em": e.get("enviado_em")}
                for e in envios
            ],
            key=lambda x: (ordem.get(x["status"], 9), (x["nome"] or "").lower()),  # falhas primeiro
        )
        return jsonify({"pessoas": lista, "lidos": sum(1 for x in lista if x["lido"]), "total": len(lista), "emails": emails})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.get("/api/comunicados/contagem-email")
def contar_destinatarios_email():
    """Administrador: quantas pessoas de cada público têm e-mail (e se o envio de e-mail está configurado)."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    try:
        db = get_client()
        _lista, resumo = _destinatarios_email(db, True, True, True)
        saida = {"coordenadores": resumo["coordenador"], "apoiadores": resumo["apoiador"], "secretarios": resumo["secretario"]}
        saida["email_configurado"] = email_configurado()
        return jsonify(saida)
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.get("/api/comunicados/pessoas")
def pessoas_para_comunicado():
    """Administrador: coordenadores e equipe de apoio (com login), para escolher quem recebe um comunicado."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores."}), 403
    try:
        db = get_client()
        pessoas = db.table("perfis").select("id, nome, role, municipio_id").in_("role", ["municipio", *PAPEIS_APOIADOR]).limit(1000).execute().data or []
        emails = _emails_dos_usuarios(db, [p["id"] for p in pessoas])
        ids_mun = sorted({p["municipio_id"] for p in pessoas if p.get("municipio_id") is not None})
        nomes_mun = {}
        if ids_mun:
            nomes_mun = {m["id"]: m["nome"] for m in (db.table("municipios").select("id, nome").in_("id", ids_mun).limit(1000).execute().data or [])}
        lista = [
            {
                "id": p["id"], "nome": (p.get("nome") or "").strip() or "(sem nome)",
                "grupo": "coordenadores" if p.get("role") == "municipio" else "apoiadores",
                "municipio": nomes_mun.get(p.get("municipio_id")), "tem_email": p["id"] in emails,
            }
            for p in pessoas
        ]
        lista.sort(key=lambda x: (x["nome"] or "").lower())
        return jsonify({"pessoas": lista})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.post("/api/comunicados/enviar-email")
def enviar_comunicado_email():
    """Envia o comunicado por e-mail a todos os públicos marcados, em lotes pequenos.

    A tela chama de novo até `feito` ficar true (o servidor tem limite de tempo por chamada). Cada pessoa
    fica registrada em comunicados_envios (pendente / enviado / erro), então nunca recebe duas vezes e dá para
    retomar de onde parou ou reenviar só quem falhou (`reenviar_erros`).
    """
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    user, jwt = auth
    if not require_admin(jwt, user):
        return jsonify({"error": "Apenas administradores podem enviar comunicados."}), 403
    body = request.get_json(force=True, silent=True) or {}
    cid = str(body.get("id") or "")
    if not _UUID_RE.match(cid):
        return jsonify({"error": "Comunicado inválido."}), 400
    if not email_configurado():
        return jsonify({"error": "O envio de e-mail não está configurado no servidor (faltam SMTP_USER e SMTP_PASSWORD)."}), 400
    try:
        tamanho = max(1, min(int(body.get("tamanho") or _LOTE_EMAILS), 10))
    except (TypeError, ValueError):
        tamanho = _LOTE_EMAILS
    try:
        db = get_client()
        colunas_com = "id, titulo, mensagem, link, para_coordenadores, para_apoiadores, para_secretarios, destinatarios_ids"
        try:
            achado = db.table("comunicados").select(colunas_com + ", anexo_nome, anexo_mime, anexo_drive_id").eq("id", cid).limit(1).execute().data or []
        except Exception:  # noqa: BLE001 - colunas do anexo ainda não criadas
            achado = db.table("comunicados").select(colunas_com).eq("id", cid).limit(1).execute().data or []
        if not achado:
            return jsonify({"error": "Comunicado não encontrado."}), 404
        com = achado[0]
        anexos_email = None
        if com.get("anexo_drive_id"):
            anexos_email = [(com.get("anexo_nome") or "anexo", baixar_arquivo(get_drive_service(), com["anexo_drive_id"]),
                             com.get("anexo_mime") or "application/octet-stream")]

        # 1) garante uma linha "pendente" para cada pessoa (só acrescenta quem ainda não está na lista)
        destinatarios, _resumo = _destinatarios_email(
            db, com["para_coordenadores"], com["para_apoiadores"], com["para_secretarios"],
            {str(x) for x in (com.get("destinatarios_ids") or [])} or None,
        )
        existentes = {r["email"] for r in (db.table("comunicados_envios").select("email").eq("comunicado_id", cid).limit(1000).execute().data or [])}
        novos = [
            {"comunicado_id": cid, "tipo": d["tipo"], "usuario_id": d["usuario_id"], "municipio_id": d["municipio_id"],
             "nome": d["nome"], "email": d["email"], "status": "pendente"}
            for d in destinatarios if d["email"] not in existentes
        ]
        if novos:
            db.table("comunicados_envios").insert(novos).execute()
        if body.get("reenviar_erros"):
            db.table("comunicados_envios").update({"status": "pendente", "erro": None}).eq("comunicado_id", cid).eq("status", "erro").execute()

        # 2) envia o próximo lote
        quem = carregar_perfil(user).get("nome") or getattr(user, "email", None) or "a coordenação do projeto"
        no_sistema = f"{url_base()}/comunicados"
        lote = (
            db.table("comunicados_envios").select("id, nome, email, tipo").eq("comunicado_id", cid).eq("status", "pendente")
            .order("id").limit(tamanho).execute().data or []
        )
        for item in lote:
            try:
                # coordenadores e equipe de apoio também veem no sistema; secretários só por e-mail
                link_sistema = no_sistema if item["tipo"] in ("coordenador", "apoiador") else None
                assunto, texto, html = montar_comunicado(item["nome"], com["titulo"], com["mensagem"], com.get("link"), quem, link_sistema)
                enviar_email(item["email"], assunto, texto, html, anexos_email)
                db.table("comunicados_envios").update({"status": "enviado", "erro": None, "enviado_em": datetime.now(timezone.utc).isoformat()}).eq("id", item["id"]).execute()
            except smtplib.SMTPAuthenticationError:
                # login recusado: não adianta insistir nos outros; este e os demais continuam pendentes
                return jsonify({"error": "O servidor de e-mail recusou o login. Confira SMTP_USER e SMTP_PASSWORD (senha de app) nas configurações."}), 502
            except Exception as falha:  # noqa: BLE001 - um e-mail com problema não pode parar os outros
                db.table("comunicados_envios").update({"status": "erro", "erro": str(falha)[:300]}).eq("id", item["id"]).execute()

        resumo = _resumo_envios(db.table("comunicados_envios").select("status").eq("comunicado_id", cid).limit(1000).execute().data or [])
        resumo["feito"] = resumo["pendentes"] == 0
        return jsonify(resumo)
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ---------------------------------------------------------------------------
# Lista de frequência das 4 formações (coordenador do município)
# ---------------------------------------------------------------------------
def _contexto_frequencia(pedido_municipio=None, apoiador=False):
    """(db, ciclo_id, municipio_id, perfil, None) ou (None, None, None, None, resposta de erro)."""
    def erro(msg, codigo):
        return None, None, None, None, (jsonify({"error": msg}), codigo)

    auth = require_user()
    if not auth:
        return erro("Não autenticado", 401)
    perfil = carregar_perfil(auth[0])
    if perfil.get("role") == "municipio":
        mid = perfil.get("municipio_id")
    elif perfil.get("role") == "admin":
        mid = pedido_municipio
    elif apoiador and perfil.get("role") == "apoiador_relatorios":
        mid = pedido_municipio
        permitidos = perfil.get("municipios_ids")
        if str(mid or "").isdigit() and permitidos is not None and int(mid) not in permitidos:
            return erro("Você não atua neste município.", 403)
    else:
        return erro("Só o coordenador do município usa a lista de frequência.", 403)
    if not str(mid or "").isdigit():
        return erro("Município ainda não liberado.", 403)
    db = get_client()
    ciclo_id = _ciclo_ativo_id(db)
    if not ciclo_id:
        return erro("Não há edição ativa.", 400)
    return db, ciclo_id, int(mid), perfil, None


def _formacao_valida(valor):
    return int(valor) if str(valor) in ("1", "2", "3", "4") else None


def _cotas_professores(db, ciclo_id, mid):
    """{escola_id: quantidade de professores} da ficha de adesão aprovada do município."""
    ades = db.table("adesoes").select("id").eq("ciclo_id", ciclo_id).eq("municipio_id", mid).eq("status", "aprovada").execute().data or []
    cotas = {}
    if ades:
        linhas = fetch_all(lambda: db.table("adesao_escolas").select("escola_id, quantidade_professores")
                           .in_("adesao_id", [a["id"] for a in ades]).order("escola_id").order("adesao_id"))
        for linha in linhas:
            chave = str(linha["escola_id"])
            cotas[chave] = max(cotas.get(chave, 0), int(linha.get("quantidade_professores") or 0))
    return cotas


def _formacoes_validadas(db, ciclo_id, mid):
    """Formações (1 a 4) cuja ficha assinada (PDF "Lista de Presença - Nª Formação") já foi analisada
    pelo Apoiador de Relatórios ou validada pelo administrador."""
    nomes = {f"Lista de Presença - {n}": i + 1 for i, (n, _a, _p) in enumerate(_FORMACOES_PROJETO)}
    docs = fetch_all(lambda: db.table("documentos").select("subtipo, ciclo_id, arquivado, status, analise_status")
                     .eq("municipio_id", mid).in_("subtipo", list(nomes)).order("id"))
    return {nomes[d["subtipo"]] for d in docs
            if not d.get("arquivado") and not (d.get("ciclo_id") and ciclo_id and d["ciclo_id"] != ciclo_id)
            and (d.get("status") == "aprovado" or d.get("analise_status") in ("recomendado", "analisado"))}


_JA_VALIDADA = "A ficha desta formação já foi enviada e validada. Para alterar, peça ao Apoiador de Relatórios para rever a análise."


@app.get("/api/frequencia/municipios")
def frequencia_municipios():
    """Municípios atuantes (adesão aprovada na edição ativa) que o apoiador/administrador pode ver."""
    auth = require_user()
    if not auth:
        return jsonify({"error": "Não autenticado"}), 401
    perfil = carregar_perfil(auth[0])
    if perfil.get("role") not in ("admin", "apoiador_relatorios"):
        return jsonify({"error": "Sem permissão."}), 403
    try:
        db = get_client()
        ciclo_id = _ciclo_ativo_id(db)
        if not ciclo_id:
            return jsonify([])
        ids = {int(a["municipio_id"]) for a in fetch_all(lambda: db.table("adesoes").select("id, municipio_id").eq("ciclo_id", ciclo_id).eq("status", "aprovada").order("id")) if a.get("municipio_id")}
        permitidos = perfil.get("municipios_ids")
        if permitidos is not None:
            ids &= {int(i) for i in permitidos}
        muns = [m for m in fetch_all(lambda: db.table("municipios").select("id, nome").order("id")) if int(m["id"]) in ids]
        muns.sort(key=lambda m: m["nome"].lower())
        return jsonify(muns)
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


def _coordenador_do_municipio(db, ciclo_id, mid):
    """{nome, email, telefone} do coordenador do município (o da adesão aprovada)."""
    try:
        ades = db.table("adesoes").select("coordenador_id").eq("ciclo_id", ciclo_id).eq("municipio_id", mid).eq("status", "aprovada").limit(1).execute().data or []
        cad = []
        if ades and ades[0].get("coordenador_id"):
            cad = db.table("coordenadores_cadastro").select("nome, email, telefone1").eq("user_id", ades[0]["coordenador_id"]).limit(1).execute().data or []
        if not cad:
            cad = db.table("coordenadores_cadastro").select("nome, email, telefone1").eq("municipio_id", mid).limit(1).execute().data or []
        if cad:
            return {"nome": cad[0].get("nome"), "email": cad[0].get("email"), "telefone": cad[0].get("telefone1")}
    except Exception as e:  # noqa: BLE001 - só enfeite da tela
        print(f"[frequencia] coordenador não encontrado: {e}", flush=True)
    return None


def _ativos_na_escola(db, ciclo_id, mid, escola_id, ignorar=None):
    """Quantos professores ocupam vaga na escola (quem já saiu não conta)."""
    def buscar(colunas):
        return db.table("frequencia_professores").select(colunas).eq("ciclo_id", ciclo_id).eq("municipio_id", mid).eq("escola_id", escola_id).execute().data or []
    try:
        linhas = buscar("id, saiu_em")
    except Exception as e:  # noqa: BLE001 - coluna saiu_em ainda não criada
        if "saiu_em" not in str(e):
            raise
        linhas = buscar("id")
    return sum(1 for p in linhas if not p.get("saiu_em") and str(p["id"]) != str(ignorar or ""))


@app.post("/api/frequencia/professor-saiu")
def professor_saiu_frequencia():
    """Marca que o professor saiu (libera a vaga, mantém o histórico) ou desfaz."""
    body = request.get_json(force=True, silent=True) or {}
    db, ciclo_id, mid, perfil, erro = _contexto_frequencia(body.get("municipio_id"))
    if erro:
        return erro
    try:
        linha = db.table("frequencia_professores").select("id, escola_id").eq("id", body.get("id")).eq("ciclo_id", ciclo_id).eq("municipio_id", mid).limit(1).execute().data or []
        if not linha:
            return jsonify({"error": "Professor não encontrado."}), 404
        if body.get("saiu", True):
            novo = datetime.now(timezone.utc).isoformat()
        else:
            cota = _cotas_professores(db, ciclo_id, mid).get(str(linha[0]["escola_id"]), 0)
            if _ativos_na_escola(db, ciclo_id, mid, linha[0]["escola_id"], ignorar=linha[0]["id"]) >= cota:
                return jsonify({"error": "A escola já está com todas as vagas ocupadas."}), 400
            novo = None
        db.table("frequencia_professores").update({"saiu_em": novo}).eq("id", linha[0]["id"]).execute()
        return jsonify({"ok": True})
    except Exception as e:  # noqa: BLE001
        if "saiu_em" in str(e):
            return jsonify({"error": "Falta criar a coluna: rode o SQL do botão 'Saiu' no Supabase."}), 500
        return jsonify({"error": str(e)}), 500


@app.get("/api/frequencia")
def frequencia():
    db, ciclo_id, mid, perfil, erro = _contexto_frequencia(request.args.get("municipio_id"), apoiador=True)
    if erro:
        return erro
    try:
        def _buscar(colunas):
            return fetch_all(lambda: db.table("frequencia_professores").select(colunas)
                             .eq("ciclo_id", ciclo_id).eq("municipio_id", mid).order("nome").order("id"))
        try:
            professores = _buscar("id, escola_id, nome, cpf, email, contato, saiu_em")
        except Exception as e_col:  # noqa: BLE001 - coluna saiu_em ainda não criada
            if "saiu_em" not in str(e_col):
                raise
            professores = _buscar("id, escola_id, nome, cpf, email, contato")
        formacoes = db.table("frequencia_formacoes").select("formacao, data, instrutor").eq("ciclo_id", ciclo_id).eq("municipio_id", mid).execute().data or []
        ids = [p["id"] for p in professores]
        presencas = []
        for i in range(0, len(ids), 100):
            presencas += db.table("frequencia_presencas").select("professor_id, formacao").in_("professor_id", ids[i:i + 100]).execute().data or []
        nomes = {str(e["id"]): e["nome"] for e in _escolas_por_ids(db, sorted({p["escola_id"] for p in professores}), "id, nome")}
        for p in professores:
            p["escola"] = nomes.get(str(p["escola_id"]), "")
            p["conferencia"] = _codigo_conferencia("p", p["id"])
        return jsonify({"professores": professores, "formacoes": formacoes, "presencas": presencas,
                        "cotas": _cotas_professores(db, ciclo_id, mid),
                        "coordenador": _coordenador_do_municipio(db, ciclo_id, mid),
                        "portfolio_validado": bool(_portfolios_validados(db, ciclo_id, mid)),
                        "validadas": sorted(_formacoes_validadas(db, ciclo_id, mid))})
    except Exception as e:  # noqa: BLE001
        if "frequencia_" in str(e):
            return jsonify({"error": "As tabelas da lista de frequência ainda não existem. Rode sql/migration_frequencia.sql no Supabase."}), 500
        return jsonify({"error": str(e)}), 500


@app.post("/api/frequencia/professor")
def salvar_professor_frequencia():
    body = request.get_json(force=True, silent=True) or {}
    db, ciclo_id, mid, perfil, erro = _contexto_frequencia(body.get("municipio_id"))
    if erro:
        return erro
    nome = " ".join(str(body.get("nome") or "").split())
    cpf = "".join(c for c in str(body.get("cpf") or "") if c.isdigit())
    escola_id = str(body.get("escola_id") or "")
    if len(nome) < 3:
        return jsonify({"error": "Informe o nome do professor."}), 400
    if len(cpf) != 11:
        return jsonify({"error": "O CPF precisa ter 11 números."}), 400
    if not escola_id:
        return jsonify({"error": "Escolha a escola."}), 400
    try:
        escola = db.table("escolas").select("municipio_id").eq("id", escola_id).limit(1).execute().data or []
        if not escola or int(escola[0]["municipio_id"]) != mid:
            return jsonify({"error": "Essa escola não é do seu município."}), 400
        dados = {"nome": nome, "cpf": cpf, "escola_id": escola_id,
                 "email": str(body.get("email") or "").strip().lower() or None,
                 "contato": str(body.get("contato") or "").strip() or None}
        # não deixa passar da quantidade de professores que a escola tem na ficha de adesão
        cota = _cotas_professores(db, ciclo_id, mid).get(escola_id, 0)
        outros = _ativos_na_escola(db, ciclo_id, mid, escola_id, ignorar=body.get("id"))
        if cota <= 0:
            return jsonify({"error": "Essa escola não tem quantidade de professores na ficha de adesão aprovada."}), 400
        if outros >= cota:
            return jsonify({"error": f"Essa escola já atingiu o limite de {cota} professor(es) da ficha de adesão."}), 400
        if body.get("id"):
            db.table("frequencia_professores").update(dados).eq("id", body["id"]).eq("ciclo_id", ciclo_id).eq("municipio_id", mid).execute()
        else:
            db.table("frequencia_professores").insert({**dados, "ciclo_id": ciclo_id, "municipio_id": mid}).execute()
        return jsonify({"ok": True})
    except Exception as e:  # noqa: BLE001
        if "duplicate" in str(e) or "23505" in str(e):
            return jsonify({"error": "Já existe um professor com esse CPF neste município."}), 400
        return jsonify({"error": str(e)}), 500


@app.delete("/api/frequencia/professor")
def excluir_professor_frequencia():
    db, ciclo_id, mid, perfil, erro = _contexto_frequencia(request.args.get("municipio_id"))
    if erro:
        return erro
    try:
        validadas = _formacoes_validadas(db, ciclo_id, mid)
        presencas = db.table("frequencia_presencas").select("formacao").eq("professor_id", request.args.get("id")).execute().data or []
        if any(int(p["formacao"]) in validadas for p in presencas):
            return jsonify({"error": "Esse professor tem presença em ficha já validada e não pode ser excluído."}), 400
        db.table("frequencia_professores").delete().eq("id", request.args.get("id")).eq("ciclo_id", ciclo_id).eq("municipio_id", mid).execute()
        return jsonify({"ok": True})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.post("/api/frequencia/formacao")
def salvar_formacao_frequencia():
    body = request.get_json(force=True, silent=True) or {}
    db, ciclo_id, mid, perfil, erro = _contexto_frequencia(body.get("municipio_id"))
    if erro:
        return erro
    formacao = _formacao_valida(body.get("formacao"))
    if not formacao:
        return jsonify({"error": "Formação inválida."}), 400
    try:
        if formacao in _formacoes_validadas(db, ciclo_id, mid):
            return jsonify({"error": _JA_VALIDADA}), 400
        db.table("frequencia_formacoes").upsert(
            {"ciclo_id": ciclo_id, "municipio_id": mid, "formacao": formacao,
             "data": body.get("data") or None, "instrutor": str(body.get("instrutor") or "").strip() or None},
            on_conflict="ciclo_id,municipio_id,formacao").execute()
        return jsonify({"ok": True})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.post("/api/frequencia/presenca-lote")
def salvar_presenca_lote_frequencia():
    """Marca ou desmarca a presença de vários professores de uma vez (Selecionar todos)."""
    body = request.get_json(force=True, silent=True) or {}
    db, ciclo_id, mid, perfil, erro = _contexto_frequencia(body.get("municipio_id"))
    if erro:
        return erro
    formacao = _formacao_valida(body.get("formacao"))
    if not formacao:
        return jsonify({"error": "Formação inválida."}), 400
    pedidos = [str(i) for i in (body.get("professor_ids") or [])][:500]
    try:
        if formacao in _formacoes_validadas(db, ciclo_id, mid):
            return jsonify({"error": _JA_VALIDADA}), 400
        meus = {str(p["id"]) for p in fetch_all(lambda: db.table("frequencia_professores").select("id").eq("ciclo_id", ciclo_id).eq("municipio_id", mid).order("id"))}
        ids = [i for i in pedidos if i in meus]
        for k in range(0, len(ids), 100):
            parte = ids[k:k + 100]
            if body.get("presente"):
                db.table("frequencia_presencas").upsert([{"professor_id": i, "formacao": formacao} for i in parte], on_conflict="professor_id,formacao").execute()
            else:
                db.table("frequencia_presencas").delete().eq("formacao", formacao).in_("professor_id", parte).execute()
        return jsonify({"ok": True, "total": len(ids)})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


@app.post("/api/frequencia/presenca")
def salvar_presenca_frequencia():
    body = request.get_json(force=True, silent=True) or {}
    db, ciclo_id, mid, perfil, erro = _contexto_frequencia(body.get("municipio_id"))
    if erro:
        return erro
    formacao = _formacao_valida(body.get("formacao"))
    if not formacao:
        return jsonify({"error": "Formação inválida."}), 400
    try:
        pid = str(body.get("professor_id") or "")
        dono = db.table("frequencia_professores").select("id").eq("id", pid).eq("ciclo_id", ciclo_id).eq("municipio_id", mid).limit(1).execute().data
        if not dono:
            return jsonify({"error": "Professor não encontrado."}), 404
        if formacao in _formacoes_validadas(db, ciclo_id, mid):
            return jsonify({"error": _JA_VALIDADA}), 400
        if body.get("presente"):
            db.table("frequencia_presencas").upsert({"professor_id": pid, "formacao": formacao}, on_conflict="professor_id,formacao").execute()
        else:
            db.table("frequencia_presencas").delete().eq("professor_id", pid).eq("formacao", formacao).execute()
        return jsonify({"ok": True})
    except Exception as e:  # noqa: BLE001
        return jsonify({"error": str(e)}), 500


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    # com debug=True o Flask liga duas vezes; aquece só no processo que de fato atende
    if os.environ.get("WERKZEUG_RUN_MAIN") == "true" or not app.debug:
        threading.Thread(target=_aquecer_escolas, daemon=True).start()
    app.run(debug=True, port=port)
