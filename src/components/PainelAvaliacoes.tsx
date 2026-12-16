"use client";

import { useEffect, useMemo, useState } from "react";
import { TituloPagina, Indicador } from "@/components/TituloPagina";
import { apiGet } from "@/lib/api";
import { Paginacao } from "@/components/Paginacao";
import { BuildingIcon, MapPinIcon, HeartIcon } from "@/components/icons";
import type { Bloco, Pergunta } from "@/lib/avaliacaoPerguntas";
import qrcode from "qrcode-generator";

export type Linha = { municipio: string; escola: string; coordenador: string; respostas: Record<string, any>; concluida_em: string | null };

const rotuloOpcao = (p: Pergunta, v: string) =>
  p.tipo === "unica" ? p.opcoes.find((o) => o.valor === v)?.rotulo ?? v : p.tipo === "grade" ? p.escala.find((o) => o.valor === v)?.rotulo ?? v : v;

type Seg = { rotulo: string; n: number; cor: string };

const VERDE = "#2F9E62";
const pct = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);

// pergunta de escolha: cada resposta numa linha, com o texto ao lado da barra (só aparecem as respostas escolhidas)
function PerguntaUnica({ p, linhas }: { p: Extract<Pergunta, { tipo: "unica" }>; linhas: Linha[] }) {
  const total = linhas.length;
  const todas = p.opcoes.map((o) => ({ rotulo: o.rotulo, n: linhas.filter((l) => l.respostas[p.id] === o.valor).length }));
  const escolhidas = todas.filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
  const vazias = todas.filter((x) => x.n === 0);
  return (
    <div className="flex h-full flex-col rounded-xl border border-black/5 bg-white p-4">
      <p className="text-sm font-bold leading-snug text-brand-dark">{p.texto}</p>
      <ul className="mt-4 flex-1 space-y-3.5">
        {escolhidas.map((x) => (
          <li key={x.rotulo}>
            <div className="flex items-start justify-between gap-3 text-sm">
              <span className="font-semibold leading-snug text-brand-dark">{x.rotulo}</span>
              <span className="shrink-0 rounded-md bg-[#E3F4EA] px-1.5 py-0.5 text-xs font-bold text-[#17613B]">{pct(x.n, total)}% · {x.n}</span>
            </div>
            <div className="mt-1.5 h-3 overflow-hidden rounded-full bg-black/[0.07]"><div className="h-full rounded-full" style={{ width: `${pct(x.n, total)}%`, background: VERDE }} /></div>
          </li>
        ))}
        {escolhidas.length === 0 && <li className="text-sm text-brand-dark/60">Sem respostas.</li>}
      </ul>
      {vazias.length > 0 && escolhidas.length > 0 && (
        <details className="mt-3 border-t border-black/5 pt-2 text-xs text-brand-dark/55">
          <summary className="cursor-pointer select-none font-semibold">{vazias.length} {vazias.length === 1 ? "opção" : "opções"} sem resposta</summary>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-4">{vazias.map((x) => <li key={x.rotulo}>{x.rotulo}</li>)}</ul>
        </details>
      )}
    </div>
  );
}

// aspectos × escala: tabela em que a cor da célula mostra quantas escolas marcaram aquela resposta
function PerguntaGrade({ p, linhas }: { p: Extract<Pergunta, { tipo: "grade" }>; linhas: Linha[] }) {
  const total = linhas.length;
  return (
    <div className="rounded-xl border border-black/5 bg-white p-4">
      <p className="mb-1 text-sm font-bold text-brand-dark">{p.texto}</p>
      <p className="mb-3 text-xs text-brand-dark/55">Em cada quadrado: número de escolas e a porcentagem sobre o total. Quanto mais escuro, mais escolas marcaram.</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[40rem] border-separate border-spacing-1 text-center text-xs">
          <thead>
            <tr>
              <th />
              {p.escala.map((o) => <th key={o.valor} className="px-1 pb-1 align-bottom font-semibold leading-tight text-brand-dark/75">{o.rotulo}</th>)}
            </tr>
          </thead>
          <tbody>
            {p.itens.map((it) => (
              <tr key={it.id}>
                <th className="pr-3 text-left text-sm font-semibold text-brand-dark">{it.rotulo}</th>
                {p.escala.map((o) => {
                  const n = linhas.filter((l) => l.respostas[p.id]?.[it.id] === o.valor).length;
                  const forte = total ? n / total : 0;
                  return (
                    <td key={o.valor} className="h-12 rounded-md text-sm font-bold" style={n ? { background: `rgba(47,158,98,${0.18 + forte * 0.72})`, color: forte > 0.55 ? "#fff" : "#12331f" } : { background: "#F1F3F5", color: "#B8BEC6", fontWeight: 500 }}>
                      {n ? (<><span className="block leading-tight">{n}</span><span className="block text-[0.65rem] font-semibold leading-tight opacity-80">{pct(n, total)}%</span></>) : "·"}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// várias marcações: uma barra por opção, com a porcentagem sobre o total de respostas
function PerguntaMultipla({ p, linhas }: { p: Extract<Pergunta, { tipo: "multipla" }>; linhas: Linha[] }) {
  const total = linhas.length;
  const itens = p.opcoes.map((o) => ({ rotulo: o.rotulo, n: linhas.filter((l) => (l.respostas[p.id] ?? []).includes(o.valor)).length })).sort((a, b) => b.n - a.n);
  return (
    <div className="flex h-full flex-col rounded-xl border border-black/5 bg-white p-4">
      <p className="text-sm font-bold leading-snug text-brand-dark">{p.texto}</p>
      <ul className="mt-4 flex-1 space-y-3.5">
        {itens.map((x) => (
          <li key={x.rotulo}>
            <div className="flex items-start justify-between gap-3 text-sm">
              <span className="font-semibold leading-snug text-brand-dark">{x.rotulo}</span>
              <span className="shrink-0 rounded-md bg-[#E3F4EA] px-1.5 py-0.5 text-xs font-bold text-[#17613B]">{pct(x.n, total)}% · {x.n}</span>
            </div>
            <div className="mt-1.5 h-3 overflow-hidden rounded-full bg-black/[0.07]"><div className="h-full rounded-full" style={{ width: `${pct(x.n, total)}%`, background: VERDE }} /></div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PerguntaNota({ p, linhas }: { p: Extract<Pergunta, { tipo: "nota" }>; linhas: Linha[] }) {
  const valores = Array.from({ length: p.ate - p.de + 1 }, (_, i) => p.de + i);
  const cont = valores.map((v) => linhas.filter((l) => Number(l.respostas[p.id]) === v && l.respostas[p.id] !== undefined).length);
  const max = Math.max(1, ...cont);
  return (
    <div className="flex h-full flex-col rounded-xl border border-black/5 bg-white p-4">
      <p className="mb-3 text-[0.8125rem] font-bold leading-snug text-brand-dark">{p.texto}</p>
      <div className="mt-auto flex h-24 items-end gap-1.5">
        {valores.map((v, i) => (
          <div key={v} className="flex flex-1 flex-col items-center justify-end gap-1">
            <span className="text-[0.65rem] font-bold text-brand-dark/70">{cont[i] || ""}</span>
            <div className="w-full rounded-t-md" style={{ height: `${(cont[i] / max) * 100}%`, minHeight: cont[i] ? 6 : 2, background: cont[i] ? "#23914f" : "#e3e6ea" }} />
            <span className="text-xs font-semibold text-brand-dark/70">{v}</span>
          </div>
        ))}
      </div>
      <p className="mt-1 flex justify-between text-[0.65rem] text-brand-dark/55"><span>{p.pontaMin}</span><span>{p.pontaMax}</span></p>
    </div>
  );
}

function PerguntaTexto({ p, linhas }: { p: Extract<Pergunta, { tipo: "texto" }>; linhas: Linha[] }) {
  const itens = linhas.filter((l) => String(l.respostas[p.id] ?? "").trim());
  return (
    <details className="group rounded-xl border border-black/5 bg-white p-4">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-bold text-brand-dark">
        <span>{p.texto}</span>
        <span className="shrink-0 rounded-full bg-black/5 px-2.5 py-0.5 text-xs font-bold text-brand-dark/70">{itens.length} resposta{itens.length === 1 ? "" : "s"} ▾</span>
      </summary>
      <ul className="mt-3 divide-y divide-black/5">
        {itens.map((l, i) => (
          <li key={i} className="py-2.5 text-sm"><p className="text-brand-dark/90">{l.respostas[p.id]}</p><p className="mt-0.5 text-xs text-brand-dark/55">{l.escola} · {l.municipio}</p></li>
        ))}
        {itens.length === 0 && <li className="py-2 text-sm text-brand-dark/60">Sem respostas.</li>}
      </ul>
    </details>
  );
}

function rotulo(p: Pergunta, v: unknown) {
  if (v === undefined || v === null || v === "") return "—";
  if (p.tipo === "unica") return p.opcoes.find((o) => o.valor === v)?.rotulo ?? String(v);
  return String(v);
}

const COR_MUDANCA: Record<string, { fundo: string; texto: string }> = {
  "1": { fundo: "#FBE3DD", texto: "#9A2E1A" },
  "2": { fundo: "#FDEBD3", texto: "#8A4B0E" },
  "3": { fundo: "#E8EBEF", texto: "#4A525C" },
  "4": { fundo: "#DDF1E5", texto: "#17613B" },
  "5": { fundo: "#BFE6CF", texto: "#0F4F2C" },
  "6": { fundo: "#F1F3F5", texto: "#7A828C" },
};

function DetalheEscola({ l, onFechar, blocos, chaveNota }: { l: Linha; onFechar: () => void; blocos: Bloco[]; chaveNota: string }) {
  const nota = l.respostas[chaveNota];
  const todas = blocos.flatMap((b) => b.perguntas);
  const numero = (id: string) => todas.findIndex((x) => x.id === id) + 2; // a pergunta 1 é a escola
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onFechar}>
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="relative bg-gradient-to-r from-[color-mix(in_srgb,var(--tab-cor,#4F5BD5)_68%,black)] to-[var(--tab-cor,#4F5BD5)] px-5 py-4 text-white sm:px-6">
          <button type="button" onClick={onFechar} className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full bg-white/20 text-sm font-bold hover:bg-white/30" aria-label="Fechar">✕</button>
          <p className="text-xs font-semibold uppercase tracking-wide text-white/75">Avaliação do coordenador</p>
          <h2 className="mt-0.5 pr-10 text-xl font-extrabold leading-tight">{l.escola}</h2>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-semibold">
            <span className="rounded-full bg-white/20 px-3 py-1">📍 {l.municipio}</span>
            <span className="rounded-full bg-white/20 px-3 py-1">👤 {l.coordenador}</span>
            {l.concluida_em && <span className="rounded-full bg-white/20 px-3 py-1">Enviada em {new Date(l.concluida_em).toLocaleDateString("pt-BR")}</span>}
            {nota !== undefined && <span className="ml-auto rounded-full bg-white px-3 py-1 text-[#3A44A8]">Nota para continuar: {nota} / 10</span>}
          </div>
        </div>

        <div className="space-y-7 overflow-y-auto px-5 py-5 sm:px-8">
          {blocos.map((bl, n) => (
            <section key={bl.id}>
              <h3 className="mb-1 flex items-center gap-2.5 border-b-2 border-[var(--tab-cor,#4F5BD5)]/20 pb-2 text-base font-extrabold text-brand-dark"><span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#4F5BD5] text-sm text-white">{n + 1}</span>{bl.titulo.replace(/^Bloco \d — /, "")}</h3>
              <div className="divide-y divide-black/[0.06]">
                {bl.perguntas.map((p) => (
                  <div key={p.id} className="grid gap-x-5 gap-y-1.5 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
                    <p className="flex gap-2 text-sm leading-snug text-brand-dark/65"><span className="shrink-0 font-extrabold text-[var(--tab-cor,#4F5BD5)]">{numero(p.id)}.</span>{p.texto}</p>
                    <div>
                      {p.tipo === "unica" && <p className="text-[0.95rem] font-bold leading-snug text-brand-dark">{rotulo(p, l.respostas[p.id])}</p>}
                      {p.tipo === "grade" && (
                        <ul className="overflow-hidden rounded-lg border border-black/5">
                          {p.itens.map((it, i) => {
                            const v = l.respostas[p.id]?.[it.id];
                            const c = COR_MUDANCA[v] ?? COR_MUDANCA["6"];
                            return (
                              <li key={it.id} className={`flex items-center justify-between gap-3 px-3 py-2 text-sm ${i % 2 ? "bg-black/[0.03]" : ""}`}>
                                <span className="text-brand-dark/80">{it.rotulo}</span>
                                <span className="w-44 shrink-0 rounded-md px-2 py-1 text-center text-xs font-bold" style={{ background: c.fundo, color: c.texto }}>{p.escala.find((o) => o.valor === v)?.rotulo ?? "—"}</span>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                      {p.tipo === "texto" && <blockquote className="whitespace-pre-wrap rounded-lg border-l-4 border-[var(--tab-cor,#4F5BD5)]/60 bg-[#F4F5FD] px-4 py-3 text-sm text-brand-dark">{l.respostas[p.id] || "—"}</blockquote>}
                      {p.tipo === "nota" && (
                        <div className="flex items-center gap-3">
                          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#2F9E62] text-lg font-extrabold text-white">{l.respostas[p.id] ?? "—"}</span>
                          <span className="text-xs text-brand-dark/60">{p.pontaMin}<br />{p.pontaMax}</span>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

// separa as perguntas em grupos seguidos: cartões comuns (que dividem a linha) e cartões largos (tabela e textos)
function grupos(perguntas: Pergunta[]) {
  const saida: { largo: boolean; itens: Pergunta[] }[] = [];
  for (const p of perguntas) {
    const largo = p.tipo === "grade" || p.tipo === "texto";
    const ultimo = saida[saida.length - 1];
    if (ultimo && ultimo.largo === largo) ultimo.itens.push(p);
    else saida.push({ largo, itens: [p] });
  }
  return saida;
}

// Ícone no lugar da foto da escola e cor da nota por faixa (8-10 verde, 6-7 amarelo, 0-5 vermelho)
function EscolaCelula({ nome, sub }: { nome: string; sub?: string }) {
  return (
    <div className="flex items-center gap-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--tab-fundo,#E8EAFB)] text-[var(--tab-cor,#4F5BD5)]"><BuildingIcon className="h-5 w-5" /></span>
      <div className="min-w-0"><p className="font-semibold text-brand-dark">{nome}</p>{sub && <p className="text-xs font-normal text-brand-dark/60">{sub}</p>}</div>
    </div>
  );
}
function corNotaChip(v: unknown) {
  const n = Number(v);
  if (v === undefined || v === "" || Number.isNaN(n)) return "bg-black/5 text-brand-dark/60";
  return n >= 8 ? "bg-[#E3F4EA] text-[#17613B]" : n >= 6 ? "bg-[#FFF3CC] text-[#7A5A00]" : "bg-[#FCE4E2] text-[#A32A22]";
}

// Folha para imprimir com o QR Code do formulário (gerado no próprio navegador)
function imprimirQrCode(url: string, publico: string, instrucao: string) {
  const janela = window.open("", "_blank");
  if (!janela) return false;
  const qr = qrcode(0, "M");
  qr.addData(url);
  qr.make();
  const logo = (arquivo: string) => `${window.location.origin}/${arquivo}`;
  janela.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>QR Code - ${publico}</title><style>
    @page { size: A4; margin: 16mm; }
    body { font-family: Arial, sans-serif; text-align: center; color: #12352a; margin: 0; padding: 24px; }
    header { display: flex; justify-content: space-between; align-items: center; }
    header img { height: 70px; }
    h1 { font-size: 30px; margin: 40px 0 4px; }
    h2 { font-size: 24px; margin: 0; color: #1f7a4d; }
    .qr { width: 110mm; height: 110mm; margin: 32px auto; display: block; image-rendering: pixelated; }
    p { font-size: 20px; margin: 8px 0; }
    .link { font-size: 14px; word-break: break-all; color: #555; margin-top: 24px; }
  </style></head><body>
    <header><img src="${logo("logo-sistema-header.png")}" alt=""><img src="${logo("logo-valores-hd.png")}" alt=""></header>
    <h1>Pesquisa de Satisfação</h1><h2>${publico}</h2>
    <img class="qr" src="${qr.createDataURL(10, 0)}" alt="QR Code">
    <p><b>Aponte a câmera do celular para o código</b></p>
    <p>${instrucao}</p>
    <p class="link">${url}</p>
  </body></html>`);
  janela.document.close();
  janela.onload = () => janela.print();
  return true;
}

// Link do formulário, para o administrador copiar e enviar
function LinkFormulario({ caminho, pdf, aviso, publico, instrucao }: { caminho: string; pdf: string; aviso?: string; publico: string; instrucao: string }) {
  const [url, setUrl] = useState(caminho);
  const [copiado, setCopiado] = useState(false);
  useEffect(() => { setUrl(window.location.origin + caminho); }, [caminho]);
  async function copiar() {
    try { await navigator.clipboard.writeText(url); setCopiado(true); setTimeout(() => setCopiado(false), 2000); } catch { /* sem permissão: o link continua visível para copiar à mão */ }
  }
  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-brand/20 bg-brand/5 px-4 py-3 text-sm">
      <span className="font-bold text-brand-dark">Link do formulário:</span>
      <a href={url} target="_blank" rel="noreferrer" className="break-all font-semibold text-brand underline">{url}</a>
      <button type="button" onClick={copiar} className="rounded-lg bg-brand px-3 py-1.5 text-xs font-bold text-white hover:bg-brand-dark">{copiado ? "Copiado!" : "Copiar link"}</button>
      <a href={pdf} target="_blank" rel="noreferrer" className="rounded-lg border border-brand/30 bg-white px-3 py-1.5 text-xs font-bold text-brand hover:bg-brand/5">Ver perguntas (PDF)</a>
      <button type="button" onClick={() => { if (!imprimirQrCode(url, publico, instrucao)) alert("O navegador bloqueou a nova janela. Libere os pop-ups deste site."); }} className="rounded-lg border border-brand/30 bg-white px-3 py-1.5 text-xs font-bold text-brand hover:bg-brand/5">QR Code</button>
      {aviso && <span className="text-xs text-brand-dark/60">{aviso}</span>}
    </div>
  );
}

type Props = { blocos: Bloco[]; endpoint: string; titulo: string; descricao: string; chaveNota: string; arquivoCsv: string; familias?: boolean; professores?: boolean };

export function PainelAvaliacoes({ blocos, endpoint, titulo, descricao, chaveNota, arquivoCsv, familias: soFamilias = false, professores = false }: Props) {
  const familias = soFamilias || professores; // os dois são formulários públicos, sem nome: a lista é por escola
  const todas = useMemo(() => blocos.flatMap((b) => b.perguntas), [blocos]);
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [municipio, setMunicipio] = useState("");
  const [escolaSel, setEscolaSel] = useState(""); // só nas avaliações das famílias: ver os gráficos de uma escola
  const [aba, setAba] = useState<"escola" | "geral">("escola");
  const [aberta, setAberta] = useState<Linha | null>(null);
  const [pagina, setPagina] = useState(1);
  const [busca, setBusca] = useState("");
  const [porPagina, setPorPagina] = useState(10);

  useEffect(() => {
    apiGet(endpoint).then((r) => setLinhas(r.respostas ?? [])).catch((e) => setErro(e?.message || "Não foi possível carregar.")).finally(() => setCarregando(false));
  }, []);

  const municipios = useMemo(() => [...new Set(linhas.map((l) => l.municipio))].sort((a, b) => a.localeCompare(b, "pt-BR")), [linhas]);
  const visiveis = useMemo(() => linhas.filter((l) => (!municipio || l.municipio === municipio) && (!escolaSel || l.escola === escolaSel)), [linhas, municipio, escolaSel]);

  const lerNota = (v: unknown) => (v === undefined || v === null || v === "" ? NaN : Number(v)); // vazio não vira nota 0
  const notas = visiveis.map((l) => lerNota(l.respostas[chaveNota])).filter((n) => !Number.isNaN(n));
  const media = notas.length ? (notas.reduce((a, b) => a + b, 0) / notas.length).toFixed(1).replace(".", ",") : "—";

  function exportar() {
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""').replace(/\r?\n/g, " ")}"`;
    const cab = ["Município", "Escola", "Coordenador", ...todas.flatMap((p) => p.tipo === "grade" ? p.itens.map((i) => `${p.texto} — ${i.rotulo}`) : [p.texto])];
    const corpo = visiveis.map((l) => [l.municipio, l.escola, l.coordenador, ...todas.flatMap((p) => p.tipo === "grade" ? p.itens.map((i) => rotuloOpcao(p, l.respostas[p.id]?.[i.id] ?? "")) : [p.tipo === "multipla" ? (l.respostas[p.id] ?? []).map((v: string) => p.opcoes.find((o) => o.valor === v)?.rotulo ?? v).join(", ") : p.tipo === "unica" ? rotuloOpcao(p, l.respostas[p.id] ?? "") : l.respostas[p.id] ?? ""])]);
    const csv = "﻿" + [cab, ...corpo].map((r) => r.map(esc).join(";")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = arquivoCsv;
    a.click();
  }

  return (
    <div className="max-w-[112.5rem] p-4 sm:p-8">
      <div className="rounded-2xl border border-black/5 bg-white p-4 shadow-sm sm:p-5">
        <TituloPagina descricao={descricao} acao={<Indicador valor={visiveis.length} rotulo={familias ? "respostas" : "avaliações"} />}>{titulo}</TituloPagina>
        <LinkFormulario caminho={professores ? "/professores" : soFamilias ? "/familias" : "/avaliacao"} pdf={`/questionarios/questionario-${professores ? "professores" : soFamilias ? "familias" : "coordenadores"}.pdf`} aviso={familias ? "Abre sem login." : "O coordenador precisa entrar com o login dele."} publico={professores ? "Professores" : soFamilias ? "Famílias" : "Coordenadores"} instrucao={familias ? "Leva poucos minutos e não pedimos nome nem CPF." : "Entre com o seu login de coordenador."} />

        {carregando ? null : erro ? <p className="mt-4 text-sm text-red-700">{erro}</p> : linhas.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-black/10 p-6 text-center text-sm text-brand-dark/70">Nenhuma avaliação enviada ainda.</p>
        ) : (
          <div className="mt-5 space-y-5">
            {escolaSel && (
              <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-[#3A44A8]/20 bg-[var(--tab-fundo,#E8EAFB)] px-5 py-4">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-[#3A44A8]"><BuildingIcon className="h-6 w-6" /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold uppercase tracking-wide text-[#3A44A8]/80">Escola selecionada</p>
                  <p className="text-lg font-extrabold leading-tight text-brand-dark">{escolaSel}</p>
                </div>
                <button type="button" onClick={() => { setEscolaSel(""); setAba("escola"); }} className="inline-flex items-center gap-1.5 rounded-lg border border-[#3A44A8]/30 bg-white px-4 py-2.5 text-sm font-bold text-[#3A44A8] hover:bg-white/70">← Voltar para as escolas</button>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <select value={municipio} onChange={(e) => { setMunicipio(e.target.value); setPagina(1); }} className="rounded-lg border border-black/10 bg-white px-3 py-2.5 text-sm">
                <option value="">Todos os municípios</option>
                {municipios.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
              <div className="flex flex-wrap gap-2"><button type="button" onClick={exportar} className="rounded-lg bg-brand px-4 py-2.5 text-sm font-bold text-white hover:bg-brand-dark">Exportar para planilha</button></div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              {[
                { cor: "#4F5BD5", Icone: BuildingIcon, valor: String(visiveis.length), rotulo: professores ? "professores responderam" : familias ? "famílias responderam" : "escolas avaliadas", extra: null as number | null },
                { cor: "#14909E", Icone: MapPinIcon, valor: String(new Set(visiveis.map((l) => l.municipio)).size), rotulo: "municípios com avaliação", extra: null },
                { cor: notas.length && Number(media.replace(",", ".")) < 5 ? "#E0702B" : "#2F9E62", Icone: HeartIcon, valor: media, rotulo: professores ? "contribuição para o desenvolvimento das crianças" : familias ? "importância da continuidade do projeto" : "nota média para continuar o projeto", extra: notas.length ? Number(media.replace(",", ".")) : null },
              ].map((c) => (
                <div key={c.rotulo} className="relative overflow-hidden rounded-2xl border border-black/5 bg-white p-4 shadow-sm">
                  <span className="absolute inset-y-0 left-0 w-1.5" style={{ background: c.cor }} aria-hidden />
                  <div className="flex items-center gap-4 pl-2">
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl" style={{ background: `${c.cor}1F`, color: c.cor }}><c.Icone className="h-6 w-6" /></span>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-baseline gap-1 text-3xl font-extrabold leading-none text-brand-dark">{c.valor}{c.extra !== null && <span className="text-sm font-bold text-brand-dark/45">/ 10</span>}</p>
                      <p className="mt-1 text-xs font-medium text-brand-dark/65">{c.rotulo}{c.extra !== null && " (0 a 10)"}</p>
                    </div>
                  </div>
                  {c.extra !== null && <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-black/10"><div className="h-full rounded-full" style={{ width: `${(c.extra / 10) * 100}%`, background: c.cor }} /></div>}
                </div>
              ))}
            </div>

            <div className="flex gap-1 border-b border-black/10">
              {([["escola", "Por escola"], ["geral", "Resumo geral"]] as const).map(([k, t]) => (
                <button key={k} type="button" onClick={() => setAba(k)} className={`-mb-px border-b-2 px-4 py-2 text-sm font-bold transition ${aba === k ? "border-[var(--tab-cor,#4F5BD5)] text-[var(--tab-cor,#4F5BD5)]" : "border-transparent text-brand-dark/60 hover:text-brand-dark"}`}>{t}</button>
              ))}
            </div>

            {aba === "escola" && familias && (() => {
              const mapa = new Map<string, { escola: string; municipio: string; n: number; soma: number; comNota: number }>();
              for (const l of linhas.filter((x) => !municipio || x.municipio === municipio)) {
                const g = mapa.get(l.escola) ?? { escola: l.escola, municipio: l.municipio, n: 0, soma: 0, comNota: 0 };
                g.n += 1;
                const nt = lerNota(l.respostas[chaveNota]);
                if (!Number.isNaN(nt)) { g.soma += nt; g.comNota += 1; }
                mapa.set(l.escola, g);
              }
              const q = busca.trim().toLowerCase();
              const todasEscolas = [...mapa.values()].sort((a, b) => b.n - a.n).filter((g) => !q || `${g.escola} ${g.municipio}`.toLowerCase().includes(q));
              const paginaAtual = Math.min(pagina, Math.max(1, Math.ceil(todasEscolas.length / porPagina)));
              const daPagina = todasEscolas.slice((paginaAtual - 1) * porPagina, paginaAtual * porPagina);
              return (
                <>
                  <input value={busca} onChange={(e) => { setBusca(e.target.value); setPagina(1); }} placeholder="Buscar escola ou município" className="w-full max-w-md rounded-lg border border-black/10 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-light/30" />
                  <div className="overflow-x-auto rounded-xl border border-black/5">
                    <table className="w-full text-sm">
                      <thead className="bg-[color-mix(in_srgb,var(--tab-cor,#1E4632)_68%,black)] text-left text-xs font-bold uppercase tracking-wide text-white">
                        <tr><th className="px-4 py-3">Escola</th><th className="px-4 py-3">Município</th><th className="px-4 py-3">{professores ? "Professores" : "Famílias"} que responderam</th><th className="px-4 py-3">{professores ? "Contribuição do projeto" : "Importância da continuidade"}</th><th className="px-4 py-3" /></tr>
                      </thead>
                      <tbody className="divide-y divide-black/5">
                        {daPagina.map((g) => (
                          <tr key={g.escola} onClick={() => { setEscolaSel(g.escola); setAba("geral"); }} className="cursor-pointer hover:bg-[var(--tab-fundo,#EEF0FF)]">
                            <td className="px-4 py-3"><EscolaCelula nome={g.escola} /></td>
                            <td className="px-4 py-3">{g.municipio}</td>
                            <td className="px-4 py-3"><span className="rounded-full bg-[var(--tab-fundo,#E8EAFB)] px-2.5 py-0.5 text-xs font-bold text-[#3A44A8]">{g.n}</span></td>
                            <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${corNotaChip(g.comNota ? g.soma / g.comNota : undefined)}`}>{g.comNota ? (g.soma / g.comNota).toFixed(1).replace(".", ",") : "—"}</span></td>
                            <td className="px-4 py-3 text-right text-xs font-bold text-[var(--tab-cor,#4F5BD5)]">Ver gráficos →</td>
                          </tr>
                        ))}
                        {todasEscolas.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-center text-brand-dark/60">Nenhuma escola encontrada.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                  <Paginacao pagina={paginaAtual} total={todasEscolas.length} porPagina={porPagina} opcoesPorPagina={[10, 25, 50, 100]} onChange={setPagina} onChangePorPagina={(v) => { setPorPagina(v); setPagina(1); }} />
                </>
              );
            })()}

            {aba === "escola" && !familias && (() => {
              const q = busca.trim().toLowerCase();
              const filtradas = q ? visiveis.filter((l) => `${l.escola} ${l.coordenador} ${l.municipio}`.toLowerCase().includes(q)) : visiveis;
              const paginaAtual = Math.min(pagina, Math.max(1, Math.ceil(filtradas.length / porPagina)));
              const daPagina = filtradas.slice((paginaAtual - 1) * porPagina, paginaAtual * porPagina);
              return (
                <>
                  <input value={busca} onChange={(e) => { setBusca(e.target.value); setPagina(1); }} placeholder="Buscar escola ou coordenador" className="w-full max-w-md rounded-lg border border-black/10 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-light/30" />
                  <div className="overflow-x-auto rounded-xl border border-black/5">
                    <table className="w-full text-sm">
                      <thead className="bg-[color-mix(in_srgb,var(--tab-cor,#1E4632)_68%,black)] text-left text-xs font-bold uppercase tracking-wide text-white">
                        <tr><th className="px-4 py-3">Escola</th><th className="px-4 py-3">Município</th><th className="px-4 py-3">Coordenador</th><th className="px-4 py-3">Nota</th><th className="px-4 py-3">Enviada em</th><th className="px-4 py-3" /></tr>
                      </thead>
                      <tbody className="divide-y divide-black/5">
                        {daPagina.map((l, i) => (
                          <tr key={i} onClick={() => setAberta(l)} className="cursor-pointer hover:bg-[var(--tab-fundo,#EEF0FF)]">
                            <td className="px-4 py-3"><EscolaCelula nome={l.escola} /></td>
                            <td className="px-4 py-3">{l.municipio}</td>
                            <td className="px-4 py-3">{l.coordenador}</td>
                            <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${corNotaChip(l.respostas[chaveNota])}`}>{l.respostas[chaveNota] ?? "—"}</span></td>
                            <td className="px-4 py-3 text-brand-dark/70">{l.concluida_em ? new Date(l.concluida_em).toLocaleDateString("pt-BR") : "—"}</td>
                            <td className="px-4 py-3 text-right text-xs font-bold text-[var(--tab-cor,#4F5BD5)]">Ver respostas →</td>
                          </tr>
                        ))}
                        {filtradas.length === 0 && <tr><td colSpan={6} className="px-4 py-6 text-center text-brand-dark/60">Nenhuma avaliação encontrada.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                  <Paginacao pagina={paginaAtual} total={filtradas.length} porPagina={porPagina} opcoesPorPagina={[10, 25, 50, 100]} onChange={setPagina} onChangePorPagina={(v) => { setPorPagina(v); setPagina(1); }} />
                </>
              );
            })()}

            {aba === "geral" && (
              <div className="space-y-8">
            {blocos.map((bl, n) => (
              <section key={bl.id} className="space-y-3">
                <h2 className="flex items-center gap-3 rounded-xl bg-[color-mix(in_srgb,var(--tab-cor,#4F5BD5)_68%,black)] px-4 py-2.5 text-base font-semibold text-white shadow-sm"><span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/20 text-sm font-bold text-white">{n + 1}</span>{bl.titulo}</h2>
                {grupos(bl.perguntas).map((g, gi) =>
                  g.largo ? (
                    <div key={gi} className="space-y-3">
                      {g.itens.map((p) => (p.tipo === "grade" ? <PerguntaGrade key={p.id} p={p} linhas={visiveis} /> : p.tipo === "texto" ? <PerguntaTexto key={p.id} p={p} linhas={visiveis} /> : null))}
                    </div>
                  ) : (
                    <div key={gi} className="grid items-stretch gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 24rem), 1fr))" }}>
                      {g.itens.map((p) => (p.tipo === "unica" ? <PerguntaUnica key={p.id} p={p} linhas={visiveis} /> : p.tipo === "multipla" ? <PerguntaMultipla key={p.id} p={p} linhas={visiveis} /> : p.tipo === "nota" ? <PerguntaNota key={p.id} p={p} linhas={visiveis} /> : null))}
                    </div>
                  ),
                )}
              </section>
            ))}
              </div>
            )}
          </div>
        )}
      </div>
      {aberta && !familias && <DetalheEscola l={aberta} onFechar={() => setAberta(null)} blocos={blocos} chaveNota={chaveNota} />}
    </div>
  );
}
