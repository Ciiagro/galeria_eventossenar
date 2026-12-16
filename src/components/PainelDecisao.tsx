"use client";

import { useEffect, useMemo, useState } from "react";
import { TituloPagina, Indicador } from "@/components/TituloPagina";
import { apiGet } from "@/lib/api";
import { BuildingIcon, HeartIcon, AwardIcon, CheckIcon, AlertIcon } from "@/components/icons";
import { BLOCOS, type Pergunta } from "@/lib/avaliacaoPerguntas";
import { BLOCOS_FAMILIAS } from "@/lib/avaliacaoFamiliasPerguntas";
import { BLOCOS_PROFESSORES } from "@/lib/avaliacaoProfessoresPerguntas";

type Resp = Record<string, any>;
type Escola = { escola_id: string; escola: string; municipio: string; coordenador: string; coord: Resp | null; familias: Resp[]; professores?: Resp[] };

const achar = (blocos: { perguntas: Pergunta[] }[], id: string) => blocos.flatMap((b) => b.perguntas).find((p) => p.id === id);
const GRADE_COORD = achar(BLOCOS, "q5") as Extract<Pergunta, { tipo: "grade" }>;
const GRADE_FAM = achar(BLOCOS_FAMILIAS, "q5") as Extract<Pergunta, { tipo: "grade" }>;

const GRADE_PROF = achar(BLOCOS_PROFESSORES, "q4") as Extract<Pergunta, { tipo: "grade" }>; // nos professores a tabela é a pergunta 4
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);
const media = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
const nota = (r: Resp | null | undefined, id: string) => { const n = Number(r?.[id]); return r?.[id] === undefined || r?.[id] === "" || Number.isNaN(n) ? null : n; };
const fmt = (n: number | null) => (n === null ? "—" : n.toFixed(1).replace(".", ","));

// notas 4 e 5 = melhorou; 1 e 2 = piorou; 6 = não consigo avaliar (fora da conta)
function placar(respostas: Resp[], aspecto: string, grade = "q5") {
  let melhorou = 0, piorou = 0, total = 0;
  for (const r of respostas) {
    const v = String(r?.[grade]?.[aspecto] ?? "");
    if (!v || v === "6") continue;
    total++;
    if (v === "4" || v === "5") melhorou++;
    if (v === "1" || v === "2") piorou++;
  }
  return { melhorou, piorou, total };
}
function melhoraGeral(respostas: Resp[], itens: { id: string }[], grade = "q5") {
  let m = 0, t = 0, p = 0;
  for (const i of itens) { const x = placar(respostas, i.id, grade); m += x.melhorou; t += x.total; p += x.piorou; }
  return { melhorou: m, piorou: p, total: t, pct: t ? pct(m, t) : (null as number | null) };
}

function Barra({ valor, cor = "#1f9d5c" }: { valor: number; cor?: string }) {
  return <div className="h-2.5 w-full overflow-hidden rounded-full bg-black/[0.07]"><div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, valor))}%`, background: cor }} /></div>;
}
function Cartao({ titulo, valor, sub, cor, Icone }: { titulo: string; valor: React.ReactNode; sub?: string; cor: string; Icone?: (p: { className?: string }) => JSX.Element }) {
  return (
    <div className="relative overflow-hidden rounded-2xl p-4" style={{ background: `color-mix(in srgb, ${cor} 9%, white)`, border: `1px solid color-mix(in srgb, ${cor} 22%, white)` }}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-semibold leading-snug" style={{ color: cor }}>{titulo}</p>
        {Icone && <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white" style={{ background: cor }}><Icone className="h-5 w-5" /></span>}
      </div>
      <div className="mt-3 text-[34px] font-semibold leading-none tracking-tight text-brand-dark tabular-nums">{valor}</div>
      {sub && <p className="mt-2 text-[13px] leading-snug text-brand-dark/65">{sub}</p>}
    </div>
  );
}
function Secao({ titulo, desc, children }: { titulo: string; desc?: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-xl font-semibold tracking-tight text-brand-dark">{titulo}</h2>
      {desc && <p className="text-sm text-brand-dark/65">{desc}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

// lista comprida que começa fechada e abre com um clique
function Recolhivel({ titulo, children }: { titulo: React.ReactNode; children: React.ReactNode }) {
  return (
    <details className="group mt-4 rounded-2xl border border-black/10 bg-white">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 font-semibold text-brand-dark [&::-webkit-details-marker]:hidden">
        <span>{titulo}</span>
        <span className="shrink-0 text-sm font-bold text-[#0f7480]"><span className="group-open:hidden">Ver lista ▾</span><span className="hidden group-open:inline">Fechar ▴</span></span>
      </summary>
      <div className="px-4 pb-4">{children}</div>
    </details>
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

// Panorama das notas (0 a 10): rosca + faixas. Sem nenhuma nota, não aparece.
function Rosca({ titulo, notas, cor }: { titulo: string; notas: number[]; cor: string }) {
  const alta = notas.filter((n) => n >= 8).length, meio = notas.filter((n) => n >= 6 && n < 8).length, baixa = notas.length - alta - meio;
  const mediaGeral = notas.length ? notas.reduce((a, b) => a + b, 0) / notas.length : null;
  const faixas = [
    { rotulo: "8 a 10", n: alta, cor: "#2f9e62" },
    { rotulo: "6 a 7", n: meio, cor: "#f2b705" },
    { rotulo: "0 a 5", n: baixa, cor: "#e5534b" },
  ];
  const R = 46, C = 2 * Math.PI * R;
  let acumulado = 0;
  return (
    <div className="flex flex-col items-center text-center">
      <p className="text-sm font-bold" style={{ color: cor }}>{titulo}</p>
      {notas.length === 0 ? (
        <p className="mt-6 text-sm text-brand-dark/55">Sem notas ainda</p>
      ) : (
        <>
          <div className="relative mt-2 h-36 w-36">
            <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
              <circle cx="60" cy="60" r={R} fill="none" stroke="#eef0f0" strokeWidth="14" />
              {faixas.filter((f) => f.n > 0).map((f) => {
                const tam = (f.n / notas.length) * C;
                const el = <circle key={f.rotulo} cx="60" cy="60" r={R} fill="none" stroke={f.cor} strokeWidth="14" strokeDasharray={`${tam - 1.5} ${C - tam + 1.5}`} strokeDashoffset={-acumulado} />;
                acumulado += tam;
                return el;
              })}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center"><span className="text-3xl font-semibold tabular-nums tracking-tight text-brand-dark">{fmt(mediaGeral)}</span><span className="text-[11px] text-brand-dark/55">média · {notas.length} {notas.length === 1 ? "nota" : "notas"}</span></div>
          </div>
          <div className="mt-3 flex flex-wrap justify-center gap-1.5">
            {faixas.map((f) => (
              <span key={f.rotulo} className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold" style={{ background: `color-mix(in srgb, ${f.cor} 14%, white)`, color: "#1f3b3f" }}><span className="h-2 w-2 rounded-full" style={{ background: f.cor }} />{f.rotulo}: {pct(f.n, notas.length)}%</span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
function Panorama({ coord, fam, prof }: { coord: number[]; fam: number[]; prof: number[] }) {
  if (coord.length === 0 && fam.length === 0 && prof.length === 0) return null;
  return (
    <div className="rounded-2xl border border-black/5 bg-white p-5 shadow-sm">
      <p className="font-semibold text-brand-dark">Notas do projeto (0 a 10)</p>
      <p className="text-xs text-brand-dark/60">Cada avaliação deu uma nota de 0 a 10. Coordenadores e famílias avaliam a continuidade; professores, a contribuição para as crianças. A média é a soma das notas dividida pela quantidade de notas.</p>
      <div className="mt-4 grid gap-6 sm:grid-cols-3 sm:divide-x sm:divide-black/10">
        <Rosca titulo="Coordenadores" notas={coord} cor="#14909E" />
        <Rosca titulo="Famílias" notas={fam} cor="#e0883a" />
        <Rosca titulo="Contribuição (professores)" notas={prof} cor="#8E5BB5" />
      </div>
    </div>
  );
}

export function PainelDecisao({ embutido = false, titulo = "Painel de decisão" }: { embutido?: boolean; titulo?: string }) {
  const [escolas, setEscolas] = useState<Escola[] | null>(null);
  const [erro, setErro] = useState("");
  const [municipio, setMunicipio] = useState("");
  const [buscaMun, setBuscaMun] = useState("");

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
    const nenhuma = base.filter((e) => !e.coord && e.familias.length === 0 && !e.professores?.length).length;
    const comProf = base.filter((e) => e.professores?.length).length;
    const respProf = base.flatMap((e) => e.professores ?? []);
    const respCoord = comCoord.map((e) => e.coord as Resp);
    const respFam = base.flatMap((e) => e.familias);

    const comPct = (rotulo: string, x: { melhorou: number; piorou: number; total: number }): Item => ({ rotulo, ...x, pct: x.total ? pct(x.melhorou, x.total) : null });
    const aspCoord = GRADE_COORD.itens.map((i) => comPct(i.rotulo, placar(respCoord, i.id)));
    const aspFam = GRADE_FAM.itens.map((i) => comPct(i.rotulo, placar(respFam, i.id)));

    const mc = melhoraGeral(respCoord, GRADE_COORD.itens);
    const mf = melhoraGeral(respFam, GRADE_FAM.itens);
    const aspProf = GRADE_PROF.itens.map((i) => comPct(i.rotulo, placar(respProf, i.id, "q4")));
    const mp = melhoraGeral(respProf, GRADE_PROF.itens, "q4");
    const notasProf = respProf.map((r) => nota(r, "q9")).filter((n): n is number => n !== null);
    const notaProf = media(notasProf);
    const notaCoord = media(respCoord.map((r) => nota(r, "q11")).filter((n): n is number => n !== null));
    const notaFam = media(respFam.map((r) => nota(r, "q8")).filter((n): n is number => n !== null));
    const incorporado = respCoord.length ? pct(respCoord.filter((r) => Number(r.q2) >= 4).length, respCoord.length) : null;
    const conhecem = respFam.length ? pct(respFam.filter((r) => r.q2 === "1").length, respFam.length) : null;

    const porMun = muns.map((m) => {
      const es = (escolas ?? []).filter((e) => e.municipio === m);
      return { municipio: m, total: es.length, coord: es.filter((e) => e.coord).length, fam: es.filter((e) => e.familias.length > 0).length, prof: es.filter((e) => e.professores?.length).length };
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
    return { comProf, respProf: respProf.length, aspProf, mp, notasProf, notaProf, notasCoord, notasFam, total, comCoord: comCoord.length, comFam: comFam.length, ambas, nenhuma, respFam: respFam.length, aspCoord, aspFam, mc, mf, notaCoord, notaFam, incorporado, conhecem, porMun, alertas, pendentes };
  }, [base, escolas, muns, municipio]);

  const leitura = useMemo(() => {
    if (!escolas || !d.total) return [] as string[];
    const t: string[] = [];
    t.push(`${d.comCoord} de ${d.total} escolas (${pct(d.comCoord, d.total)}%) já têm avaliação do coordenador e ${d.comFam} (${pct(d.comFam, d.total)}%) já têm respostas de famílias. ${d.nenhuma} ainda não têm nenhuma avaliação.`);
    const ordem = (l: Item[]) => l.filter((a) => a.pct !== null).sort((a, b) => (b.pct as number) - (a.pct as number));
    const oc = ordem(d.aspCoord), of = ordem(d.aspFam);
    if (oc.length) t.push(`Para os coordenadores, o item mais bem avaliado é "${oc[0].rotulo}" (${oc[0].pct}% veem melhora) e o menos bem avaliado é "${oc[oc.length - 1].rotulo}" (${oc[oc.length - 1].pct}%).`);
    if (of.length) t.push(`Para as famílias, o comportamento que mais melhorou é "${of[0].rotulo}" (${of[0].pct}%) e o que menos melhorou é "${of[of.length - 1].rotulo}" (${of[of.length - 1].pct}%).`);
    if (d.notaCoord !== null || d.notaFam !== null) t.push(`A continuidade do projeto recebe nota ${fmt(d.notaCoord)} dos coordenadores e ${fmt(d.notaFam)} das famílias (de 0 a 10).`);
    if (d.alertas.length) t.push(`${d.alertas.length} escola(s) pedem atenção. Veja a lista abaixo.`);
    return t;
  }, [d, escolas]);

  const rank = (l: Item[]) => l.filter((a) => a.pct !== null).sort((a, b) => (b.pct as number) - (a.pct as number));
  const rc = rank(d.aspCoord), rf = rank(d.aspFam), rp = rank(d.aspProf);
  const melhorProf = rp[0] && (rp[0].pct as number) > 0 ? rp[0] : null, piorProf = rp.length > 1 ? rp[rp.length - 1] : null;
  const melhorCoord = rc[0] && (rc[0].pct as number) > 0 ? rc[0] : null, piorCoord = rc.length > 1 ? rc[rc.length - 1] : null, melhorFam = rf[0] && (rf[0].pct as number) > 0 ? rf[0] : null;

  if (erro) return <p className="p-8 text-sm text-red-700">{erro}</p>;
  if (!escolas) return <p className="p-8 text-sm text-brand-dark/60">Carregando…</p>;

  const pm = d.porMun.filter((m) => m.municipio.toLowerCase().includes(buscaMun.trim().toLowerCase()));
  const gruposMun = [
    { titulo: "Sem nenhuma avaliação", desc: "Nenhuma escola avaliada ainda. Prioridade para o contato.", cor: "#c0392b", itens: pm.filter((m) => m.coord === 0 && m.fam === 0 && m.prof === 0) },
    { titulo: "Em andamento", desc: "Já tem alguma avaliação, mas falta completar.", cor: "#e0883a", itens: pm.filter((m) => (m.coord > 0 || m.fam > 0 || m.prof > 0) && !(m.coord === m.total && m.fam > 0)) },
    { titulo: "Completo", desc: "Todas as escolas avaliadas pelo coordenador e com respostas de famílias.", cor: "#1f9d5c", itens: pm.filter((m) => m.coord === m.total && m.fam > 0) },
  ];

  return (
    <div className={embutido ? "" : "max-w-[112.5rem] p-4 sm:p-8"}>
      <div className={embutido ? "" : "rounded-2xl border border-black/5 bg-white p-4 shadow-sm sm:p-5"}>
        {!embutido && <TituloPagina descricao="Quem já avaliou, o que as respostas mostram e onde agir." acao={<Indicador valor={d.comCoord + d.respFam + d.respProf} rotulo="avaliações" />}>{titulo}</TituloPagina>}

        <div className="mt-4">
          <select value={municipio} onChange={(e) => { setMunicipio(e.target.value); }} className="rounded-lg border border-black/10 bg-white px-3 py-2 text-sm" aria-label="Município">
            <option value="">Todos os municípios</option>
            {muns.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </div>

        {d.total === 0 ? (
          <p className="mt-6 rounded-xl border border-dashed border-black/10 p-6 text-center text-sm text-brand-dark/70">Ainda não há escolas aprovadas no programa nesta edição.</p>
        ) : (
          <>
            <div className="mt-5 grid gap-3 lg:grid-cols-3">
              <div className="rounded-2xl bg-gradient-to-br from-[#E3F4F5] to-white p-4 ring-1 ring-[#14909E]/20">
                <p className="flex items-center gap-2 text-sm font-bold text-[#0f7480]"><BuildingIcon className="h-5 w-5" /> Quem já avaliou</p>
                <p className="mt-2 text-sm text-brand-dark/85"><b>{d.comCoord}</b> de <b>{d.total}</b> escolas têm avaliação do coordenador ({pct(d.comCoord, d.total)}%), <b>{d.comFam}</b> têm respostas de famílias ({pct(d.comFam, d.total)}%) e <b>{d.comProf}</b> de professores ({pct(d.comProf, d.total)}%).</p>
                <div className="mt-3"><Barra valor={pct(d.comCoord, d.total)} cor="#14909E" /></div>
              </div>
              <div className="rounded-2xl bg-gradient-to-br from-[#E8F6EE] to-white p-4 ring-1 ring-[#2f9e62]/20">
                <p className="flex items-center gap-2 text-sm font-bold text-[#1f7a48]"><AwardIcon className="h-5 w-5" /> Destaque</p>
                {melhorCoord ? <p className="mt-2 text-sm text-brand-dark/85">Para os coordenadores, o que mais melhorou é <b>{melhorCoord.rotulo}</b> ({melhorCoord.pct}%).</p> : <p className="mt-2 text-sm text-brand-dark/60">Ainda sem avaliações dos coordenadores.</p>}
                {melhorFam && <p className="mt-1.5 text-sm text-brand-dark/85">Para as famílias: <b>{melhorFam.rotulo}</b> ({melhorFam.pct}%).</p>}
                {melhorProf && <p className="mt-1.5 text-sm text-brand-dark/85">Para os professores: <b>{melhorProf.rotulo}</b> ({melhorProf.pct}%).</p>}
              </div>
              <div className="rounded-2xl bg-gradient-to-br from-[#FFF3DC] to-white p-4 ring-1 ring-[#e0883a]/25">
                <p className="flex items-center gap-2 text-sm font-bold text-[#a35a12]"><AlertIcon className="h-5 w-5" /> Atenção</p>
                <p className="mt-2 text-sm text-brand-dark/85"><b>{d.nenhuma}</b> escolas ainda não têm nenhuma avaliação.{d.alertas.length ? <> E <b>{d.alertas.length}</b> {d.alertas.length === 1 ? "escola pede" : "escolas pedem"} atenção pelas respostas.</> : null}</p>
                {piorCoord && <p className="mt-1.5 text-sm text-brand-dark/85">Item que menos melhorou (coordenadores): <b>{piorCoord.rotulo}</b> ({piorCoord.pct}%).</p>}
                {piorProf && <p className="mt-1.5 text-sm text-brand-dark/85">Item que menos melhorou (professores): <b>{piorProf.rotulo}</b> ({piorProf.pct}%).</p>}
              </div>
            </div>

            <Secao titulo="1. Resultados gerais do projeto" desc="Melhora = quem marcou “melhorou um pouco” ou “melhorou significativamente”, sem contar “não consigo avaliar”.">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
                <Cartao titulo="Melhora vista pelos coordenadores" valor={d.mc.pct === null ? "—" : `${d.mc.pct}%`} sub={`média dos 6 aspectos · ${d.mc.total} respostas`} cor="#14909E" Icone={CheckIcon} />
                <Cartao titulo="Melhora vista pelas famílias" valor={d.mf.pct === null ? "—" : `${d.mf.pct}%`} sub={`média dos 6 comportamentos · ${d.mf.total} respostas`} cor="#e0883a" Icone={HeartIcon} />
                <Cartao titulo="Melhora vista pelos professores" valor={d.mp.pct === null ? "—" : `${d.mp.pct}%`} sub={`média dos 6 aspectos · ${d.mp.total} respostas`} cor="#8E5BB5" Icone={CheckIcon} />
                <Cartao titulo="Notas (0 a 10)" valor={
                  <div className="divide-y divide-black/[0.07]">
                    {([["Coordenadores", d.notaCoord], ["Famílias", d.notaFam], ["Professores", d.notaProf]] as const).map(([quem, n]) => (
                      <div key={quem} className="flex items-center justify-between gap-2 py-1.5">
                        <span className="text-sm font-medium tracking-normal text-brand-dark/75">{quem}</span>
                        <span className="text-2xl font-semibold">{fmt(n)}</span>
                      </div>
                    ))}
                  </div>
                } sub="Continuidade do projeto; nos professores, contribuição para as crianças." cor="#1f9d5c" Icone={AwardIcon} />
                <Cartao titulo="Projeto bem incorporado" valor={d.incorporado === null ? "—" : `${d.incorporado}%`} sub={d.conhecem === null ? "das escolas (coordenador)" : `das escolas · ${d.conhecem}% das famílias conhecem bem`} cor="#5b5bd6" Icone={BuildingIcon} />
              </div>
              <div className="mt-4"><Panorama coord={d.notasCoord} fam={d.notasFam} prof={d.notasProf} /></div>
              <div className="mt-4 grid gap-4 lg:grid-cols-3">
                <div className="rounded-2xl border border-black/5 p-4">
                  <p className="font-semibold text-brand-dark">Itens mais bem avaliados — coordenadores</p>
                  <p className="mb-3 text-xs text-brand-dark/60">% que viu melhora, do maior para o menor.</p>
                  <Ranking itens={d.aspCoord} cor="#14909E" />
                </div>
                <div className="rounded-2xl border border-black/5 p-4">
                  <p className="font-semibold text-brand-dark">Itens mais bem avaliados — famílias</p>
                  <p className="mb-3 text-xs text-brand-dark/60">% que viu melhora, do maior para o menor.</p>
                  <Ranking itens={d.aspFam} cor="#e0883a" />
                </div>
                <div className="rounded-2xl border border-black/5 p-4">
                  <p className="font-semibold text-brand-dark">Itens mais bem avaliados — professores</p>
                  <p className="mb-3 text-xs text-brand-dark/60">% que viu melhora, do maior para o menor.</p>
                  <Ranking itens={d.aspProf} cor="#8E5BB5" />
                </div>
              </div>
            </Secao>

            <div className="mt-6 rounded-2xl border border-[#14909E]/20 bg-[#F2FAFA] p-4 text-sm text-brand-dark/85">
              <p className="font-bold text-[#0f7480]">Observação · como os números são calculados</p>
              <ul className="mt-2 space-y-1.5">
                <li><b>Nota de continuidade (0 a 10):</b> vem da pergunta 11 do coordenador e da pergunta 8 das famílias. A dos professores (pergunta 9) mede a contribuição para as crianças, não a continuidade. A média é a soma das notas dividida pela quantidade de notas; resposta sem nota não conta como zero. Cores: 8 a 10 verde, 6 a 7 amarelo, 0 a 5 vermelho.</li>
                <li><b>Melhora:</b> vem da pergunta 5 (nos professores, da pergunta 4), tabela de 1 a 6. Melhorou = marcou 4 ou 5. Piorou = marcou 1 ou 2. O 3 (permaneceu igual) entra no total, e o 6 (não consigo avaliar) fica fora da conta. A porcentagem é o total de “melhorou” dividido pelo total de marcações válidas dos 6 itens.</li>
                <li><b>Famílias:</b> cada resposta conta uma vez, então uma escola com muitas respostas pesa mais na média geral.</li>
                <li><b>Escolas que pedem atenção:</b> nota do coordenador de 6 ou menos, projeto pouco incorporado, melhora abaixo de 40%, ou coordenador e famílias com opiniões muito diferentes.</li>
              </ul>
            </div>

            <Secao titulo="2. Quem já avaliou" desc="Cobertura das escolas do programa.">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
                <Cartao titulo="Escolas do programa" valor={String(d.total)} cor="#5b5bd6" />
                <Cartao titulo="Coordenador avaliou" valor={`${pct(d.comCoord, d.total)}%`} sub={`${d.comCoord} de ${d.total} escolas`} cor="#14909E" />
                <Cartao titulo="Famílias responderam" valor={`${pct(d.comFam, d.total)}%`} sub={`${d.comFam} escolas · ${d.respFam} respostas`} cor="#e0883a" />
                <Cartao titulo="Professores responderam" valor={`${pct(d.comProf, d.total)}%`} sub={`${d.comProf} escolas · ${d.respProf} respostas`} cor="#8E5BB5" />
                <Cartao titulo="Sem nenhuma avaliação" valor={String(d.nenhuma)} sub={`${d.ambas} escolas com coordenador e famílias`} cor="#c0392b" />
              </div>

              {d.porMun.length > 1 && (
                <Recolhivel titulo={<>Situação dos municípios <span className="font-normal text-brand-dark/60">({d.porMun.length})</span></>}>
                  <div className="flex justify-end"><input value={buscaMun} onChange={(e) => setBuscaMun(e.target.value)} placeholder="Buscar município" className="w-full rounded-lg border border-black/10 px-3 py-1.5 text-sm sm:w-56" /></div>
                  <p className="mt-0.5 text-xs text-brand-dark/60">Cada município entra em um grupo, conforme as avaliações das suas escolas. O número mostra escolas com avaliação do coordenador / total.</p>
                  <div className="mt-3 grid gap-3 lg:grid-cols-3">
                    {gruposMun.map((g) => (
                      <div key={g.titulo} className="rounded-xl p-3" style={{ background: `color-mix(in srgb, ${g.cor} 9%, white)`, border: `1px solid color-mix(in srgb, ${g.cor} 25%, white)` }}>
                        <div className="flex items-center justify-between"><p className="text-sm font-bold" style={{ color: g.cor }}>{g.titulo}</p><span className="rounded-full px-2 py-0.5 text-xs font-bold text-white" style={{ background: g.cor }}>{g.itens.length}</span></div>
                        <p className="mt-0.5 text-xs text-brand-dark/60">{g.desc}</p>
                        {g.itens.length === 0 ? <p className="mt-2 text-xs text-brand-dark/50">Nenhum município</p> : (
                          <div className="mt-2 flex max-h-72 flex-wrap gap-1.5 overflow-y-auto">
                            {g.itens.map((m) => <span key={m.municipio} className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-brand-dark ring-1 ring-black/10" title={`${m.coord} de ${m.total} com coordenador · ${m.fam} de ${m.total} com famílias · ${m.prof} de ${m.total} com professores`}>{m.municipio} <span className="text-brand-dark/50">{m.coord}/{m.total}</span></span>)}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </Recolhivel>
              )}
            </Secao>

            <Secao titulo="3. Escolas que pedem atenção" desc="Sinais para agir: nota baixa, pouca melhora ou coordenador e famílias discordando.">
              {d.alertas.length === 0 ? (
                <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">Nenhum alerta com os dados recebidos até agora.</p>
              ) : (
                <Recolhivel titulo={`${d.alertas.length} ${d.alertas.length === 1 ? "escola pede" : "escolas pedem"} atenção`}>
                <ul className="grid gap-3 lg:grid-cols-2">
                  {d.alertas.map(({ escola, motivos }) => (
                    <li key={escola.escola_id} className="rounded-xl border border-amber-200 bg-amber-50/60 p-3">
                      <p className="font-semibold text-brand-dark">{escola.escola} <span className="font-normal text-brand-dark/60">· {escola.municipio}</span></p>
                      <ul className="mt-1 space-y-0.5 text-sm text-brand-dark/80">{motivos.map((m) => <li key={m}>• {m}</li>)}</ul>
                    </li>
                  ))}
                </ul>
                </Recolhivel>
              )}
            </Secao>
          </>
        )}
      </div>
    </div>
  );
}
