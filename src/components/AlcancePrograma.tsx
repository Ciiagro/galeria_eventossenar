"use client";

import { useEffect, useState } from "react";
import { apiGet } from "@/lib/api";

type Mun = { id: number | string; nome: string; total_documentos?: number; escolas_total: number };

const VERDE = "#0A6B36";

function Icone({ tipo }: { tipo: "mun" | "escola" | "prof" | "alunos" }) {
  const c = "h-7 w-7 shrink-0";
  if (tipo === "mun")
    return <svg viewBox="0 0 24 24" fill="#12A04A" className={c} aria-hidden><path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" /></svg>;
  if (tipo === "escola")
    return <svg viewBox="0 0 24 24" fill="none" stroke="#1F6FB5" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={c} aria-hidden><path d="M2 10l10-5 10 5-10 5z" /><path d="M6 12v5c0 1.5 3 3 6 3s6-1.5 6-3v-5" /></svg>;
  if (tipo === "prof")
    return <svg viewBox="0 0 24 24" fill="none" stroke="#B07A00" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={c} aria-hidden><rect x="3" y="4" width="18" height="12" rx="1.5" /><path d="M8 20h8M12 16v4" /></svg>;
  return <svg viewBox="0 0 24 24" fill="none" stroke="#12A04A" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={c} aria-hidden><circle cx="9" cy="8" r="3" /><circle cx="17" cy="9" r="2.4" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M15 14.5c3 0 6 1.7 6 5" /></svg>;
}

function Linha({ tipo, valor, rotulo }: { tipo: "mun" | "escola" | "prof" | "alunos"; valor: string; rotulo: string }) {
  return (
    <li className="flex items-center gap-2.5">
      <Icone tipo={tipo} />
      <div className="leading-tight">
        <p className="whitespace-nowrap text-lg font-extrabold text-brand-dark">{valor}</p>
        <p className="text-xs text-brand-dark/70">{rotulo}</p>
      </div>
    </li>
  );
}

export function AlcancePrograma({ municipios }: { municipios: Mun[] }) {
  const [prof, setProf] = useState<number | null>(null);
  const [alu, setAlu] = useState<number | null>(null);
  const [idade, setIdade] = useState<{ i3: number; i4: number; i5: number } | null>(null);
  useEffect(() => {
    apiGet("/api/admin/municipios-numeros")
      .then((r) => {
        const v = Object.values(r?.por_municipio ?? {}) as { professores: number; alunos: number; infantil_3?: number; infantil_4?: number; infantil_5?: number }[];
        const soma = (f: (x: (typeof v)[number]) => number) => v.reduce((s, x) => s + f(x), 0);
        setProf(soma((x) => x.professores || 0));
        setAlu(soma((x) => x.alunos || 0));
        setIdade({ i3: soma((x) => x.infantil_3 || 0), i4: soma((x) => x.infantil_4 || 0), i5: soma((x) => x.infantil_5 || 0) });
      })
      .catch(() => null);
  }, []);

  const part = municipios.filter((m) => (m.escolas_total ?? 0) > 0);
  const total = municipios.length;
  const pct = total ? Math.round((part.length / total) * 1000) / 10 : 0;
  const escolas = part.reduce((s, m) => s + (m.escolas_total ?? 0), 0);
  const fmt = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString("pt-BR"));
  const R = 52;
  const C = 2 * Math.PI * R;

  return (
    <div className="flex h-full flex-col gap-4">
      <section className="flex flex-1 flex-col justify-center rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5 sm:p-5">
        <div className="mb-3 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#12A04A] text-white shadow-sm">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="h-5 w-5" aria-hidden><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.2" fill="currentColor" /></svg>
          </span>
          <div>
            <h2 className="text-lg font-extrabold" style={{ color: VERDE }}>Alcance no Ceará</h2>
            <p className="text-xs text-brand-dark/65">Quanto do estado o programa já cobre.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-5">
          <div className="relative mx-auto h-[170px] w-[170px] shrink-0">
            <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden>
              <circle cx="60" cy="60" r={R} fill="none" stroke="#E6E8E7" strokeWidth={13} />
              <circle cx="60" cy="60" r={R} fill="none" stroke="#12A04A" strokeWidth={13} strokeLinecap="round" strokeDasharray={`${(Math.min(pct, 100) / 100) * C} ${C}`} />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center leading-tight">
              <span className="text-3xl font-extrabold" style={{ color: VERDE }}>{pct.toLocaleString("pt-BR")}%</span>
              <span className="text-xs text-brand-dark/65">do estado</span>
            </div>
          </div>
          <div className="hidden h-24 w-px bg-black/10 sm:block" />
          <ul className="grid min-w-[240px] flex-1 grid-cols-[auto_auto] justify-start gap-x-8 gap-y-4">
            <Linha tipo="mun" valor={`${part.length} de ${total}`} rotulo="municípios" />
            <Linha tipo="escola" valor={fmt(escolas)} rotulo="escolas" />
            <Linha tipo="prof" valor={fmt(prof)} rotulo="professores" />
            <Linha tipo="alunos" valor={fmt(alu)} rotulo="alunos" />
          </ul>
        </div>
      </section>

      <section className="flex flex-1 flex-col justify-center rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5 sm:p-5">
        <h3 className="mb-3 flex items-center gap-2 text-base font-extrabold text-brand-dark">
          <span className="text-[#12A04A]"><Icone tipo="alunos" /></span>
          Alunos por turma
        </h3>
        <div className="grid grid-cols-3 divide-x divide-black/10">
          {([["Infantil 3", idade?.i3], ["Infantil 4", idade?.i4], ["Infantil 5", idade?.i5]] as const).map(([nome, v], i) => {
            const p = alu && v != null ? Math.round((v / alu) * 100) : 0;
            return (
              <div key={nome} className={i === 0 ? "pr-4" : "px-4"}>
                <p className="text-sm font-semibold text-brand-dark/80">{nome}</p>
                <p className="text-2xl font-extrabold" style={{ color: VERDE }}>{fmt(v)}</p>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-black/[0.08]"><div className="h-full rounded-full bg-[#12A04A]" style={{ width: `${p}%` }} /></div>
                <p className="mt-1 text-xs text-brand-dark/65">{p}% dos alunos</p>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
