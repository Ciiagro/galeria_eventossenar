"use client";

import { useEffect, useMemo, useState } from "react";
import { AdminGuard } from "@/components/AdminGuard";
import { TituloPagina, Indicador } from "@/components/TituloPagina";
import { apiGet } from "@/lib/api";
import { LembretePendencias } from "@/components/LembretePendencias";
import { RelatorioFinal } from "@/components/RelatorioFinal";
import { PainelDesempenho } from "@/components/PainelDesempenho";
import { RodapeTabela } from "@/components/TabelaCoordenadores";
import { AlertIcon, BuildingIcon, CalendarIcon, CheckIcon, FileTextIcon, MapPinIcon, SearchIcon } from "@/components/icons";

const Ampulheta = ({ className = "h-3.5 w-3.5" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9" />
  </svg>
);

type Coluna = { nome: string; abre: string; prazo: string | null; aberto: boolean; atrasado: boolean };
type Entrega = { total: number; enviado_em: string | null; link: string | null; fora_prazo?: boolean; dias_atraso?: number; escolas?: Record<string, { enviado_em: string | null; link: string | null; fora_prazo?: boolean }> };
type Linha = { id: number | string; nome: string | null; coordenador: string | null; entregas: Record<string, Entrega>; escolas: { id: string; nome: string }[] };

const dataBR = (d: string | null) => (d ? d.slice(0, 10).split("-").reverse().join("/") : "");
const mesBR = (d: string | null) => (d ? d.slice(0, 7).split("-").reverse().join("/") : "");

export default function EntregasPage() {
  return (
    <AdminGuard>
      <Entregas />
    </AdminGuard>
  );
}

function Entregas() {
  const [dados, setDados] = useState<{ colunas: Coluna[]; municipios: Linha[] } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [mostrar, setMostrar] = useState<"todos" | "pendentes" | "no_prazo" | "fora_prazo">("todos");
  const [detalhe, setDetalhe] = useState<{ m: Linha; c: Coluna } | null>(null);
  const [pagina, setPagina] = useState(1);
  const [verTodas, setVerTodas] = useState(false);
  const [aba, setAba] = useState<"grade" | "ranking" | "desempenho">("grade");
  const [formacaoRanking, setFormacaoRanking] = useState(""); // "" = todas as formações
  const porPagina = 10;

  useEffect(() => { apiGet("/api/admin/entregas").then(setDados).catch((e) => setErro(e.message)); }, []);

  // formações agrupadas: "1ª Formação" -> [Relatório, Lista de Presença]; Portfólio sozinho
  const grupos = useMemo(() => {
    const mapa = new Map<string, Coluna[]>();
    (dados?.colunas ?? []).forEach((c) => {
      const chave = c.nome.includes(" - ") ? c.nome.split(" - ")[1] : c.nome;
      mapa.set(chave, [...(mapa.get(chave) ?? []), c]);
    });
    return [...mapa.entries()];
  }, [dados]);

  const colunas = dados?.colunas ?? [];
  // quantas escolas já foram cobertas (entrega pode ser parcial: parte das escolas agora, o resto depois)
  const cobertura = (m: Linha, c: Coluna) => {
    const e = m.entregas[c.nome];
    if (!e) return { feito: 0, total: m.escolas.length, completo: false, algum: false };
    if (m.escolas.length === 0) return { feito: 1, total: 1, completo: true, algum: true };
    const feito = m.escolas.filter((x) => e.escolas?.[x.id]).length;
    return { feito, total: m.escolas.length, completo: feito >= m.escolas.length, algum: feito > 0 };
  };
  const linhas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return (dados?.municipios ?? []).filter((m) => {
      if (q && !`${m.nome ?? ""} ${m.coordenador ?? ""}`.toLowerCase().includes(q)) return false;
      const abertas = colunas.filter((c) => c.aberto);
      if (mostrar === "pendentes") return abertas.some((c) => !cobertura(m, c).completo);
      // "no prazo": tudo que já abriu foi entregue completo e nada foi enviado depois do prazo
      if (mostrar === "no_prazo") return abertas.length > 0 && abertas.every((c) => cobertura(m, c).completo && !m.entregas[c.nome]?.fora_prazo);
      // "fora do prazo": algum documento foi entregue completo depois do prazo
      if (mostrar === "fora_prazo") return colunas.some((c) => cobertura(m, c).completo && m.entregas[c.nome]?.fora_prazo);
      return true;
    });
  }, [dados, busca, mostrar, colunas]);

  useEffect(() => { setPagina(1); }, [busca, mostrar, aba, formacaoRanking]);
  const visiveis = linhas.slice((pagina - 1) * porPagina, pagina * porPagina);

  // ---------- Ranking dos coordenadores ----------
  // Cada documento vale 100 pontos: no prazo e com todas as escolas = 100; fora do prazo perde 5 pontos por dia de atraso
  // (piso 40); envio parcial vale proporcional às escolas; prazo vencido sem envio = 0. Prazo ainda aberto não conta.
  const PENALIDADE_DIA = 5;
  const PISO_ATRASO = 40;
  type Fase = { nome: string; linhas: { doc: string; texto: string; cor: string }[] };
  type ItemRanking = { m: Linha; nota: number | null; noPrazo: number; foraPrazo: number; emAtraso: number; atrasoMedio: number; contados: number; fases: Fase[] };
  const rotuloCurto = (n: string) => (n.startsWith("Lista") ? "Lista" : n.startsWith("Portfólio") ? "Portfólio" : "Relatório");
  const gruposRanking = grupos.filter(([nome]) => !formacaoRanking || nome === formacaoRanking);
  const ranking: ItemRanking[] = useMemo(() => {
    const cols = colunas.filter((c) => !formacaoRanking || c.nome.endsWith(` - ${formacaoRanking}`) || c.nome === formacaoRanking);
    const itens = (dados?.municipios ?? []).map((m) => {
      let soma = 0, contados = 0, noPrazo = 0, foraPrazo = 0, emAtraso = 0, somaDias = 0;
      for (const c of cols) {
        if (!c.aberto) continue;
        const cob = cobertura(m, c);
        const e = m.entregas[c.nome];
        const dias = e?.dias_atraso ?? 0;
        const base = e?.fora_prazo ? Math.max(PISO_ATRASO, 100 - PENALIDADE_DIA * dias) : 100;
        if (cob.completo) {
          soma += base; contados++;
          if (e?.fora_prazo) { foraPrazo++; somaDias += dias; } else noPrazo++;
        } else if (cob.algum) {
          // parcial: vale só pela parte enviada; se o prazo já venceu, o resto fica zerado
          if (c.atrasado) { soma += base * (cob.feito / Math.max(1, cob.total)); contados++; emAtraso++; }
        } else if (c.atrasado) {
          contados++; emAtraso++; // venceu e nada foi enviado: 0 ponto
        }
      }
      // cada documento da formação com a sua própria situação (documento que ainda não abriu não aparece)
      const fases: Fase[] = gruposRanking.map(([nome, cs]) => ({
        nome,
        linhas: cs.filter((c) => c.aberto).map((c) => {
          const cob = cobertura(m, c);
          const e = m.entregas[c.nome];
          const d = e?.dias_atraso ?? 0;
          const doc = rotuloCurto(c.nome);
          const verde = "text-[#17613B]", vermelho = "text-[#B42318]", cinza = "text-brand-dark/55";
          if (cob.completo) {
            return e?.fora_prazo ? { doc, texto: `${d} ${d === 1 ? "dia" : "dias"} atrasado`, cor: vermelho } : { doc, texto: "no prazo", cor: verde };
          }
          if (c.atrasado) return { doc, texto: cob.algum ? "incompleto" : "não enviado", cor: vermelho };
          return { doc, texto: cob.algum ? "falta parte" : "a enviar", cor: cinza };
        }),
      }));
      return { m, nota: contados > 0 ? Math.round(soma / contados) : null, noPrazo, foraPrazo, emAtraso, atrasoMedio: foraPrazo > 0 ? Math.round(somaDias / foraPrazo) : 0, contados, fases };
    });
    const q = busca.trim().toLowerCase();
    return itens
      .filter((i) => !q || `${i.m.nome ?? ""} ${i.m.coordenador ?? ""}`.toLowerCase().includes(q))
      .sort((a, b) => (b.nota ?? -1) - (a.nota ?? -1) || a.emAtraso - b.emAtraso || (a.m.nome ?? "").localeCompare(b.m.nome ?? "", "pt-BR"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dados, colunas, formacaoRanking, busca, grupos]);
  const rankingPagina = ranking.slice((pagina - 1) * porPagina, pagina * porPagina);
  const emGrade = aba === "grade";
  // Na grade, cada formação só aparece quando chega a vez dela
  const gruposAbertos = grupos.filter(([, cols]) => cols.some((c) => c.aberto));
  const gruposGrade = verTodas ? grupos : gruposAbertos;
  const total = dados?.municipios.length ?? 0;
  const atrasados = (dados?.municipios ?? []).reduce((n, m) => n + colunas.filter((c) => c.atrasado && !cobertura(m, c).completo).length, 0);

  // situação de cada município: em atraso > pendente > entregue (cada um conta uma vez)
  const situacao = (dados?.municipios ?? []).map((m) => {
    if (colunas.some((c) => c.atrasado && !cobertura(m, c).completo)) return "atrasado";
    if (colunas.some((c) => c.aberto && !cobertura(m, c).completo)) return "pendente";
    return "entregue";
  });
  const nEntregues = situacao.filter((x) => x === "entregue").length;
  const nPendentes = situacao.filter((x) => x === "pendente").length;
  const nAtrasados = situacao.filter((x) => x === "atrasado").length;
  // entregas completas enviadas depois do prazo (conta cada município x documento)
  const nForaPrazo = (dados?.municipios ?? []).reduce((n, m) => n + colunas.filter((c) => cobertura(m, c).completo && m.entregas[c.nome]?.fora_prazo).length, 0);
  const cartoes = [
    { n: total, rotulo: "Municípios", fundo: "#E3F4EA", icone: <MapPinIcon className="h-6 w-6" />, corIcone: "#1E7A3E", corN: "#0F2A1C" },
    { n: nEntregues, rotulo: "Entregues", fundo: "#E3F4EA", icone: <CheckIcon className="h-6 w-6" />, corIcone: "#2F9E62", corN: "#0F2A1C" },
    { n: nPendentes, rotulo: "A enviar", fundo: "#EEF0EE", icone: <Ampulheta className="h-6 w-6" />, corIcone: "#6B756F", corN: "#3F4A44" },
    { n: nAtrasados, rotulo: "Em atraso", fundo: "#FBE3E1", icone: <AlertIcon className="h-6 w-6" />, corIcone: "#D64545", corN: "#8F1D1D" },
    { n: nForaPrazo, rotulo: "Enviados fora do prazo", fundo: "#FBE3E1", icone: <CalendarIcon className="h-6 w-6" />, corIcone: "#D64545", corN: "#8F1D1D" },
  ];

  return (
    <div className="p-3 sm:p-5">
      <div className="rounded-2xl border border-black/5 bg-white p-4 shadow-sm sm:p-5">
        <TituloPagina
          descricao="Veja de uma vez o que cada município já entregou: relatórios, listas de presença e portfólio."
          acao={<Indicador valor={atrasados} rotulo={atrasados === 1 ? "em atraso" : "em atraso"} alerta={atrasados > 0} />}
        >
          Entregas
        </TituloPagina>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:w-80">
            <SearchIcon className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-dark/60" />
            <input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar município ou coordenador..."
              className="w-full rounded-lg border border-black/10 bg-white py-2.5 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-brand-light/30"
            />
          </div>
          <LembretePendencias />
          <RelatorioFinal />
          {aba !== "desempenho" && (
          <label className="flex items-center gap-2 text-sm text-brand-dark">
            Mostrar
            <select value={mostrar} onChange={(e) => setMostrar(e.target.value as typeof mostrar)}
              className="rounded-lg border border-black/10 bg-white px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-light/30">
              <option value="todos">Todos os municípios</option>
              <option value="no_prazo">Só quem entregou no prazo</option>
              <option value="fora_prazo">Só quem entregou fora do prazo</option>
              <option value="pendentes">Só quem tem pendência</option>
            </select>
          </label>)}
          <div className={`ml-auto flex-wrap items-center gap-x-4 gap-y-1 text-xs text-brand-dark/80 ${aba === "desempenho" ? "hidden" : "flex"}`}>
            <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-[#2F9E62]" />Entregue no prazo</span>
            <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-[#D64545]" />Entregue fora do prazo</span>
            <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-[#F2B705]" />Parcial</span>
            <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-[#E5484D]" />Atrasado</span>
            <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-[#9AA39D]" />A enviar</span>
            <span className="inline-flex items-center gap-1.5"><b className="text-brand-dark/45">—</b>Ainda não abriu</span>
          </div>
        </div>

        {dados && (
          <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
            {cartoes.map((c) => (
              <div key={c.rotulo} className="flex items-center gap-3 rounded-2xl px-4 py-3" style={{ background: c.fundo }}>
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white shadow-sm" style={{ color: c.corIcone }}>{c.icone}</span>
                <span className="leading-tight">
                  <b className="block text-2xl font-extrabold" style={{ color: c.corN }}>{c.n}</b>
                  <span className="text-sm text-brand-dark/80">{c.rotulo}</span>
                </span>
              </div>
            ))}
          </div>
        )}

        {dados && (
          <div className="mt-4 flex flex-wrap items-center gap-1 border-b border-black/10">
            {([["grade", "Grade de entregas"], ["ranking", "Ranking dos coordenadores"], ["desempenho", "Desempenho"]] as const).map(([valor, rotulo]) => (
              <button
                key={valor}
                onClick={() => setAba(valor)}
                className={`-mb-px border-b-2 px-4 py-2 text-sm font-semibold ${aba === valor ? "border-[#1E4632] text-[#1E4632]" : "border-transparent text-brand-dark/70 hover:text-brand-dark"}`}
              >
                {rotulo}
              </button>
            ))}
            {emGrade && gruposAbertos.length < grupos.length && (
              <button type="button" onClick={() => setVerTodas((v) => !v)}
                className="ml-auto mb-1 rounded-lg border border-black/10 bg-white px-3 py-1.5 text-sm font-semibold text-[#1F67AA] hover:bg-black/[0.03]">
                {verTodas ? "Ver só as formações abertas" : "Ver todas as formações"}
              </button>
            )}
            {aba === "ranking" && (
              <select
                value={formacaoRanking}
                onChange={(e) => setFormacaoRanking(e.target.value)}
                className="ml-auto mb-1 rounded-lg border border-black/10 bg-white px-3 py-1.5 text-sm"
                aria-label="Formação"
              >
                <option value="">Todas as formações</option>
                {grupos.map(([nome]) => (<option key={nome} value={nome}>{nome}</option>))}
              </select>
            )}
          </div>
        )}

        {aba === "desempenho" && <PainelDesempenho busca={busca} />}

        {aba === "ranking" && dados && (
          <div className="mt-4">
            <p className="mb-2 text-xs text-brand-dark/70">
              Nota de 0 a 100 por documento: no prazo e com todas as escolas = 100; fora do prazo perde {PENALIDADE_DIA} pontos por dia de atraso (mínimo {PISO_ATRASO}); envio parcial vale pela parte enviada; prazo vencido sem envio = 0. Prazo ainda aberto não pesa.
            </p>
            <div className="overflow-x-auto rounded-2xl border border-[#CFE6D8] shadow-sm">
              <table className="w-full min-w-[900px] border-collapse text-left text-sm">
                <thead className="bg-[var(--tab-fundo,#E8E6FA)] text-black">
                  <tr>
                    <th className="px-4 py-2.5 text-center font-bold">#</th>
                    <th className="px-4 py-2.5 font-bold">Município / Coordenador</th>
                    <th className="px-4 py-2.5 font-bold">Nota</th>
                    {gruposRanking.map(([nome]) => (<th key={nome} className="border-l border-black/10 px-3 py-2.5 text-center font-bold">{nome}</th>))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCEBE2]">
                  {rankingPagina.map((i, idx) => {
                    const pos = (pagina - 1) * porPagina + idx + 1;
                    const nota = i.nota;
                    const cor = nota === null ? "#9AA39D" : nota >= 85 ? "#2F9E62" : nota >= 60 ? "#E0A100" : "#D64545";
                    return (
                      <tr key={String(i.m.id)} className="hover:bg-[#F3FAF6]">
                        <td className="px-4 py-2 text-center font-extrabold text-brand-dark">{nota === null ? "—" : pos}</td>
                        <td className="px-4 py-2">
                          <span className="block text-[0.9375rem] font-bold text-brand-dark">{i.m.nome}</span>
                          <span className="block text-xs leading-tight text-brand-dark/65">{i.m.coordenador}</span>
                        </td>
                        <td className="px-4 py-2">
                          {nota === null ? (
                            <span className="text-xs text-brand-dark/55">Sem prazo vencido ainda</span>
                          ) : (
                            <span className="flex items-center gap-2">
                              <span className="h-2 w-28 overflow-hidden rounded-full bg-black/[0.07]"><span className="block h-full rounded-full" style={{ width: `${nota}%`, background: cor }} /></span>
                              <b className="w-9 text-right" style={{ color: cor }}>{nota}</b>
                            </span>
                          )}
                        </td>
                        {i.fases.map((f) => (
                          <td key={f.nome} className="border-l border-[#E3EFE8] px-3 py-1.5 align-middle">
                            {f.linhas.length === 0 && <span className="block text-center text-xs text-brand-dark/35">—</span>}
                            {f.linhas.map((l) => (
                              <span key={l.doc} className="block whitespace-nowrap text-xs leading-relaxed">
                                {f.linhas.length > 1 && <span className="text-brand-dark/70">{l.doc}: </span>}
                                <b className={l.cor}>{l.texto}</b>
                              </span>
                            ))}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                  {ranking.length === 0 && (
                    <tr><td colSpan={3 + gruposRanking.length} className="px-4 py-6 text-center text-sm text-brand-dark/70">Nenhum município encontrado.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            {ranking.length > porPagina && (
              <div className="mt-2"><RodapeTabela pagina={pagina} total={ranking.length} porPagina={porPagina} onChange={setPagina} /></div>
            )}
          </div>
        )}

        {erro && <p className="mt-4 text-sm text-status-pendente">{erro}</p>}
        {!dados && !erro && <p className="mt-4 text-sm text-brand-dark/75">Carregando...</p>}
        {emGrade && dados && linhas.length === 0 && <p className="mt-4 rounded-xl border border-dashed border-black/10 p-6 text-center text-sm text-brand-dark/75">Nenhum município encontrado.</p>}

        {emGrade && dados && linhas.length > 0 && (
          <div className="mt-5 overflow-x-auto rounded-2xl border border-[#CFE6D8] shadow-sm">
            <table className="w-full min-w-[900px] border-collapse text-left text-sm">
              <thead className="bg-[var(--tab-fundo,#E8E6FA)]">
                <tr>
                  <th rowSpan={2} className="sticky left-0 z-10 bg-[var(--tab-fundo,#E8E6FA)] px-5 py-2 align-middle text-base font-bold text-black"><span className="inline-flex items-center gap-2.5"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-black/10 text-black"><BuildingIcon className="h-5 w-5" /></span>Município</span></th>
                  {gruposGrade.map(([nome, cols]) => (
                    <th key={nome} colSpan={cols.length} className="border-l border-black/10 px-3 py-2 text-center font-bold text-black">
                      <span className="inline-flex items-center gap-1.5 text-[0.9375rem]">
                        {cols[0].prazo ? <CalendarIcon className="h-5 w-5 text-black/70" /> : <FileTextIcon className="h-5 w-5 text-black/70" />}
                        {nome}
                      </span>
                      <span className="mt-0.5 block text-xs font-normal text-black/60">{cols[0].prazo ? `até ${mesBR(cols[0].prazo)}` : "documento final"}</span>
                    </th>
                  ))}
                </tr>
                <tr>
                  {gruposGrade.flatMap(([, cols]) => cols).map((c) => (
                    <th key={c.nome} className="border-l border-black/10 border-t border-t-black/10 bg-[var(--tab-fundo,#E8E6FA)] px-3 py-1 text-center text-xs font-semibold text-black">
                      {c.nome.startsWith("Relatório") ? "Relatório" : c.nome.startsWith("Lista") ? "Lista" : "Portfólio"}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCEBE2]">
                {visiveis.map((m) => (
                  <tr key={m.id} className="hover:bg-[#F3FAF6]">
                    <td className="sticky left-0 z-10 bg-white px-5 py-2">
                      <span className="block text-[0.9375rem] font-bold text-brand-dark">{m.nome}</span>
                      <span className="block text-xs leading-tight text-brand-dark/65">{m.coordenador}</span>
                    </td>
                    {gruposGrade.flatMap(([, cols]) => cols).map((c) => {
                      const cob = cobertura(m, c);
                      return (
                        <td key={c.nome} className="border-l border-[#E3EFE8] px-2 py-1.5 text-center">
                          {cob.completo ? (
                            <button type="button" onClick={() => setDetalhe({ m, c })} title={m.entregas[c.nome]?.fora_prazo ? "Enviado fora do prazo. Clique para ver as escolas." : "Enviado no prazo. Clique para ver as escolas."} className={`inline-flex min-w-[96px] flex-col items-center rounded-lg px-3 py-0.5 hover:ring-2 ${m.entregas[c.nome]?.fora_prazo ? "text-[#B42318] hover:ring-[#B42318]/30" : "text-[#17613B] hover:ring-[#17613B]/30"}`}>
                              <CheckIcon className="h-4 w-4" /><span className="text-xs font-bold leading-tight">{dataBR(m.entregas[c.nome]?.enviado_em ?? null)}</span>
                              {m.entregas[c.nome]?.fora_prazo && <span className="text-xs font-bold leading-tight">fora do prazo</span>}
                            </button>
                          ) : cob.algum ? (
                            <button type="button" onClick={() => setDetalhe({ m, c })} title="Entrega parcial: veja quais escolas faltam" className="inline-flex min-w-[96px] flex-col items-center rounded-lg px-3 py-0.5 text-[#8A6D00] hover:ring-2 hover:ring-[#8A6D00]/30">
                              <b className="text-base leading-tight">{cob.feito}/{cob.total}</b><span className="text-xs font-bold">parcial</span>
                            </button>
                          ) : !c.aberto ? (
                            <span className="text-lg text-brand-dark/35" title={`Abre em ${mesBR(c.abre)}`}>—</span>
                          ) : c.atrasado ? (
                            <button type="button" onClick={() => setDetalhe({ m, c })} className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold text-[#B42318]"><AlertIcon className="h-3.5 w-3.5" />Atrasado</button>
                          ) : (
                            <button type="button" onClick={() => setDetalhe({ m, c })} className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold text-brand-dark/55"><Ampulheta />A enviar</button>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-[#CFE6D8] bg-[#E8F5EE]">
                <tr>
                  <td className="sticky left-0 z-10 bg-[#E8F5EE] px-5 py-2 text-sm font-bold text-brand-dark">Entregues</td>
                  {gruposGrade.flatMap(([, cols]) => cols).map((c) => (
                    <td key={c.nome} className="border-l border-[#CFE6D8] px-3 py-2 text-center text-sm font-bold text-brand-dark">
                      {(dados?.municipios ?? []).filter((m) => cobertura(m, c).completo).length} de {total}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        {emGrade && dados && linhas.length > porPagina && (
          <div className="mt-2"><RodapeTabela pagina={pagina} total={linhas.length} porPagina={porPagina} onChange={setPagina} /></div>
        )}
      </div>
      {detalhe && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-brand-dark/40 p-4" onClick={() => setDetalhe(null)}>
          <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-bold text-brand-dark">{detalhe.c.nome}</h2>
            <p className="text-sm text-brand-dark/75">{detalhe.m.nome} · {cobertura(detalhe.m, detalhe.c).feito} de {cobertura(detalhe.m, detalhe.c).total} escolas</p>
            <ul className="mt-3 divide-y divide-black/5 rounded-xl border border-black/5">
              {detalhe.m.escolas.length === 0 && <li className="p-3 text-sm text-brand-dark/75">Este município ainda não tem escolas na adesão aprovada.</li>}
              {detalhe.m.escolas.map((esc) => {
                const ok = detalhe.m.entregas[detalhe.c.nome]?.escolas?.[esc.id];
                return (
                  <li key={esc.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                    <span className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${ok ? "bg-[#E3F4EA] text-[#17613B]" : detalhe.c.atrasado ? "bg-[#F8E1DF] text-[#9B2C25]" : "bg-[#DCEBFA] text-[#0F4C85]"}`}>{ok ? "✓" : "•"}</span>
                    <span className="min-w-0 flex-1 font-medium text-brand-dark">{esc.nome}</span>
                    {ok ? (
                      <span className="shrink-0 text-xs text-brand-dark/70">
                        {dataBR(ok.enviado_em)} {ok.fora_prazo && <b className="text-[#9B2C25]">· fora do prazo</b>} {ok.link && <a href={ok.link} target="_blank" rel="noreferrer" className="ml-1 font-semibold text-brand-light hover:underline">Abrir PDF</a>}
                      </span>
                    ) : <span className="shrink-0 text-xs font-semibold text-brand-dark/60">{detalhe.c.atrasado ? "Atrasado" : "Falta enviar"}</span>}
                  </li>
                );
              })}
            </ul>
            <div className="mt-4 text-right">
              <button type="button" onClick={() => setDetalhe(null)} className="rounded-lg border border-black/10 px-4 py-2 text-sm font-semibold text-brand-dark hover:bg-black/5">Fechar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
