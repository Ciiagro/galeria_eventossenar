"""
Cliente Supabase compartilhado pelas funções serverless.

Usa a SERVICE_ROLE_KEY porque as funções rodam no backend (Vercel),
não no navegador do usuário. A validação de quem pode ver/editar o quê
já é garantida pela RLS quando você repassar o JWT do usuário (ver
`supabase_as_user`), ou por checagens manuais de role no próprio código
quando usar a service role (acesso total).
"""

import os
import threading
from supabase import create_client, Client, ClientOptions
from postgrest import SyncPostgrestClient
from postgrest.utils import SyncClient


# No Windows, várias consultas ao mesmo tempo dividindo uma única conexão HTTP/2 dão
# "[WinError 10035]". Com HTTP/1.1 cada consulta usa a sua própria conexão do conjunto.
def _criar_sessao(self, base_url, headers, timeout, verify=True, proxy=None):
    return SyncClient(base_url=base_url, headers=headers, timeout=timeout, verify=verify,
                      proxy=proxy, follow_redirects=True, http2=False)


SyncPostgrestClient.create_session = _criar_sessao

SUPABASE_URL = os.environ["SUPABASE_URL"]
SUPABASE_SERVICE_KEY = os.environ["SUPABASE_SERVICE_ROLE_KEY"]

# Este sistema vive isolado num schema próprio (não o "public"),
# pra não colidir com outros projetos/tabelas na mesma organização/projeto Supabase.
# IMPORTANTE: esse schema precisa estar marcado em
# Dashboard > Project Settings > API > "Exposed schemas", senão o PostgREST
# recusa as requisições com erro de schema não encontrado.
DB_SCHEMA = os.environ.get("SUPABASE_SCHEMA", "trab_divulgados")


_CLIENTE_SERVICO = None  # type: ignore
_TRAVA_CLIENTE = threading.Lock()


def get_client() -> Client:
    """Client com privilégio total (ignora RLS). Use só depois de checar a role manualmente.

    É criado uma vez por processo e reaproveitado: criar um cliente novo a cada consulta
    refazia a conexão segura com o banco (lento). O cliente com a chave de serviço não guarda
    sessão de usuário, então pode ser compartilhado entre as requisições.
    """
    global _CLIENTE_SERVICO
    if _CLIENTE_SERVICO is None:
        with _TRAVA_CLIENTE:
            if _CLIENTE_SERVICO is None:
                _CLIENTE_SERVICO = create_client(
                    SUPABASE_URL, SUPABASE_SERVICE_KEY, options=ClientOptions(schema=DB_SCHEMA)
                )
    return _CLIENTE_SERVICO


def get_client_as_user(jwt: str) -> Client:
    """
    Client que respeita a RLS como se fosse o próprio usuário logado.
    Passe o JWT que vem do header Authorization da requisição do frontend.
    """
    client = create_client(
        SUPABASE_URL, SUPABASE_SERVICE_KEY, options=ClientOptions(schema=DB_SCHEMA)
    )
    client.postgrest.auth(jwt)
    return client


def get_user_from_jwt(jwt: str):
    """Retorna os dados do usuário autenticado a partir do JWT, ou None se inválido."""
    client = get_client()
    try:
        resp = client.auth.get_user(jwt)
        return resp.user
    except Exception:
        return None
