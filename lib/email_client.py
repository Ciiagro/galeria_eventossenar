"""
Envio de e-mail por SMTP (Gmail / Google Workspace), sem serviço pago.

Variáveis de ambiente (.env local e Environment Variables no Vercel):
  SMTP_HOST      padrão smtp.gmail.com
  SMTP_PORT      padrão 465 (SSL). Use 587 para STARTTLS.
  SMTP_USER      a conta que envia, ex.: geovana@senarce.org.br
  SMTP_PASSWORD  "senha de app" de 16 letras gerada na conta Google (NÃO é a senha normal)
  SMTP_FROM_NOME padrão "Projeto Valores Humanos - SENAR CE"
  APP_URL        endereço público do sistema, ex.: https://seu-sistema.vercel.app
                 (usado nos links dos e-mails)
"""

import html as _html
import os
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr

from lib.edicao import rotulo_edicao


def email_configurado() -> bool:
    return bool(os.environ.get("SMTP_USER") and os.environ.get("SMTP_PASSWORD"))


def url_base() -> str:
    return (os.environ.get("APP_URL") or "http://localhost:3000").rstrip("/")


def enviar_email(destino: str, assunto: str, texto: str, html: str | None = None, anexos=None) -> None:
    """Envia um e-mail. `anexos` = lista de (nome_arquivo, bytes, mimetype). Levanta exceção se falhar."""
    if not email_configurado():
        raise RuntimeError("O envio de e-mail não está configurado (faltam SMTP_USER e SMTP_PASSWORD).")

    usuario = os.environ["SMTP_USER"]
    senha = os.environ["SMTP_PASSWORD"].replace(" ", "")  # a senha de app costuma ser copiada com espaços
    host = os.environ.get("SMTP_HOST", "smtp.gmail.com")
    porta = int(os.environ.get("SMTP_PORT", "465"))
    nome = os.environ.get("SMTP_FROM_NOME", "Projeto Valores Humanos - SENAR CE")

    msg = EmailMessage()
    msg["Subject"] = assunto
    msg["From"] = formataddr((nome, usuario))
    msg["To"] = destino
    msg.set_content(texto)
    if html:
        msg.add_alternative(html, subtype="html")
    for nome_arq, conteudo, mimetype in (anexos or []):
        tipo, _, sub = mimetype.partition("/")
        msg.add_attachment(conteudo, maintype=tipo, subtype=sub or "octet-stream", filename=nome_arq)

    contexto = ssl.create_default_context()
    if porta == 465:
        with smtplib.SMTP_SSL(host, porta, context=contexto, timeout=20) as servidor:
            servidor.login(usuario, senha)
            servidor.send_message(msg)
    else:
        with smtplib.SMTP(host, porta, timeout=20) as servidor:
            servidor.starttls(context=contexto)
            servidor.login(usuario, senha)
            servidor.send_message(msg)


def _caixa(titulo: str, corpo_html: str, botao_texto: str | None = None, botao_link: str | None = None) -> str:
    botao = ""
    if botao_texto and botao_link:
        botao = (
            f'<p style="margin:24px 0"><a href="{botao_link}" style="background:#2F6B4F;color:#fff;'
            f'text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:bold;display:inline-block">'
            f"{botao_texto}</a></p>"
            f'<p style="font-size:12px;color:#6E6555">Se o botão não abrir, copie e cole este endereço no navegador:<br>'
            f'<span style="word-break:break-all">{botao_link}</span></p>'
        )
    return (
        '<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#2A2620">'
        f'<h2 style="color:#1E4632;border-bottom:3px solid #2F6B4F;padding-bottom:8px">{titulo}</h2>'
        f"{corpo_html}{botao}"
        '<p style="font-size:11px;color:#6E6555;margin-top:28px;border-top:1px solid #D8D0B8;padding-top:10px">'
        "Projeto Valores Humanos — FAEC/SENAR Ceará. Mensagem automática, não responda a este e-mail.</p>"
        "</div>"
    )


def montar_convite(nome: str, papel_rotulo: str, municipio: str, ciclo: str, link: str, quem_enviou: str, opcional: bool = False):
    """Retorna (assunto, texto, html) do convite para assinar."""
    ciclo = rotulo_edicao(ciclo)  # "Edição 2026"
    assunto = f"Assinatura do Termo de Adesão — Projeto Valores — {municipio} ({papel_rotulo})"
    e = _html.escape
    nome_h, papel_h, mun_h, ciclo_h, quem_h = e(nome), e(papel_rotulo), e(municipio), e(ciclo), e(quem_enviou)
    texto = (
        f"Olá, {nome}.\n\n"
        f"{quem_enviou} enviou o Termo de Adesão ao Projeto Valores{(' (' + ciclo + ')') if ciclo else ''} "
        f"do município de {municipio} para a sua assinatura, como {papel_rotulo}.\n\n"
        f"Para ler o termo e assinar, abra o link abaixo (ele é pessoal, não encaminhe):\n{link}\n\n"
        "Ao abrir, você receberá um código de 6 dígitos neste mesmo e-mail para confirmar a assinatura.\n"
    )
    aviso_opc = ""
    if opcional:
        texto += ("\nSua assinatura é opcional: o seu nome e o seu CPF já constam no termo, e o documento será concluído "
                  "mesmo que você não assine. Se preferir assinar, use o link acima.\n")
        aviso_opc = ("<p><strong>Sua assinatura é opcional.</strong> O seu nome e o seu CPF já constam no termo, e o documento "
                     "será concluído mesmo que você não assine. Se preferir assinar, use o botão abaixo.</p>")
    html = _caixa(
        "Termo de Adesão — Projeto Valores",
        f"<p>Olá, <strong>{nome_h}</strong>.</p>"
        f"<p>{quem_h} enviou o Termo de Adesão ao Projeto Valores{(' (' + ciclo_h + ')') if ciclo else ''} "
        f"do município de <strong>{mun_h}</strong> para a sua assinatura, como <strong>{papel_h}</strong>.</p>"
        "<p>O link é pessoal — não o encaminhe. Ao abrir, você receberá um código de 6 dígitos "
        "neste mesmo e-mail para confirmar a assinatura.</p>" + aviso_opc,
        "Ler e assinar o termo",
        _html.escape(link, quote=True),
    )
    return assunto, texto, html


def montar_redefinicao_senha(nome: str, link: str):
    """E-mail de "Esqueci minha senha"."""
    assunto = "Crie uma nova senha — Projeto Valores"
    texto = (
        f"Olá, {nome}.\n\nRecebemos um pedido para criar uma nova senha de acesso ao Projeto Valores.\n"
        f"Para continuar, abra o link abaixo (vale por 1 hora):\n{link}\n\n"
        "Se não foi você quem pediu, é só ignorar esta mensagem: sua senha atual continua a mesma.\n"
    )
    html = _caixa(
        "Criar nova senha",
        f"<p>Olá, <strong>{_html.escape(nome)}</strong>.</p>"
        "<p>Recebemos um pedido para criar uma <strong>nova senha</strong> de acesso ao Projeto Valores.</p>"
        "<p>Clique no botão abaixo, escolha a nova senha e pronto. O link vale por <strong>1 hora</strong>.</p>",
        "Criar minha nova senha",
        link,
    ) + (
        '<p style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:12px auto 0;font-size:13px;color:#6E6555">'
        "Se não foi você quem pediu, ignore esta mensagem: sua senha atual continua a mesma.</p>"
    )
    return assunto, texto, html


def montar_codigo(nome: str, codigo: str, contexto: str = ""):
    """`contexto` = "Município - Papel": ajuda quando a mesma caixa de e-mail recebe códigos de vários termos."""
    assunto = f"Seu código para assinar o termo: {codigo}" + (f" ({contexto})" if contexto else "")
    texto = (
        f"Olá, {nome}.\n\nSeu código de confirmação é: {codigo}\n"
        + (f"Termo: {contexto}\n" if contexto else "")
        + "Ele vale por 15 minutos. Se não foi você, ignore esta mensagem.\n"
    )
    html = _caixa(
        "Código de confirmação",
        f"<p>Olá, <strong>{_html.escape(nome)}</strong>.</p><p>Seu código para assinar o termo é:</p>"
        + (f"<p style=\"color:#6E6555;margin:0\">Termo: <strong>{_html.escape(contexto)}</strong></p>" if contexto else "")
        +
        f'<p style="font-size:32px;letter-spacing:8px;font-weight:bold;color:#1E4632;margin:12px 0">{codigo}</p>'
        "<p>Ele vale por 15 minutos. Se não foi você quem pediu, ignore esta mensagem.</p>",
    )
    return assunto, texto, html


def montar_concluido(nome: str, municipio: str):
    assunto = f"Termo de Adesão assinado — {municipio}"
    texto = (
        f"Olá, {nome}.\n\nAs assinaturas por e-mail do Termo de Adesão de {municipio} foram concluídas. "
        "O PDF assinado, com a folha de comprovação, segue em anexo.\n"
    )
    html = _caixa(
        "Termo assinado",
        f"<p>Olá, <strong>{_html.escape(nome)}</strong>.</p>"
        f"<p>As assinaturas por e-mail do Termo de Adesão de <strong>{_html.escape(municipio)}</strong> foram concluídas. "
        "O PDF assinado, com a folha de comprovação, segue em anexo.</p>",
    )
    return assunto, texto, html


def montar_comunicado(nome: str, titulo: str, mensagem: str, link: str | None, quem_enviou: str, link_sistema: str | None = None):
    """Retorna (assunto, texto, html) de um comunicado do Canal de Comunicação.
    `link_sistema`: para quem também recebe no sistema (coordenadores e equipe de apoio), avisa onde ver."""
    titulo = " ".join((titulo or "").split())  # sem quebras de linha no assunto
    assunto = f"Comunicado — Projeto Valores: {titulo}"
    e = _html.escape
    texto = (
        f"Olá, {nome}.\n\n{mensagem}\n\n"
        + (f"Link: {link}\n\n" if link else "")
        + (f"Este comunicado também está no sistema: {link_sistema}\n\n" if link_sistema else "")
        + f"Enviado por {quem_enviou} — Projeto Valores Humanos (FAEC/SENAR Ceará).\n"
    )
    corpo = (
        f"<p>Olá, <strong>{e(nome)}</strong>.</p>"
        f'<p style="line-height:1.55">{e(mensagem).replace(chr(10), "<br>")}</p>'
        + (
            f'<p style="font-size:13px;color:#6E6555">Este comunicado também está no sistema: '
            f'<a href="{e(link_sistema, quote=True)}">abrir Comunicados</a>.</p>'
            if link_sistema else ""
        )
        + f'<p style="font-size:13px;color:#6E6555">Enviado por {e(quem_enviou)}.</p>'
    )
    html = _caixa(e(titulo), corpo, "Abrir link" if link else None, e(link, quote=True) if link else None)
    return assunto, texto, html


def montar_lembrete(nome: str, municipio: str, pendencias: list, link_sistema: str):
    """(assunto, texto, html) do lembrete de entregas atrasadas."""
    assunto = "Projeto Valores: você tem entregas pendentes"
    e = _html.escape
    lista = "\n".join(f"- {p}" for p in pendencias)
    texto = (
        f"Olá, {nome}.\n\nEm {municipio} ainda falta:\n{lista}\n\n"
        f"Acesse o sistema para enviar: {link_sistema}\n"
    )
    corpo = (
        f"<p>Olá, <strong>{e(nome)}</strong>.</p>"
        f"<p>Em <strong>{e(municipio)}</strong> ainda falta:</p>"
        "<ul>" + "".join(f"<li>{e(p)}</li>" for p in pendencias) + "</ul>"
    )
    return assunto, texto, _caixa("Entregas pendentes", corpo, "Acessar o sistema", e(link_sistema, quote=True))


def montar_compromisso_assinado(nome: str, municipio: str):
    assunto = f"Termo de Compromisso assinado - {municipio}"
    texto = (
        f"Olá, {nome}.\n\nSeu Termo de Compromisso como coordenador(a) do Projeto Valores em {municipio} foi assinado. "
        "O PDF segue em anexo.\n"
    )
    html = _caixa(
        "Termo de Compromisso assinado",
        f"<p>Olá, <strong>{_html.escape(nome)}</strong>.</p>"
        f"<p>Seu Termo de Compromisso como coordenador(a) do Projeto Valores em <strong>{_html.escape(municipio)}</strong> foi assinado. "
        "O PDF segue em anexo.</p>",
    )
    return assunto, texto, html


def montar_convite_compromisso(nome: str, municipio: str, email_login: str, link: str, quem_enviou: str):
    assunto = f"Seu acesso ao Projeto Valores - {municipio}: assine o Termo de Compromisso"
    texto = (
        f"Olá, {nome}.\n\n{quem_enviou} cadastrou você como coordenador(a) do Projeto Valores em {municipio}.\n"
        f"Entre com este e-mail ({email_login}) e a senha informada pela administração e assine o Termo de Compromisso:\n{link}\n"
    )
    html = _caixa(
        "Você é o(a) novo(a) coordenador(a)",
        f"<p>Olá, <strong>{_html.escape(nome)}</strong>.</p>"
        f"<p>{_html.escape(quem_enviou)} cadastrou você como coordenador(a) do Projeto Valores em <strong>{_html.escape(municipio)}</strong>.</p>"
        f"<p>Entre com este e-mail (<strong>{_html.escape(email_login)}</strong>) e a senha informada pela administração. "
        "O primeiro passo é ler e assinar o <strong>Termo de Compromisso</strong>.</p>",
        "Assinar o Termo de Compromisso",
        link,
    )
    return assunto, texto, html
