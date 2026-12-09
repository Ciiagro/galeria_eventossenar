"""Simulação (SÓ PARA TESTE): cria coordenadores de teste em vários municípios, com adesão aprovada, termo assinado
e relatórios/listas das formações, para você testar a liberação do certificado em Admin > Certificados.

Rode na pasta do painel, com o ambiente do painel ligado (venv):
    python simular_certificado.py semear                          -> cria os coordenadores de teste
    python simular_certificado.py semear Aracati,Beberibe,Russas  -> escolhe os municípios
    python simular_certificado.py limpar                          -> apaga tudo o que a simulação criou
    python simular_certificado.py completo sim.beberibe@teste.local   -> preenche TUDO desse coordenador: ficha de adesão,
                                                                     termo, relatórios, listas e portfólio (acrescente  liberar  no fim para já liberar o certificado)
    python simular_certificado.py senha                           -> coloca a senha senar2026 em TODOS os coordenadores (banco de teste!)

Cada coordenador de teste entra com o e-mail  sim.<municipio>@teste.local  e a senha  senar2026.
Municípios que já têm coordenador são pulados (nada é sobrescrito).
NÃO envie este arquivo para o git.
"""
import sys, unicodedata
from datetime import datetime, timezone

import app as painel

db = painel.get_client()
SENHA = "senar2026"
MARCA = "SIMULAÇÃO"
PADRAO = ["Aracati", "Beberibe", "Cascavel", "Russas", "Limoeiro do Norte", "Jaguaribe"]
# quantas formações cada coordenador de teste conclui (o último fica com 4 = certificado liberável)
PROGRESSO = [4, 4, 3, 2, 1, 0]


def slug(txt):
    t = unicodedata.normalize("NFKD", txt).encode("ascii", "ignore").decode().lower()
    return "".join(c if c.isalnum() else "" for c in t)


def cpf_valido(base9):
    d = [int(c) for c in base9]
    for n in (9, 10):
        s = sum(v * (n + 1 - i) for i, v in enumerate(d))
        d.append((s * 10 % 11) % 10)
    return "".join(map(str, d))


def semear(nomes):
    ciclo = painel._ciclo_ativo_id(db)
    assert ciclo, "Não há edição ativa."
    tipo = (db.table("tipos_documento").select("id,nome").execute().data or [None])
    tipo_id = next((t["id"] for t in tipo if t and "relat" in t["nome"].lower()), tipo[0]["id"])
    grupo = db.table("acoes_pedagogicas").select("id").eq("exige_pdf", True).limit(1).execute().data[0]["id"]
    agora = datetime.now(timezone.utc).isoformat()
    criados = []
    for i, nome in enumerate(nomes):
        mun = db.table("municipios").select("id,nome").ilike("nome", nome).limit(1).execute().data
        if not mun:
            print(f"- {nome}: município não encontrado, pulei"); continue
        mid, nome_mun = mun[0]["id"], mun[0]["nome"]
        extra = db.table("municipios_extra").select("responsavel_id").eq("municipio_id", mid).limit(1).execute().data
        if extra and extra[0].get("responsavel_id"):
            print(f"- {nome_mun}: já tem coordenador, pulei"); continue
        email = f"sim.{slug(nome_mun)}@teste.local"
        nome_coord = f"Coordenador Teste {nome_mun}"
        usuario = db.auth.admin.create_user({"email": email, "password": SENHA, "email_confirm": True})
        uid = usuario.user.id
        db.table("perfis").upsert({"id": uid, "nome": nome_coord, "role": "municipio", "municipio_id": mid}).execute()
        cpf = cpf_valido(f"9{i:02d}{mid % 1000000:06d}"[:9].ljust(9, "0"))
        db.table("coordenadores_cadastro").upsert({"user_id": uid, "nome": nome_coord, "cpf": cpf, "email": email, "telefone1": "85999990000", "municipio_id": mid}).execute()
        db.table("municipios_extra").upsert({"municipio_id": mid, "responsavel_id": uid, "responsavel_nome": nome_coord, "responsavel_email": email}).execute()
        # duas escolas de teste
        escolas = []
        for n in (1, 2):
            e = db.table("escolas").insert({"municipio_id": mid, "nome": f"ESCOLA SIMULADA {n} - {nome_mun.upper()}", "tipo": painel.TIPO_ESCOLA_PAINEL}).execute().data[0]
            escolas.append(e["id"])
            try:
                db.table("escolas_ciclos").upsert({"escola_id": e["id"], "ciclo_id": ciclo}).execute()
            except Exception:
                pass
        adesao = db.table("adesoes").upsert({
            "ciclo_id": ciclo, "coordenador_id": uid, "municipio_id": mid, "status": "aprovada",
            "enviada_em": agora, "aprovada_em": agora, "termo_assinado_nome": "termo_simulado.pdf", "termo_assinado_em": agora, "prefeito_nome": f"Prefeito de {nome_mun}", "responsavel_preenchimento": nome_coord,
        }, on_conflict="ciclo_id,coordenador_id").execute().data[0]
        for eid in escolas:
            db.table("adesao_escolas").upsert({"adesao_id": adesao["id"], "escola_id": eid, "quantidade_professores": 8, "matricula_infantil_3": 20, "matricula_infantil_4": 22, "matricula_infantil_5": 25}).execute()
        db.table("compromissos").upsert({
            "ciclo_id": ciclo, "coordenador_id": uid, "municipio_id": mid, "nome": nome_coord, "cpf": cpf, "email": email,
            "texto_hash": "simulacao", "snapshot": {"simulacao": True}, "assinado_em": agora,
        }, on_conflict="ciclo_id,coordenador_id").execute()
        feitas = PROGRESSO[i % len(PROGRESSO)]
        for n, _a, _p in painel._FORMACOES_PROJETO[:feitas]:
            for prefixo in ("Relatório de Formação", "Lista de Presença"):
                db.table("documentos").insert({
                    "municipio_id": mid, "tipo_id": tipo_id, "acao_pedagogica_id": grupo, "subtipo": f"{prefixo} - {n}",
                    "data_realizacao": agora[:10], "status": "aprovado", "validado_em": agora, "ciclo_id": ciclo,
                    "responsavel_envio_id": uid, "descricao": MARCA, "escolas_ids": escolas,
                    "link_externo": "https://exemplo.com/simulacao.pdf",
                }).execute()
        criados.append((nome_mun, email, feitas))
    print("\nCriados:")
    for m, e, f in criados:
        print(f"  {m:25} {e:40} {f} de 4 formações")
    print(f"\nSenha de todos: {SENHA}")


def limpar():
    cads = db.table("coordenadores_cadastro").select("user_id,municipio_id,email").like("email", "sim.%@teste.local").execute().data or []
    ids = [c["user_id"] for c in cads]
    muns = [c["municipio_id"] for c in cads]
    if not ids:
        print("Nada para limpar."); return
    db.table("documentos").delete().eq("descricao", MARCA).execute()
    for tabela, col in (("certificados_liberados", "coordenador_id"), ("compromissos", "coordenador_id"), ("adesoes", "coordenador_id"), ("coordenadores_cadastro", "user_id")):
        try:
            db.table(tabela).delete().in_(col, ids).execute()
        except Exception as e:  # noqa: BLE001
            print(f"  ({tabela}: {str(e)[:80]})")
    db.table("municipios_extra").delete().in_("municipio_id", muns).execute()
    db.table("escolas").delete().like("nome", "ESCOLA SIMULADA%").execute()
    db.table("perfis").delete().in_("id", ids).execute()
    for uid in ids:
        db.auth.admin.delete_user(uid)
    print(f"Apaguei a simulação de {len(ids)} coordenador(es).")


def completo(email, liberar=False):
    """Preenche tudo de um coordenador de teste: ficha de adesão completa, termo de adesão, termo de compromisso e
    todos os documentos do projeto (relatório e lista das 4 formações + portfólio)."""
    ciclo = painel._ciclo_ativo_id(db)
    assert ciclo, "Não há edição ativa."
    cad = db.table("coordenadores_cadastro").select("user_id,nome,cpf,municipio_id").eq("email", email.lower()).limit(1).execute().data
    assert cad, f"Não achei o coordenador {email}. Rode o 'semear' antes."
    uid, mid, nome_coord, cpf = cad[0]["user_id"], cad[0]["municipio_id"], cad[0]["nome"], cad[0]["cpf"]
    mun = db.table("municipios").select("nome").eq("id", mid).limit(1).execute().data[0]["nome"]
    agora = datetime.now(timezone.utc).isoformat()
    # escolas do município (as de teste; se não tiver, cria duas)
    escolas = [e["id"] for e in db.table("escolas").select("id").eq("municipio_id", mid).like("nome", "ESCOLA SIMULADA%").execute().data or []]
    while len(escolas) < 2:
        e = db.table("escolas").insert({"municipio_id": mid, "nome": f"ESCOLA SIMULADA {len(escolas) + 1} - {mun.upper()}", "tipo": painel.TIPO_ESCOLA_PAINEL}).execute().data[0]
        escolas.append(e["id"])
        try:
            db.table("escolas_ciclos").upsert({"escola_id": e["id"], "ciclo_id": ciclo}).execute()
        except Exception:
            pass
    base = int(cpf[:9]) if cpf else 900000000
    adesao = db.table("adesoes").upsert({
        "ciclo_id": ciclo, "coordenador_id": uid, "municipio_id": mid, "status": "aprovada",
        "enviada_em": agora, "aprovada_em": agora, "termo_assinado_nome": "termo_simulado.pdf", "termo_assinado_em": agora,
        "prefeito_nome": f"Prefeito de {mun}", "prefeito_rg": "20061234567", "prefeito_cpf": cpf_valido(str(base + 1)[:9].rjust(9, "0")),
        "prefeitura_endereco": f"Rua Principal, 100 - Centro, {mun}", "prefeitura_cep": "62800000",
        "prefeitura_telefone": "8533330000", "prefeitura_email": f"prefeitura@{slug(mun)}.ce.gov.br",
        "secretario_nome": f"Secretário de Educação de {mun}", "secretario_cpf": cpf_valido(str(base + 2)[:9].rjust(9, "0")),
        "secretaria_endereco": f"Rua da Educação, 200 - Centro, {mun}", "secretaria_telefone": "8533331111",
        "secretaria_email": f"educacao@{slug(mun)}.ce.gov.br", "responsavel_preenchimento": nome_coord,
        "total_escolas_informado": len(escolas), "total_professores_informado": 8 * len(escolas),
    }, on_conflict="ciclo_id,coordenador_id").execute().data[0]
    for eid in escolas:
        db.table("adesao_escolas").upsert({"adesao_id": adesao["id"], "escola_id": eid, "quantidade_professores": 8, "matricula_infantil_3": 20, "matricula_infantil_4": 22, "matricula_infantil_5": 25}).execute()
    db.table("compromissos").upsert({
        "ciclo_id": ciclo, "coordenador_id": uid, "municipio_id": mid, "nome": nome_coord, "cpf": cpf, "email": email.lower(),
        "texto_hash": "simulacao", "snapshot": {"simulacao": True}, "assinado_em": agora,
    }, on_conflict="ciclo_id,coordenador_id").execute()
    # todos os documentos do projeto que ainda faltam
    tipos = db.table("tipos_documento").select("id,nome").execute().data
    tipo_id = next((t["id"] for t in tipos if "relat" in t["nome"].lower()), tipos[0]["id"])
    grupo = db.table("acoes_pedagogicas").select("id").eq("exige_pdf", True).limit(1).execute().data[0]["id"]
    ja = {d["subtipo"] for d in db.table("documentos").select("subtipo").eq("municipio_id", mid).eq("ciclo_id", ciclo).execute().data or []}
    novos = 0
    for d in painel._documentos_projeto():
        if d["nome"] in ja:
            continue
        db.table("documentos").insert({
            "municipio_id": mid, "tipo_id": tipo_id, "acao_pedagogica_id": grupo, "subtipo": d["nome"],
            "data_realizacao": agora[:10], "status": "aprovado", "validado_em": agora, "ciclo_id": ciclo,
            "responsavel_envio_id": uid, "descricao": MARCA, "escolas_ids": escolas,
            "link_externo": "https://exemplo.com/simulacao.pdf",
        }).execute()
        novos += 1
    if liberar:
        db.table("certificados_liberados").upsert({"ciclo_id": ciclo, "coordenador_id": uid}, on_conflict="ciclo_id,coordenador_id").execute()
    print(f"{nome_coord} ({mun}): ficha de adesão completa, termo assinado, {novos} documento(s) novo(s) inserido(s)"
          + (", certificado liberado." if liberar else ". O certificado ainda precisa ser liberado em Admin > Certificados."))


def trocar_senha_de_todos():
    ids = [p["id"] for p in (db.table("perfis").select("id").eq("role", "municipio").execute().data or [])]
    for uid in ids:
        db.auth.admin.update_user_by_id(uid, {"password": SENHA})
    print(f"Senha {SENHA} colocada em {len(ids)} coordenador(es).")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "semear":
        semear([n.strip() for n in sys.argv[2].split(",")] if len(sys.argv) > 2 else PADRAO)
    elif cmd == "limpar":
        limpar()
    elif cmd == "completo":
        completo(sys.argv[2], liberar="liberar" in sys.argv[3:])
    elif cmd == "senha":
        trocar_senha_de_todos()
    else:
        print(__doc__)
