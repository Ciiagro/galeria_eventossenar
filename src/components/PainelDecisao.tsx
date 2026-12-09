"use client";

import { useEffect, useMemo, useState } from "react";
import { TituloPagina } from "@/components/TituloPagina";
import { apiGet } from "@/lib/api";
import { BLOCOS, type Pergunta } from "@/lib/avaliacaoPerguntas";
import { BLOCOS_FAMILIAS } from "@/lib/avaliacaoFamiliasPerguntas";

type Resp = Record<string, any>;
type Escola = { escola_id: string; escola: string; municipio: string; coordenador: string; coord: Resp | null; familias: Resp[] };

const achar = (blocos: { perguntas: Pergunta[] }[], id: string) => blocos.flatMap((b) => b.perguntas).find((p) => p.id === id);
const GRADE_COORD = achar(BLOCOS, "q5") as Extract<Pergunta, { tipo: "grade" }>;
const GRADE_FAM = achar(BLOCOS_FAMILIAS, "q5") as Extract<Pergunta, { tipo: "grade" }>;

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);
const media = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
const nota = (r: Resp | null | undefined, id: string) => { const n = Number(r?.[id]); return r?.[id] === undefined || r?.[id] === "" || Number.isNaN(n) ? null : n; };
const fmt = (n: number | null) => (n === null ? "—" : n.toFixed(1).replace(".", ","));

// notas 4 e 5 = melhorou; 1 e 2 = piorou; 6 = não consigo avaliar (fora da conta)
function placar(respostas: Resp[], aspecto: string) {
  let melhorou = 0, piorou = 0, total = 0;
  for (const r of respostas) {
    const v = String(r?.q5?.[aspecto] ?? "");
    if (!v || v === "6") continue;
    total++;
    if (v === "4" || v === "5") melhorou++;
    if (v === "1" || v === "2") piorou++;
  }
  return { melhorou, piorou, total };
}
function melhoraGeral(respostas: Resp[], itens: { id: string }[]) {
  let m = 0, t = 0, p = 0;
  for (const i of itens) { const x = placar(respostas, i.id); m += x.melhorou; t += x.total; p += x.piorou; }
  return { melhorou: m, piorou: p, total: t, pct: t ? pct(m, t) : (null as number | null) };
}

function Barra({ valor, cor = "#1f9d5c" }: { valor: number; cor?: string }) {
  return <div className="h-2.5 w-full overflow-hidden rounded-full bg-black/[0.07]"><div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, valor))}%`, background: cor }} /></div>;
}
function Cartao({ titulo, valor, sub, cor }: { titulo: string; valor: string; sub?: string; cor: string }) {
  return (
    <div className="rounded-2xl border border-black/5 bg-white p-4 shadow-sm" style={{ borderLeft: `4px solid ${cor}` }}>
      <p className="text-xs font-semibold uppercase tracking-wide text-brand-dark/55">{titulo}</p>
      <p className="mt-1 text-3xl font-extrabold text-brand-dark">{valor}</p>
      {sub && <p className="mt-0.5 text-xs text-brand-dark/65">{sub}</p>}
    </div>
  );
}
function Secao({ titulo, desc, children }: { titulo: string; desc?: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-lg font-bold text-brand-dark">{titulo}</h2>
      {desc && <p className="text-sm text-brand-dark/65">{desc}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

type Item = { rotulo: string; melhorou: number; piorou: number; total: number; pct: number | null };
function Ranking({ itens, cor }: { itens: Item[]; cor: string }) {
  const ord = itens.slice().sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1));
  return (
    <ul className="space-y-3">
      {ord.map((a, i) => (
        <li key={a.rotulo}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="font-semibold text-brand-dark">{i === 0 && a.pct !== null ? "🏆 " : ""}{a.rotulo}</span>
            <span className="shrink-0 font-bold text-brand-dark">{a.pct === null ? "sem dados" : `${a.pct}%`}</span>
          </div>
          <Barra valor={a.pct ?? 0} cor={a.pct !== null && a.pct < 40 ? "#e0883a" : cor} />
          {a.total > 0 && <p className="mt-0.5 text-xs text-brand-dark/55">{a.melhorou} de {a.total} respostas veem melhora{a.piorou ? ` · ${a.piorou} veem piora` : ""}</p>}
        </li>
      ))}
    </ul>
  );
}

// Panorama das notas (0 a 10): rosca + faixas + destaques. Sem nenhuma nota, não aparece.
function Panorama({ titulo, notas, quem }: { titulo: string; notas: number[]; quem: string }) {
  if (notas.length === 0) return null;
  const alta = notas.filter((n) => n >= 8).length, meio = notas.filter((n) => n >= 6 && n < 8).length, baixa = notas.length - alta - meio;
  const mediaGeral = notas.reduce((a, b) => a + b, 0) / notas.length;
  const faixas = [
    { rotulo: "Notas 8-10", n: alta, cor: "#2f9e62" },
    { rotulo: "Notas 6-7", n: meio, cor: "#f2c94c" },
    { rotulo: "Notas 0-5", n: baixa, cor: "#e5534b" },
  ];
  const R = 52, C = 2 * Math.PI * R;
  let acumulado = 0;
  return (
    <div className="rounded-2xl border border-black/5 p-4">
      <p className="font-bold text-brand-dark">{titulo}</p>
      <div className="mt-3 flex flex-wrap items-center gap-6">
        <div className="relative h-36 w-36 shrink-0">
          <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90">
            <circle cx="70" cy="70" r={R} fill="none" stroke="#eee" strokeWidth="16" />
            {faixas.filter((f) => f.n > 0).map((f) => {
              const tam = (f.n / notas.length) * C;
              const el = <circle key={f.rotulo} cx="70" cy="70" r={R} fill="none" stroke={f.cor} strokeWidth="16" strokeDasharray={`${tam} ${C - tam}`} strokeDashoffset={-acumulado} />;
              acumulado += tam;
              return el;
            })}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center"><span className="text-2xl font-extrabold text-brand-dark">{fmt(mediaGeral)}</span><span className="text-xs text-brand-dark/60">Média geral</span></div>
        </div>
        <ul className="space-y-2 text-sm">
          {faixas.map((f) => (
            <li key={f.rotulo} className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ background: f.cor }} /><span className="font-semibold text-brand-dark">{f.rotulo}</span><span className="text-brand-dark/60">({pct(f.n, notas.length)}% · {f.n})</span></li>
          ))}
        </ul>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl bg-emerald-50 p-3 text-sm"><p className="font-bold text-emerald-800">✔ Pontos fortes</p><p className="mt-0.5 text-emerald-900/80">{alta ? `${pct(alta, notas.length)}% das notas ${quem} ficaram entre 8 e 10.` : "Nenhuma nota entre 8 e 10 ainda."}</p></div>
        <div className="rounded-xl bg-amber-50 p-3 text-sm"><p className="font-bold text-amber-800">! Fique atento</p><p className="mt-0.5 text-amber-900/80">{meio + baixa ? `${pct(meio + baixa, notas.length)}% das notas ${quem} ficaram abaixo de 8. Vale reforçar o acompanhamento.` : "Nenhuma nota abaixo de 8."}</p></div>
      </div>
    </div>
  );
}

export function PainelDecisao({ embutido = false }: { embutido?: boolean }) {
  const [escolas, setEscolas] = useState<Escola[] | null>(null);
  const [erro, setErro] = useState("");
  const [municipio, setMunicipio] = useState("");
  const [soPendentes, setSoPendentes] = useState(true);
  const [verTodas, setVerTodas] = useState(false);
  const [buscaMun, setBuscaMun] = useState("");
  const [verTodosMun, setVerTodosMun] = useState(false);

  useEffect(() => {
    apiGet("/api/admin/decisao").then((r) => setEscolas(r.escolas ?? [])).catch((e) => setErro(e?.message || "Não foi possível carregar."));
  }, []);

  const muns = useMemo(() => Array.from(new Set((escolas ?? []).map((e) => e.municipio))).sort(), [escolas]);
  const base = useMemo(() => (escolas ?? []).filter((e) => !municipio || e.municipio === municipio), [escolas, municipio]);

  const d = useMemo(() => {
    const total = base.length;
    const comCoord = base.filter((e) => e.coord);
    const comFam = base.filter((e) => e.familias.length > 0);
    const ambas = base.filter((e) => e.coord && e.familias.length > 0).length;
    const nenhuma = base.filter((e) => !e.coord && e.familias.length === 0).length;
    const respCoord = comCoord.map((e) => e.coord as Resp);
    const respFam = base.flatMap((e) => e.familias);

    const comPct = (rotulo: string, x: { melhorou: number; piorou: number; total: number }): Item => ({ rotulo, ...x, pct: x.total ? pct(x.melhorou, x.total) : null });
    const aspCoord = GRADE_COORD.itens.map((i) => comPct(i.rotulo, placar(respCoord, i.id)));
    const aspFam = GRADE_FAM.itens.map((i) => comPct(i.rotulo, placar(respFam, i.id)));

    const mc = melhoraGeral(respCoord, GRADE_COORD.itens);
    const mf = melhoraGeral(respFam, GRADE_FAM.itens);
    const notaCoord = media(respCoord.map((r) => nota(r, "q11")).filter((n): n is number => n !== null));
    const notaFam = media(respFam.map((r) => nota(r, "q8")).filter((n): n is number => n !== null));
    const incorporado = respCoord.length ? pct(respCoord.filter((r) => Number(r.q2) >= 4).length, respCoord.length) : null;
    const conhecem = respFam.length ? pct(respFam.filter((r) => r.q2 === "1").length, respFam.length) : null;

    const porMun = muns.map((m) => {
      const es = (escolas ?? []).filter((e) => e.municipio === m);
      return { municipio: m, total: es.length, coord: es.filter((e) => e.coord).length, fam: es.filter((e) => e.familias.length > 0).length };
    }).filter((m) => !municipio || m.municipio === municipio);

    const alertas: { escola: Escola; motivos: string[] }[] = [];
    for (const e of base) {
      const motivos: string[] = [];
      const nc = nota(e.coord, "q11");
      if (nc !== null && nc <= 6) motivos.push(`Coordenador recomenda pouco a continuidade (nota ${nc})`);
      if (e.coord && Number(e.coord.q2) <= 2) motivos.push("Projeto pouco incorporado à rotina da escola");
      const gc = e.coord ? melhoraGeral([e.coord], GRADE_COORD.itens) : null;
      if (gc && gc.total >= 3 && gc.pct !== null && gc.pct < 40) motivos.push(`Coordenador vê melhora em só ${gc.pct}% dos aspectos`);
      const gf = e.familias.length >= 3 ? melhoraGeral(e.familias, GRADE_FAM.itens) : null;
      if (gf && gf.pct !== null && gf.pct < 40) motivos.push(`Famílias veem melhora em só ${gf.pct}% dos comportamentos`);
      if (gc?.pct != null && gf?.pct != null && gc.pct >= 70 && gf.pct <= 40) motivos.push("Coordenador e famílias discordam (coordenador vê muita melhora, famílias não)");
      if (motivos.length) alertas.push({ escola: e, motivos });
    }

    const feitas = (e: Escola) => Number(!!e.coord) + Number(e.familias.length > 0);
    const pendentes = base.filter((e) => feitas(e) < 2).sort((a, b) => feitas(a) - feitas(b) || a.municipio.localeCompare(b.municipio) || a.escola.localeCompare(b.escola));

    const notasCoord = respCoord.map((r) => nota(r, "q11")).filter((n): n is number => n !== null);
    const notasFam = respFam.map((r) => nota(r, "q8")).filter((n): n is number => n !== null);
    return { notasCoord, notasFam, total, comCoord: comCoord.length, comFam: comFam.length, ambas, nenhuma, respFam: respFam.length, aspCoord, aspFam, mc, mf, notaCoord, notaFam, incorporado, conhecem, porMun, alertas, pendentes };
  }, [base, escolas, muns, municipio]);

  const leitura = useMemo(() => {
    if (!escolas || !d.total) return [] as string[];
    const t: string[] = [];
    t.push(`${d.comCoord} de ${d.total} escolas (${pct(d.comCoord, d.total)}%) já têm avaliação do coordenador e ${d.comFam} (${pct(d.comFam, d.total)}%) já têm respostas de famílias. ${d.nenhuma} ainda não têm nenhuma das duas.`);
    const ordem = (l: Item[]) => l.filter((a) => a.pct !== null).sort((a, b) => (b.pct as number) - (a.pct as number));
    const oc = ordem(d.aspCoord), of = ordem(d.aspFam);
    if (oc.length) t.push(`Para os coordenadores, o item mais bem avaliado é "${oc[0].rotulo}" (${oc[0].pct}% veem melhora) e o menos bem avaliado é "${oc[oc.length - 1].rotulo}" (${oc[oc.length - 1].pct}%).`);
    if (of.length) t.push(`Para as famílias, o comportamento que mais melhorou é "${of[0].rotulo}" (${of[0].pct}%) e o que menos melhorou é "${of[of.length - 1].rotulo}" (${of[of.length - 1].pct}%).`);
    if (d.notaCoord !== null || d.notaFam !== null) t.push(`A continuidade do projeto recebe nota ${fmt(d.notaCoord)} dos coordenadores e ${fmt(d.notaFam)} das famílias (de 0 a 10).`);
    if (d.alertas.length) t.push(`${d.alertas.length} escola(s) pedem atenção. Veja a lista abaixo.`);
    return t;
  }, [d, escolas]);

  if (erro) return <p className="p-8 text-sm text-red-700">{erro}</p>;
  if (!escolas) return <p className="p-8 text-sm text-brand-dark/60">Carregando…</p>;

  const munFiltrados = d.porMun
    .filter((m) => m.municipio.toLowerCase().includes(buscaMun.trim().toLowerCase()))
    .sort((a, b) => (a.coord + a.fam) / (a.total * 2) - (b.coord + b.fam) / (b.total * 2) || a.municipio.localeCompare(b.municipio));
  const munMostrar = verTodosMun ? munFiltrados : munFiltrados.slice(0, 10);
  const lista = soPendentes ? d.pendentes : base;
  const mostrar = verTodas ? lista : lista.slice(0, 12);

  return (
    <div className={embutido ? "" : "max-w-[112.5rem] p-4 sm:p-8"}>
      <div className={embutido ? "" : "rounded-2xl border border-black/5 bg-white p-4 shadow-sm sm:p-5"}>
        {!embutido && <TituloPagina descricao="Quem já avaliou, o que as respostas mostram e onde agir.">Painel de decisão</TituloPagina>}

        <div className="mt-4">
          <select value={municipio} onChange={(e) => { setMunicipio(e.target.value); setVerTodas(false); }} className="rounded-lg border border-black/10 bg-white px-3 py-2 text-sm" aria-label="Município">
            <option value="">Todos os municípios</option>
            {muns.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </div>

        {d.total === 0 ? (
          <p className="mt-6 rounded-xl border border-dashed border-black/10 p-6 text-center text-sm text-brand-dark/70">Ainda não há escolas aprovadas no programa nesta edição.</p>
        ) : (
          <>
            {leitura.length > 0 && (
              <div className="mt-4 rounded-2xl bg-gradient-to-br from-[#E9F6F7] to-[#FFF4D6] p-4">
                <p className="font-bold text-brand-dark">Leitura rápida</p>
                <ul className="mt-2 space-y-1.5 text-sm text-brand-dark/85">{leitura.map((l, i) => <li key={i}>• {l}</li>)}</ul>
              </div>
            )}

            <Secao titulo="1. Resultados gerais do projeto" desc="Melhora = quem marcou “melhorou um pouco” ou “melhorou significativamente”, sem contar “não consigo avaliar”.">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Cartao titulo="Melhora vista pelos coordenadores" valor={d.mc.pct === null ? "—" : `${d.mc.pct}%`} sub="média dos 6 aspectos" cor="#14909E" />
                <Cartao titulo="Melhora vista pelas famílias" valor={d.mf.pct === null ? "—" : `${d.mf.pct}%`} sub="média dos 6 comportamentos" cor="#e0883a" />
                <Cartao titulo="Continuidade (nota 0 a 10)" valor={`${fmt(d.notaCoord)} · ${fmt(d.notaFam)}`} sub="coordenadores · famílias" cor="#1f9d5c" />
                <Cartao titulo="Projeto bem incorporado" valor={d.incorporado === null ? "—" : `${d.incorporado}%`} sub={d.conhecem === null ? "das escolas (coordenador)" : `das escolas · ${d.conhecem}% das famílias conhecem bem`} cor="#5b5bd6" />
              </div>
              {(d.notasCoord.length > 0 || d.notasFam.length > 0) && (
                <div className="mt-4 grid gap-4 lg:grid-cols-2">
                  <Panorama titulo="Panorama das notas — coordenadores" notas={d.notasCoord} quem="dos coordenadores" />
                  <Panorama titulo="Panorama das notas — famílias" notas={d.notasFam} quem="das famílias" />
                </div>
              )}
              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                <div className="rounded-2xl border border-black/5 p-4">
                  <p className="font-bold text-brand-dark">Itens mais bem avaliados — coordenadores</p>
                  <p className="mb-3 text-xs text-brand-dark/60">% que viu melhora, do maior para o menor.</p>
                  <Ranking itens={d.aspCoord} cor="#14909E" />
                </div>
                <div className="rounded-2xl border border-black/5 p-4">
                  <p className="font-bold text-brand-dark">Itens mais bem avaliados — famílias</p>
                  <p className="mb-3 text-xs text-brand-dark/60">% que viu melhora, do maior para o menor.</p>
                  <Ranking itens={d.aspFam} cor="#e0883a" />
                </div>
              </div>
            </Secao>

            <Secao titulo="2. Quem já avaliou" desc="Cobertura das escolas do programa.">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Cartao titulo="Escolas do programa" valor={String(d.total)} cor="#5b5bd6" />
                <Cartao titulo="Coordenador avaliou" valor={`${pct(d.comCoord, d.total)}%`} sub={`${d.comCoord} de ${d.total} escolas`} cor="#14909E" />
                <Cartao titulo="Famílias responderam" valor={`${pct(d.comFam, d.total)}%`} sub={`${d.comFam} escolas · ${d.respFam} respostas`} cor="#e0883a" />
                <Cartao titulo="Sem nenhuma avaliação" valor={String(d.nenhuma)} sub={`${d.ambas} escolas com as duas`} cor="#c0392b" />
              </div>

              {d.porMun.length > 1 && (
                <div className="mt-4 rounded-2xl border border-black/5 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold text-brand-dark">Por município <span className="font-normal text-brand-dark/60">({d.porMun.length})</span></p>
                    <input value={buscaMun} onChange={(e) => { setBuscaMun(e.target.value); setVerTodosMun(false); }} placeholder="Buscar município" className="w-full rounded-lg border border-black/10 px-3 py-1.5 text-sm sm:w-56" />
                  </div>
                  <p className="mt-0.5 text-xs text-brand-dark/60">Os municípios com menos avaliações aparecem primeiro.</p>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[32rem] text-left text-sm">
                      <thead><tr className="border-b border-black/10 text-xs uppercase tracking-wide text-brand-dark/55"><th className="py-2 pr-3">Município</th><th className="py-2 pr-3">Escolas</th><th className="py-2 pr-3">Coordenador</th><th className="py-2">Famílias</th></tr></thead>
                      <tbody>
                        {munMostrar.map((m) => (
                          <tr key={m.municipio} className="border-b border-black/5">
                            <td className="py-2 pr-3 font-semibold text-brand-dark">{m.municipio}</td>
                            <td className="py-2 pr-3 text-brand-dark/70">{m.total}</td>
                            <td className="py-2 pr-3"><div className="flex items-center gap-2"><div className="w-24"><Barra valor={pct(m.coord, m.total)} cor="#14909E" /></div><span className="w-16 text-xs font-semibold text-brand-dark/75">{m.coord} de {m.total}</span></div></td>
                            <td className="py-2"><div className="flex items-center gap-2"><div className="w-24"><Barra valor={pct(m.fam, m.total)} cor="#e0883a" /></div><span className="w-16 text-xs font-semibold text-brand-dark/75">{m.fam} de {m.total}</span></div></td>
                          </tr>
                        ))}
                        {munMostrar.length === 0 && <tr><td colSpan={4} className="py-4 text-center text-brand-dark/60">Nenhum município encontrado.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                  {munFiltrados.length > 10 && <button type="button" onClick={() => setVerTodosMun(!verTodosMun)} className="mt-3 text-sm font-semibold text-brand-light hover:underline">{verTodosMun ? "Mostrar menos" : `Ver todos (${munFiltrados.length})`}</button>}
                </div>
              )}

              <div className="mt-4 rounded-2xl border border-black/5 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-brand-dark">Escola por escola</p>
                  <label className="flex items-center gap-2 text-sm text-brand-dark/80"><input type="checkbox" checked={soPendentes} onChange={(e) => { setSoPendentes(e.target.checked); setVerTodas(false); }} className="h-4 w-4 accent-[#1f6b3a]" /> Só quem falta avaliar ({d.pendentes.length})</label>
                </div>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[34rem] text-left text-sm">
                    <thead><tr className="border-b border-black/10 text-xs uppercase tracking-wide text-brand-dark/55"><th className="py-2 pr-3">Escola</th><th className="py-2 pr-3">Município</th><th className="py-2 pr-3">Coordenador</th><th className="py-2">Famílias</th></tr></thead>
                    <tbody>
                      {mostrar.map((e) => (
                        <tr key={e.escola_id} className="border-b border-black/5">
                          <td className="py-2 pr-3 font-semibold text-brand-dark">{e.escola}</td>
                          <td className="py-2 pr-3 text-brand-dark/75">{e.municipio}</td>
                          <td className="py-2 pr-3">{e.coord ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-700">Avaliou</span> : <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-700">Pendente</span>}</td>
                          <td className="py-2">{e.familias.length > 0 ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-700">{e.familias.length} resposta(s)</span> : <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-700">Nenhuma</span>}</td>
                        </tr>
                      ))}
                      {mostrar.length === 0 && <tr><td colSpan={4} className="py-4 text-center text-brand-dark/60">Todas as escolas já foram avaliadas. 🎉</td></tr>}
                    </tbody>
                  </table>
                </div>
                {lista.length > 12 && <button type="button" onClick={() => setVerTodas(!verTodas)} className="mt-3 text-sm font-semibold text-brand-light hover:underline">{verTodas ? "Mostrar menos" : `Ver todas (${lista.length})`}</button>}
              </div>
            </Secao>

            <Secao titulo="3. Escolas que pedem atenção" desc="Sinais para agir: nota baixa, pouca melhora ou coordenador e famílias discordando.">
              {d.alertas.length === 0 ? (
                <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">Nenhum alerta com os dados recebidos até agora.</p>
              ) : (
                <ul className="grid gap-3 lg:grid-cols-2">
                  {d.alertas.map(({ escola, motivos }) => (
                    <li key={escola.escola_id} className="rounded-xl border border-amber-200 bg-amber-50/60 p-3">
                      <p className="font-bold text-brand-dark">{escola.escola} <span className="font-normal text-brand-dark/60">· {escola.municipio}</span></p>
                      <ul className="mt-1 space-y-0.5 text-sm text-brand-dark/80">{motivos.map((m) => <li key={m}>• {m}</li>)}</ul>
                    </li>
                  ))}
                </ul>
              )}
            </Secao>
          </>
        )}
      </div>
    </div>
  );
}
