"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { apiGet } from "@/lib/api";

type Coluna = { nome: string; abre: string; prazo: string | null; aberto: boolean; atrasado: boolean };
type MunicipioEntregas = {
  id: number | string; nome: string | null;
  entregas: Record<string, { escolas?: Record<string, unknown> }>;
  escolas: { id: string; nome: string }[];
};
type Entregas = { colunas: Coluna[]; municipios: MunicipioEntregas[] };

const br = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const rotulo = (nome: string) => nome.replace("Relatório de Formação", "Relatório").replace(" - ", " · ");

// Painel do administrador: o que precisa de atenção hoje + andamento de cada documento do projeto.
export function AtencaoProgresso({ pendentes }: { pendentes: number }) {
  const [dados, setDados] = useState<Entregas | null>(null);
  const [termos, setTermos] = useState(0);

  useEffect(() => {
    let montado = true;
    apiGet("/api/admin/entregas").then((r) => { if (montado) setDados(r); }).catch(() => null);
    apiGet("/api/admin/adesoes")
      .then((r) => { if (montado && Array.isArray(r)) setTermos(r.filter((a: { status?: string }) => a.status === "enviada").length); })
      .catch(() => null);
    return () => { montado = false; };
  }, []);

  const analise = useMemo(() => {
    if (!dados) return null;
    const completo = (m: MunicipioEntregas, c: Coluna) => {
      const cel = m.entregas?.[c.nome];
      if (!cel) return false;
      return m.escolas.length === 0 || m.escolas.every((e) => cel.escolas?.[e.id]);
    };
    const abertas = dados.colunas.filter((c) => c.aberto);
    const progresso = abertas.map((c) => {
      const feitos = dados.municipios.filter((m) => completo(m, c)).length;
      return { ...c, feitos, total: dados.municipios.length };
    }).filter((p) => p.feitos < p.total || !p.atrasado); // concluídos e já vencidos saem da lista
    // quem está com algum documento vencido sem enviar (com os nomes, para agir)
    const nomesAtraso: string[] = [];
    for (const m of dados.municipios) {
      if (abertas.filter((x) => x.atrasado).some((c) => !completo(m, c))) nomesAtraso.push(m.nome ?? "—");
    }
    const nomesSemNada = dados.municipios.filter((m) => Object.keys(m.entregas ?? {}).length === 0).map((m) => m.nome ?? "—");
    // próximo prazo a vencer entre os documentos ainda abertos e incompletos
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    const proximo = progresso
      .filter((p) => !p.atrasado && p.prazo && p.feitos < p.total)
      .map((p) => ({ ...p, dias: Math.ceil((new Date(`${p.prazo!.slice(0, 10)}T00:00:00`).getTime() - hoje.getTime()) / 86400000) }))
      .sort((a, b) => a.dias - b.dias)[0] ?? null;
    return { progresso, nomesAtraso, nomesSemNada, proximo };
  }, [dados]);

  const lista = (nomes: string[]) => (nomes.length === 0 ? "" : nomes.slice(0, 3).join(", ") + (nomes.length > 3 ? ` e mais ${nomes.length - 3}` : ""));
  const itens: { n: number; texto: string; detalhe?: string; href: string; fundo: string; cor: string }[] = [
    { n: pendentes, texto: pendentes === 1 ? "documento aguardando validação" : "documentos aguardando validação", href: "/admin/pendencias", fundo: "#FDE2E2", cor: "#9B1C1C" },
    { n: termos, texto: termos === 1 ? "termo de adesão para analisar" : "termos de adesão para analisar", href: "/admin/termo-adesao", fundo: "#FFE8D1", cor: "#9A3B00" },
    { n: analise?.nomesAtraso.length ?? 0, texto: (analise?.nomesAtraso.length ?? 0) === 1 ? "município com envio vencido" : "municípios com envio vencido", detalhe: lista(analise?.nomesAtraso ?? []), href: "/admin/entregas", fundo: "#FFF1CC", cor: "#7A5200" },
    { n: analise?.nomesSemNada.length ?? 0, texto: (analise?.nomesSemNada.length ?? 0) === 1 ? "município sem nenhum envio" : "municípios sem nenhum envio", detalhe: lista(analise?.nomesSemNada ?? []), href: "/admin/entregas", fundo: "#E2EFFB", cor: "#0F4C85" },
  ].filter((i) => i.n > 0);

  return (
    <section className="mb-4 grid gap-4 xl:grid-cols-[1fr_1.2fr]">
      <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
        <h2 className="flex items-center gap-3 text-lg font-extrabold text-[#0A6B36]">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#E8590C] text-white shadow-sm">
            <svg viewBox="0 0 24 24" fill="currentColor" className="h-5 w-5" aria-hidden><path d="M12 2a6 6 0 0 0-6 6v3.6L4.3 15a1 1 0 0 0 .9 1.5h13.6a1 1 0 0 0 .9-1.5L18 11.6V8a6 6 0 0 0-6-6zm-2 17a2 2 0 0 0 4 0z" /></svg>
          </span>
          Precisa de atenção
        </h2>
        {itens.length === 0 ? (
          <p className="mt-4 rounded-2xl bg-[#DDF3E4] px-4 py-3 text-sm font-semibold text-[#17613B]">{dados ? "Tudo em dia por aqui. 🎉" : "Carregando..."}</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {itens.map((i) => (
              <li key={i.texto}>
                <Link href={i.href} className="flex items-center gap-3 rounded-xl px-4 py-2 transition hover:-translate-y-0.5 hover:shadow-md" style={{ background: i.fundo, color: i.cor }}>
                  <span className="min-w-[2.25rem] text-2xl font-extrabold leading-none">{i.n}</span>
                  <span className="flex-1 text-sm font-bold">{i.texto}{i.detalhe && <span className="block text-xs font-medium opacity-80">{i.detalhe}</span>}</span>
                  <span aria-hidden className="font-bold">→</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {analise?.proximo && (
          <p className="mt-3 rounded-xl bg-[#F1F8F3] px-4 py-2.5 text-sm text-brand-dark/85">
            <span className="font-bold text-[#0A6B36]">Próximo prazo:</span> {rotulo(analise.proximo.nome)} {analise.proximo.dias <= 0 ? "vence hoje" : `vence em ${analise.proximo.dias} ${analise.proximo.dias === 1 ? "dia" : "dias"}`} e ainda faltam <strong>{analise.proximo.total - analise.proximo.feitos}</strong> {analise.proximo.total - analise.proximo.feitos === 1 ? "município" : "municípios"}.
          </p>
        )}
      </div>

      <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
        <h2 className="flex items-center gap-3 text-lg font-extrabold text-[#0A6B36]">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#12A04A] text-white shadow-sm">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden><path d="M4 12l5 5L20 6" /></svg>
          </span>
          Andamento dos envios
        </h2>
        <p className="mt-1 text-sm text-brand-dark/70">Municípios que já enviaram cada documento (todas as escolas).</p>
        {!analise ? (
          <p className="mt-4 text-sm text-brand-dark/70">Carregando...</p>
        ) : analise.progresso.length === 0 ? (
          <p className="mt-4 rounded-2xl bg-[#DDF3E4] px-4 py-3 text-sm font-semibold text-[#17613B]">Nenhum documento aberto para envio agora.</p>
        ) : (
          <ul className="mt-3 space-y-2.5">
            {analise.progresso.map((p) => {
              const pct = p.total > 0 ? Math.round((p.feitos / p.total) * 100) : 0;
              return (
                <li key={p.nome}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                    <span className="font-bold text-brand-dark">{rotulo(p.nome)}</span>
                    <span className="text-xs font-semibold text-brand-dark/70">
                      {p.prazo ? `Prazo final: ${br(p.prazo)}` : "Sem prazo final"}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-3">
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-black/[0.07]">
                      <div className={`h-full rounded-full ${p.atrasado && p.feitos < p.total ? "bg-[#D64545]" : "bg-[#0A7A3E]"}`} style={{ width: `${pct}%` }} />
                    </div>
                    <span className="whitespace-nowrap text-xs font-bold text-brand-dark/80">{p.feitos} de {p.total} municípios · {pct}%</span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
