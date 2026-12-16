"use client";

import { useState } from "react";
import { API_BASE, apiGet } from "@/lib/api";
import { supabaseBrowser } from "@/lib/supabaseBrowserClient";
import { BLOCOS, type Pergunta } from "@/lib/avaliacaoPerguntas";
import { BLOCOS_FAMILIAS } from "@/lib/avaliacaoFamiliasPerguntas";
import { BLOCOS_PROFESSORES } from "@/lib/avaliacaoProfessoresPerguntas";

type Resp = Record<string, any>;
type Municipio = { municipio_id: number; municipio: string; coordenador: string | null; adesao_status: string; escolas: { id: string; nome: string; professores: number; infantil_3: number; infantil_4: number; infantil_5: number }[] };
type Avaliada = { municipio: string; coord: Resp | null; familias: Resp[]; professores?: Resp[] };
type Acao = { titulo: string; tipo: string; data: string | null; drive_file_id: string | null; drive_file_link: string | null; link_externo: string | null };
type Extra = { edicao: string; frequencia: Record<string, { professores: number; presencas: number[] }>; acoes: Record<string, Acao[]> };
type Dados = { municipios: Municipio[]; avaliadas: Avaliada[]; extra: Extra };

const dataBR = (d: string | null) => (d ? d.slice(0, 10).split("-").reverse().join("/") : "");
const soma = (l: number[]) => l.reduce((a, b) => a + b, 0);
type Secao = { titulo: string; cab: string[]; linhas: (string | number)[][]; larguras?: number[]; vazio?: string };

const grade = (blocos: { perguntas: Pergunta[] }[], id: string) => blocos.flatMap((b) => b.perguntas).find((p) => p.id === id) as Extract<Pergunta, { tipo: "grade" }>;

// uma linha por público: quantas respostas, % que vê melhora (4 e 5; 6 fica fora) e nota média de 0 a 10
function linhaPesquisa(publico: string, respostas: Resp[], idGrade: string, itens: { id: string }[], idNota: string) {
  let melhorou = 0, total = 0;
  for (const r of respostas) for (const i of itens) {
    const v = String(r?.[idGrade]?.[i.id] ?? "");
    if (!v || v === "6") continue;
    total++;
    if (v === "4" || v === "5") melhorou++;
  }
  const notas = respostas.map((r) => r?.[idNota]).filter((v) => v !== undefined && v !== "" && !Number.isNaN(Number(v))).map(Number);
  return [publico, respostas.length, total ? `${Math.round((melhorou / total) * 100)}%` : "—", notas.length ? (soma(notas) / notas.length).toFixed(1).replace(".", ",") : "—"];
}
const pesquisas = (av: Avaliada[]): Secao => ({
  titulo: "Pesquisa de Satisfação",
  cab: ["Quem respondeu", "Respostas", "Veem melhora", "Nota média (0 a 10)"],
  linhas: [
    linhaPesquisa("Coordenadores", av.flatMap((e) => (e.coord ? [e.coord] : [])), "q5", grade(BLOCOS, "q5").itens, "q11"),
    linhaPesquisa("Famílias", av.flatMap((e) => e.familias), "q5", grade(BLOCOS_FAMILIAS, "q5").itens, "q8"),
    linhaPesquisa("Professores", av.flatMap((e) => e.professores ?? []), "q4", grade(BLOCOS_PROFESSORES, "q4").itens, "q9"),
  ],
});

function numeros(m: Municipio, extra: Extra) {
  const f = extra.frequencia[String(m.municipio_id)] ?? { professores: 0, presencas: [0, 0, 0, 0] };
  return {
    escolas: m.escolas.length,
    criancas: soma(m.escolas.map((e) => e.infantil_3 + e.infantil_4 + e.infantil_5)),
    professores: f.professores,
    presencas: f.presencas,
    acoes: extra.acoes[String(m.municipio_id)] ?? [],
  };
}
function corpoMunicipio(m: Municipio, d: Dados) {
  const n = numeros(m, d.extra);
  return {
    titulo: m.municipio,
    sub: `Coordenador(a): ${m.coordenador || "—"}`,
    cartoes: [["escolas", n.escolas], ["crianças", n.criancas], ["professores", n.professores], ["ações pedagógicas", n.acoes.length]],
    secoes: [
      { titulo: "Escolas participantes", cab: ["Escola", "Professores (adesão)", "Crianças"], larguras: [4, 1.5, 1], linhas: m.escolas.map((e) => [e.nome, e.professores, e.infantil_3 + e.infantil_4 + e.infantil_5]) },
      { titulo: "Presença nas formações", cab: ["Formação", "Presentes", "Professores na lista"], linhas: n.presencas.map((p, i) => [`${i + 1}ª Formação`, p, n.professores]) },
      { titulo: "Ações pedagógicas", cab: ["Data", "Ação", "Tipo"], larguras: [1, 3, 2], vazio: "Nenhuma ação registrada.", linhas: n.acoes.map((a) => [dataBR(a.data), a.titulo, a.tipo]) },
      pesquisas(d.avaliadas.filter((a) => a.municipio === m.municipio)),
    ] as Secao[],
    fotos: n.acoes.filter((a) => a.drive_file_id).slice(0, 6).map((a) => ({ id: a.drive_file_id, titulo: a.titulo })),
  };
}

function corpoGeral(d: Dados) {
  const todos = d.municipios.map((m) => ({ m, n: numeros(m, d.extra) }));
  return {
    titulo: "Relatório geral",
    sub: "Todos os municípios participantes. Nas colunas 1ª a 4ª: professores presentes em cada formação.",
    cartoes: [["municípios", todos.length], ["escolas", soma(todos.map((x) => x.n.escolas))], ["crianças", soma(todos.map((x) => x.n.criancas))], ["professores", soma(todos.map((x) => x.n.professores))], ["ações pedagógicas", soma(todos.map((x) => x.n.acoes.length))]],
    secoes: [
      { titulo: "Municípios", cab: ["Município", "Escolas", "Professores", "1ª", "2ª", "3ª", "4ª", "Ações"], larguras: [3, 1, 1.3, 0.7, 0.7, 0.7, 0.7, 0.8], linhas: todos.map((x) => [x.m.municipio, x.n.escolas, x.n.professores, ...x.n.presencas, x.n.acoes.length]) },
      pesquisas(d.avaliadas.filter((a) => d.municipios.some((m) => m.municipio === a.municipio))),
    ] as Secao[],
    fotos: [],
  };
}

// Botão "Relatório final" da tela Entregas: gera o relatório de um município ou o geral, para imprimir ou salvar em PDF.
export function RelatorioFinal() {
  const [aberto, setAberto] = useState(false);
  const [dados, setDados] = useState<Dados | null>(null);
  const [escolhido, setEscolhido] = useState("");
  const [erro, setErro] = useState("");
  const [gerando, setGerando] = useState(false);
  const [pdf, setPdf] = useState<{ url: string; nome: string } | null>(null);

  function fecharPdf() {
    if (pdf) URL.revokeObjectURL(pdf.url);
    setPdf(null);
  }

  async function abrir() {
    setAberto(true); setErro(""); setDados(null);
    try {
      const [p, a, extra] = await Promise.all([apiGet("/api/admin/relatorio-participantes"), apiGet("/api/admin/decisao"), apiGet("/api/admin/relatorio-final")]);
      setDados({ municipios: (p.municipios as Municipio[]).filter((m) => m.adesao_status === "aprovada"), avaliadas: a.escolas ?? [], extra });
    } catch (e: any) { setErro(e?.message || "Não foi possível carregar."); }
  }

  async function gerar() {
    if (!dados) return;
    const m = dados.municipios.find((x) => String(x.municipio_id) === escolhido);
    setGerando(true); setErro("");
    try {
      const { data } = await supabaseBrowser.auth.getSession();
      const res = await fetch(`${API_BASE}/api/admin/relatorio-final/pdf`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` },
        body: JSON.stringify({ edicao: dados.extra.edicao, ...(m ? corpoMunicipio(m, dados) : corpoGeral(dados)) }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Erro ${res.status}`);
      setPdf({ url: URL.createObjectURL(await res.blob()), nome: `Relatorio final - ${m ? m.municipio : "Geral"}.pdf` });
      setAberto(false);
    } catch (e: any) {
      setErro(e?.message || "Não foi possível gerar o PDF.");
    }
    setGerando(false);
  }

  return (
    <>
      <button type="button" onClick={abrir} className="rounded-lg border border-brand px-4 py-2.5 text-sm font-bold text-brand-dark hover:bg-brand/10">Relatório final</button>
      {aberto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-brand-dark/40 p-4" onClick={() => setAberto(false)}>
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-bold text-brand-dark">Relatório final</h2>
            {!dados && !erro && <p className="mt-3 text-sm text-brand-dark/70">Carregando...</p>}
            {dados && (dados.municipios.length === 0 ? (
              <p className="mt-3 text-sm text-brand-dark/75">Ainda não há município com adesão aprovada nesta edição.</p>
            ) : (
              <select value={escolhido} onChange={(e) => setEscolhido(e.target.value)} className="mt-3 w-full rounded-lg border border-black/10 bg-white px-3 py-2.5 text-sm" aria-label="Relatório">
                <option value="">Geral (todos os municípios)</option>
                {dados.municipios.map((m) => <option key={m.municipio_id} value={String(m.municipio_id)}>{m.municipio}</option>)}
              </select>
            ))}
            {erro && <p className="mt-3 text-sm text-red-700">{erro}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setAberto(false)} className="rounded-lg border border-black/10 px-4 py-2 text-sm font-semibold text-brand-dark hover:bg-black/5">Fechar</button>
              <button type="button" disabled={!dados?.municipios.length || gerando} onClick={gerar} className="rounded-lg bg-brand px-4 py-2 text-sm font-bold text-white disabled:opacity-40">{gerando ? "Gerando..." : "Gerar PDF"}</button>
            </div>
          </div>
        </div>
      )}
      {pdf && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-brand-dark/60 p-3" onClick={fecharPdf}>
          <div className="flex h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <h2 className="text-lg font-bold text-brand-dark">{pdf.nome.replace(".pdf", "")}</h2>
              <div className="flex gap-2">
                <a href={pdf.url} download={pdf.nome} className="rounded-lg bg-brand px-4 py-2 text-sm font-bold text-white hover:bg-brand-dark">Baixar PDF</a>
                <button type="button" onClick={fecharPdf} className="rounded-lg border border-black/10 px-4 py-2 text-sm font-semibold text-brand-dark hover:bg-black/5">Fechar</button>
              </div>
            </div>
            <iframe src={`${pdf.url}#view=FitH&navpanes=0`} title="Relatório final" className="min-h-0 w-full flex-1 border-0 bg-black/5" />
          </div>
        </div>
      )}
    </>
  );
}
