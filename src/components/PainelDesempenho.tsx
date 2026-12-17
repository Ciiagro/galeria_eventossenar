"use client";

import { useEffect, useState } from "react";
import { apiGet } from "@/lib/api";

type Situacao = "no_prazo" | "fora" | "parcial" | "nao_entregue" | "a_vencer";
type Ficha = {
  id: string; nome: string; municipio: string; escolas: number;
  documentos: { nome: string; situacao: Situacao; enviado_em: string | null }[];
  no_prazo: number; entregues: number; cobrados: number; portfolio: boolean;
  professores: number; presenca: number | null;
  acoes: number; acoes_por_escola: number | null; certificado: boolean;
};
type Edicao = { id: string; nome: string };
type Dados = { edicoes: Edicao[]; edicao: string | null; anterior: Edicao | null; coordenadores: Ficha[]; anteriores: Record<string, Ficha> };

const SITUACAO: Record<Situacao, { texto: string; cor: string }> = {
  no_prazo: { texto: "No prazo", cor: "text-green-700" },
  fora: { texto: "Fora do prazo", cor: "text-red-700" },
  parcial: { texto: "Faltam escolas", cor: "text-amber-700" },
  nao_entregue: { texto: "Não entregue", cor: "text-red-700" },
  a_vencer: { texto: "Ainda no prazo de envio", cor: "text-brand-dark/60" },
};
const pct = (v: number | null) => (v === null ? "—" : `${v}%`);
const dataBR = (d: string | null) => (d ? d.slice(0, 10).split("-").reverse().join("/") : "—");

// Relatórios e listas contados separadamente: "3 de 4" no prazo (só conta o que já foi enviado ou já venceu)
function contar(f: Ficha, prefixo: string) {
  const cobrados = f.documentos.filter((d) => d.nome.startsWith(prefixo) && d.situacao !== "a_vencer");
  const noPrazo = cobrados.filter((d) => d.situacao === "no_prazo").length;
  return { texto: cobrados.length ? `${noPrazo} de ${cobrados.length}` : "—", numero: cobrados.length ? noPrazo / cobrados.length : null };
}

const LINHAS: { rotulo: string; texto: (f: Ficha) => string; numero: (f: Ficha) => number | null }[] = [
  { rotulo: "Relatórios no prazo", texto: (f) => contar(f, "Relatório").texto, numero: (f) => contar(f, "Relatório").numero },
  { rotulo: "Listas de presença no prazo", texto: (f) => contar(f, "Lista").texto, numero: (f) => contar(f, "Lista").numero },
  { rotulo: "Portfólio entregue", texto: (f) => (f.portfolio ? "Sim" : "Não"), numero: (f) => Number(f.portfolio) },
  { rotulo: "Professores presentes nas formações", texto: (f) => pct(f.presenca), numero: (f) => f.presenca },
  { rotulo: "Ações pedagógicas", texto: (f) => String(f.acoes), numero: (f) => f.acoes },
  { rotulo: "Ações por escola", texto: (f) => (f.acoes_por_escola === null ? "—" : String(f.acoes_por_escola).replace(".", ",")), numero: (f) => f.acoes_por_escola },
  { rotulo: "Certificado do coordenador", texto: (f) => (f.certificado ? "Liberado" : "Não liberado"), numero: (f) => Number(f.certificado) },
];

// Aba "Desempenho" da tela Entregas. `busca` é a mesma caixa de pesquisa da tela.
export function PainelDesempenho({ busca = "" }: { busca?: string }) {
  const [edicao, setEdicao] = useState("");
  const [dados, setDados] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);

  useEffect(() => {
    setErro(null);
    apiGet(`/api/admin/desempenho${edicao ? `?ciclo_id=${edicao}` : ""}`).then(setDados).catch((e) => setErro(e.message));
  }, [edicao]);

  const ficha = dados?.coordenadores.find((c) => c.id === aberto) ?? null;
  const antes = ficha ? dados?.anteriores[ficha.id] ?? null : null;
  const nomeEdicao = dados?.edicoes.find((e) => e.id === dados.edicao)?.nome ?? "";
  const botao = "rounded-xl px-4 py-2.5 text-sm font-bold";
  const q = busca.trim().toLowerCase();
  const lista = (dados?.coordenadores ?? []).filter((c) => !q || `${c.municipio} ${c.nome}`.toLowerCase().includes(q));

  return (
    <div className="mt-4">
      {/* na impressão sai só o conteúdo, sem menu nem botões */}
      <style>{`@media print { body * { visibility: hidden; } #impressao, #impressao * { visibility: visible; } #impressao { position: absolute; left: 0; top: 0; width: 100%; } }`}</style>
        {erro && <div className="mt-4 rounded-lg bg-status-pendente/10 px-4 py-3 text-sm text-status-pendente" role="alert">{erro}</div>}
        {!dados && !erro && <p className="mt-4 text-sm text-brand-dark/75">Carregando...</p>}

        {dados && (
          <>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <label className="text-sm font-semibold text-brand-dark">
                Edição{" "}
                <select value={dados.edicao ?? ""} onChange={(e) => { setAberto(null); setEdicao(e.target.value); }} className="rounded-lg border border-black/10 bg-white px-3 py-2 text-sm">
                  {dados.edicoes.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
                </select>
              </label>
              <div className="flex gap-2">
                {ficha && <button type="button" onClick={() => setAberto(null)} className={`${botao} border border-black/10 hover:bg-black/5`}>Voltar</button>}
                <button type="button" onClick={() => window.print()} className={`${botao} bg-[#2678C4] text-white hover:bg-[#1F67AA]`}>Imprimir / PDF</button>
              </div>
            </div>

            <div id="impressao" className="mt-4">
              <h2 className="mb-3 hidden text-lg font-bold text-brand-dark print:block">Projeto Valores · Desempenho · {nomeEdicao}</h2>

              {!ficha && lista.length === 0 && <p className="text-sm text-brand-dark/75">Nenhum coordenador com adesão aprovada encontrado nesta edição.</p>}

              {!ficha && lista.length > 0 && (
                <div className="overflow-x-auto rounded-2xl border border-black/10">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-[var(--tab-fundo,#E8E6FA)]">
                      <tr>{["Coordenador", "Município", "Relatórios no prazo", "Listas no prazo", "Portfólio", "Professores presentes nas formações", "Ações", "Certificado"].map((t) => <th key={t} className="px-3 py-2.5 font-bold">{t}</th>)}</tr>
                    </thead>
                    <tbody className="divide-y divide-black/[0.07]">
                      {lista.map((c) => (
                        <tr key={c.id}>
                          <td className="px-3 py-2.5"><button type="button" onClick={() => setAberto(c.id)} className="text-left text-[0.8125rem] font-bold text-[#1F67AA] hover:underline">{c.nome}</button></td>
                          <td className="px-3 py-2.5">{c.municipio}</td>
                          <td className="px-3 py-2.5">{contar(c, "Relatório").texto}</td>
                          <td className="px-3 py-2.5">{contar(c, "Lista").texto}</td>
                          <td className="px-3 py-2.5">{c.portfolio ? "Sim" : "Não"}</td>
                          <td className="px-3 py-2.5">{pct(c.presenca)}</td>
                          <td className="px-3 py-2.5">{c.acoes}</td>
                          <td className="px-3 py-2.5">{c.certificado ? "Liberado" : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {ficha && (
                <div>
                  <p className="text-lg font-bold text-brand-dark">{ficha.nome}</p>
                  <p className="text-sm text-brand-dark/70">{ficha.municipio} · {ficha.escolas} escola(s) · {ficha.professores} professor(es)</p>
                  <table className="mt-3 w-full text-left text-sm">
                    <thead>
                      <tr className="text-brand-dark/70">
                        <th className="py-2">O que foi medido</th>
                        {antes && <th className="py-2">{dados.anterior?.nome}</th>}
                        <th className="py-2">{nomeEdicao}</th>
                        {antes && <th className="py-2">Mudança</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-black/[0.07]">
                      {LINHAS.map((l) => {
                        const a = antes ? l.numero(antes) : null;
                        const b = l.numero(ficha);
                        return (
                          <tr key={l.rotulo}>
                            <td className="py-2">{l.rotulo}</td>
                            {antes && <td className="py-2">{l.texto(antes)}</td>}
                            <td className="py-2 font-semibold">{l.texto(ficha)}</td>
                            {antes && (
                              <td className={`py-2 font-semibold ${a === null || b === null || a === b ? "text-brand-dark/60" : b > a ? "text-green-700" : "text-red-700"}`}>
                                {a === null || b === null ? "—" : a === b ? "igual" : b > a ? "▲ melhorou" : "▼ caiu"}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>

                  <p className="mt-5 text-sm font-bold text-brand-dark">Entregas</p>
                  <table className="mt-1 w-full text-left text-sm">
                    <tbody className="divide-y divide-black/[0.07]">
                      {ficha.documentos.map((d) => (
                        <tr key={d.nome}>
                          <td className="py-1.5">{d.nome}</td>
                          <td className="py-1.5">{dataBR(d.enviado_em)}</td>
                          <td className={`py-1.5 font-semibold ${SITUACAO[d.situacao].cor}`}>{SITUACAO[d.situacao].texto}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
    </div>
  );
}
