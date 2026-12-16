"""PDF do relatório final (um município ou o geral). O conteúdo chega pronto da tela; aqui só se desenha."""

import io
import os

from fpdf import FPDF
from fpdf.fonts import FontFace

from lib.termo_pdf import CINZA, RAIZ, VERDE_ESCURO, _t

FUNDO_VERDE = (232, 245, 238)
ZEBRA = (246, 250, 247)
LINHA = (207, 230, 216)
AMARELO, LARANJA, VERDE_CLARO = (255, 179, 0), (255, 122, 69), (61, 190, 139)
# uma cor por cartão: (fundo claro, destaque)
CORES = [((227, 244, 245), (15, 116, 128)), ((253, 240, 226), (185, 99, 25)), ((241, 233, 247), (122, 72, 160)),
         ((232, 246, 238), (31, 122, 72)), ((229, 240, 251), (30, 93, 158)), ((251, 232, 240), (176, 50, 100))]


class _Relatorio(FPDF):
    cabecalho = ""

    def _logo(self, arquivo, x, y, altura):
        try:
            self.image(os.path.join(RAIZ, "public", arquivo), x=x, y=y, h=altura)
        except Exception:  # noqa: BLE001 - logo faltando não impede o relatório
            pass

    def header(self):
        # faixa de três cores no topo, logos dos dois lados e o nome do relatório no meio
        for i, cor in enumerate((AMARELO, LARANJA, VERDE_CLARO)):
            self.set_fill_color(*cor)
            self.rect(i * self.w / 3, 0, self.w / 3 + 0.2, 2.5, style="F")
        self._logo("logo-valores-termo.png", self.l_margin, 6, 15)
        self._logo("logo-senar-termo.png", self.w - self.r_margin - 13.5 * 370 / 140, 7, 13.5)
        self.set_xy(self.l_margin, 9)
        self.set_font("Helvetica", "B", 12)
        self.set_text_color(*VERDE_ESCURO)
        self.cell(0, 5, _t("RELATÓRIO FINAL"), align="C", new_x="LMARGIN", new_y="NEXT")
        self.set_font("Helvetica", "", 9)
        self.set_text_color(*CINZA)
        self.cell(0, 5, self.cabecalho, align="C")
        self.set_draw_color(*LINHA)
        self.set_line_width(0.4)
        self.line(self.l_margin, 24, self.w - self.r_margin, 24)
        self.set_line_width(0.2)
        self.set_y(29)

    def footer(self):
        self.set_y(-12)
        self.set_font("Helvetica", "", 8)
        self.set_text_color(*CINZA)
        self.cell(0, 6, _t(f"Página {self.page_no()} de {{nb}}"), align="R")


def gerar_pdf_relatorio(dados: dict, fotos: list) -> bytes:
    """`fotos`: lista de (bytes_da_imagem, legenda)."""
    pdf = _Relatorio(format="A4")
    edicao = str(dados.get("edicao") or "")
    pdf.cabecalho = _t("Projeto Valores · SENAR Ceará" + (f" · {edicao}" if edicao else ""))
    pdf.set_margins(14, 12, 14)
    pdf.set_auto_page_break(True, margin=15)
    pdf.add_page()

    # faixa verde com o nome do município (ou "Relatório geral")
    y = pdf.get_y()
    sub = _t(dados.get("sub"))
    pdf.set_font("Helvetica", "", 9)
    linhas_sub = len(pdf.multi_cell(pdf.epw - 12, 4.5, sub, dry_run=True, output="LINES"))
    altura_faixa = 15 + 4.5 * linhas_sub
    pdf.set_fill_color(*VERDE_ESCURO)
    pdf.rect(pdf.l_margin, y, pdf.epw, altura_faixa, style="F", round_corners=True, corner_radius=3)
    pdf.set_xy(pdf.l_margin + 6, y + 3)
    pdf.set_font("Helvetica", "B", 18)
    pdf.set_text_color(255, 255, 255)
    pdf.cell(pdf.epw - 12, 9, _t(dados.get("titulo")))
    pdf.set_xy(pdf.l_margin + 6, y + 12)
    pdf.set_font("Helvetica", "", 9)
    pdf.set_text_color(214, 236, 224)
    pdf.multi_cell(pdf.epw - 12, 4.5, sub)
    pdf.set_xy(pdf.l_margin, y + altura_faixa + 3)

    cartoes = (dados.get("cartoes") or [])[:6]
    if cartoes:
        largura = (pdf.epw - 3 * (len(cartoes) - 1)) / len(cartoes)
        y = pdf.get_y()
        for i, (rotulo, valor) in enumerate(cartoes):
            x = pdf.l_margin + i * (largura + 3)
            fundo, destaque = CORES[i % len(CORES)]
            pdf.set_fill_color(*fundo)
            pdf.rect(x, y, largura, 19, style="F", round_corners=True, corner_radius=2.5)
            pdf.set_xy(x, y + 2.5)
            pdf.set_font("Helvetica", "B", 18)
            pdf.set_text_color(*destaque)
            pdf.cell(largura, 9, _t(valor), align="C")
            pdf.set_xy(x, y + 12)
            pdf.set_font("Helvetica", "", 8)
            pdf.set_text_color(70, 70, 70)
            pdf.cell(largura, 5, _t(rotulo), align="C")
        pdf.set_xy(pdf.l_margin, y + 20)

    def titulo(texto, espaco=45):
        if pdf.get_y() > pdf.h - espaco:  # não deixa o título sozinho no fim da folha
            pdf.add_page()
        pdf.ln(4)
        pdf.set_fill_color(*VERDE_CLARO)
        pdf.rect(pdf.l_margin, pdf.get_y() + 1, 1.6, 5.5, style="F")
        pdf.set_x(pdf.l_margin + 4)
        pdf.set_font("Helvetica", "B", 12)
        pdf.set_text_color(*VERDE_ESCURO)
        pdf.cell(0, 7.5, _t(texto), new_x="LMARGIN", new_y="NEXT")
        pdf.ln(1)

    for secao in dados.get("secoes") or []:
        titulo(secao.get("titulo"))
        cab, linhas = secao.get("cab") or [], secao.get("linhas") or []
        pdf.set_font("Helvetica", "", 9)
        pdf.set_text_color(34, 34, 34)
        if not linhas:
            pdf.multi_cell(0, 5, _t(secao.get("vazio") or "Sem informações."), new_x="LMARGIN", new_y="NEXT")
            continue
        larguras = secao.get("larguras") or [1] * len(cab)
        pdf.set_fill_color(255, 255, 255)  # linhas sem zebra ficam brancas
        pdf.set_draw_color(*LINHA)
        # 1ª coluna à esquerda; as demais (números) centralizadas
        alinhamento = ("LEFT",) + ("CENTER",) * (len(cab) - 1)
        with pdf.table(col_widths=tuple(larguras), line_height=6, padding=(0.3, 2), text_align=alinhamento,
                       borders_layout="HORIZONTAL_LINES", cell_fill_color=ZEBRA, cell_fill_mode="ROWS",
                       headings_style=FontFace(emphasis="BOLD", color=(255, 255, 255), fill_color=(47, 107, 79))) as tabela:
            for linha in [cab] + linhas:
                row = tabela.row()
                for celula in linha:
                    row.cell(_t(celula))

    if fotos:
        titulo("Fotos das ações", espaco=15 + 12 + 49)  # título e 1ª fileira juntos
        largura, altura = (pdf.epw - 8) / 3, 40
        y = pdf.get_y()
        for i, (conteudo, legenda) in enumerate(fotos):
            coluna = i % 3
            if coluna == 0:
                if i:
                    y += altura + 9
                if y + altura + 9 > pdf.h - 15:
                    pdf.add_page()
                    y = pdf.get_y()
            x = pdf.l_margin + coluna * (largura + 4)
            try:
                pdf.image(io.BytesIO(conteudo), x=x, y=y, w=largura, h=altura, keep_aspect_ratio=True)
            except Exception:  # noqa: BLE001 - imagem que não abre fica de fora
                continue
            pdf.set_xy(x, y + altura + 1)
            pdf.set_font("Helvetica", "", 7)
            pdf.set_text_color(*CINZA)
            pdf.cell(largura, 4, _t(legenda)[:45], align="C")

    return bytes(pdf.output())
