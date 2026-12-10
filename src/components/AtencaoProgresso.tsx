"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { apiGet } from "@/lib/api";
import { BookOpenIcon, FileTextIcon, ClipboardListIcon } from "@/components/icons";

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
export function AtencaoProgresso({ pendentes, parte = "ambos" }: { pendentes: number; parte?: "ambos" | "atencao" | "andamento" }) {
  const [dados, setDados] = useState<Entregas | null>(null);
  const [termos, setTermos] = useState(0);
  const [certProntos, setCertProntos] = useState(0);
  const [pend, setPend] = useState<{ relatorios: number; acoes: number } | null>(null);

  useEffect(() => {
    let montado = true;
    apiGet("/api/admin/entregas").then((r) => { if (montado) setDados(r); }).catch(() => null);
    apiGet("/api/admin/pendentes-validacao").then((r) => { if (montado && r && typeof r.relatorios === "number") setPend({ relatorios: r.relatorios, acoes: r.acoes ?? 0 }); }).catch(() => null);
    apiGet("/api/admin/certificados")
      .then((r) => { if (montado) setCertProntos((r?.coordenadores ?? []).filter((c: { pode_liberar?: boolean; liberado?: boolean }) => c.pode_liberar && !c.liberado).length); })
      .catch(() => null);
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
    const progresso = dados.colunas.map((c) => {
      const feitos = dados.municipios.filter((m) => completo(m, c)).length;
      return { ...c, feitos, total: dados.municipios.length };
    });
    // quem está com algum documento vencido sem enviar (com os nomes, para agir)
    const nomesAtraso: string[] = [];
    for (const m of dados.municipios) {
      if (abertas.filter((x) => x.atrasado).some((c) => !completo(m, c))) nomesAtraso.push(m.nome ?? "—");
    }
    const nomesSemNada = dados.municipios.filter((m) => Object.keys(m.entregas ?? {}).length === 0).map((m) => m.nome ?? "—");
    // próximo prazo a vencer entre os documentos ainda abertos e incompletos
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    const proximo = progresso
      .filter((p) => p.aberto && !p.atrasado && p.prazo && p.feitos < p.total)
      .map((p) => ({ ...p, dias: Math.ceil((new Date(`${p.prazo!.slice(0, 10)}T00:00:00`).getTime() - hoje.getTime()) / 86400000) }))
      .sort((a, b) => a.dias - b.dias)[0] ?? null;
    // % de entregas em atraso: do que já deveria ter sido entregue (prazos vencidos), quanto falta
    const vencidas = abertas.filter((x) => x.atrasado);
    const esperadas = vencidas.length * dados.municipios.length;
    const feitas = vencidas.reduce((soma, c) => soma + dados.municipios.filter((m) => completo(m, c)).length, 0);
    const pctAtraso = esperadas > 0 ? Math.round(((esperadas - feitas) / esperadas) * 100) : 0;
    const pctMunAtraso = dados.municipios.length > 0 ? Math.round((nomesAtraso.length / dados.municipios.length) * 100) : 0;
    return { progresso, nomesAtraso, nomesSemNada, proximo, pctAtraso, pctMunAtraso, temVencidas: vencidas.length > 0, totalVencidas: vencidas.length,
      // quem está mais atrasado: mais documentos vencidos pendentes; no empate, mais escolas sem enviar
      // (todos podem ter o mesmo prazo, então o que diferencia é o tamanho do que falta)
      ranking: dados.municipios.map((m) => {
        const pend = vencidas.filter((c) => !completo(m, c));
        const escolasFalta = pend.reduce((soma, c) => {
          const cel = m.entregas?.[c.nome];
          return soma + (m.escolas.length === 0 ? 1 : m.escolas.filter((e) => !cel?.escolas?.[e.id]).length);
        }, 0);
        const escolasEsperadas = vencidas.length * Math.max(m.escolas.length, 1);
        return { id: m.id, nome: m.nome ?? "—", faltam: pend.length, escolasFalta, escolasEsperadas };
      }).filter((r) => r.faltam > 0).sort((a, b) => b.faltam - a.faltam || b.escolasFalta / b.escolasEsperadas - a.escolasFalta / a.escolasEsperadas || b.escolasFalta - a.escolasFalta || a.nome.localeCompare(b.nome, "pt-BR")).slice(0, 5),
      totalComAtraso: nomesAtraso.length, emAtraso: progresso.filter((p) => p.atrasado && p.feitos < p.total) };
  }, [dados]);

  const lista = (nomes: string[]) => (nomes.length === 0 ? "" : nomes.slice(0, 3).join(", ") + (nomes.length > 3 ? ` e mais ${nomes.length - 3}` : ""));
  const itens: { n: number; texto: string; detalhe?: string; href: string; fundo: string; cor: string }[] = [
    ...(pend
      ? [
          { n: pend.relatorios, texto: pend.relatorios === 1 ? "relatório aguardando validação" : "relatórios aguardando validação", href: "/admin/pendencias", fundo: "#FDE2E2", cor: "#9B1C1C" },
          { n: pend.acoes, texto: pend.acoes === 1 ? "ação pedagógica aguardando validação" : "ações pedagógicas aguardando validação", href: "/admin/acoes-pedagogicas", fundo: "#FDE2E2", cor: "#9B1C1C" },
        ]
      : [{ n: pendentes, texto: pendentes === 1 ? "envio aguardando validação" : "envios aguardando validação", href: "/admin/pendencias", fundo: "#FDE2E2", cor: "#9B1C1C" }]),
    { n: certProntos, texto: certProntos === 1 ? "coordenador pronto para receber o certificado" : "coordenadores prontos para receber o certificado", href: "/admin/certificados", fundo: "#DDF3E4", cor: "#17613B" },
    { n: termos, texto: termos === 1 ? "termo de adesão para analisar" : "termos de adesão para analisar", href: "/admin/termo-adesao", fundo: "#FFE8D1", cor: "#9A3B00" },
    { n: analise?.nomesAtraso.length ?? 0, texto: ((analise?.nomesAtraso.length ?? 0) === 1 ? "município com envio vencido" : "municípios com envio vencido") + ` · ${analise?.pctMunAtraso ?? 0}% dos participantes`, detalhe: lista(analise?.nomesAtraso ?? []), href: "/admin/entregas", fundo: "#FFF1CC", cor: "#7A5200" },
    { n: analise?.nomesSemNada.length ?? 0, texto: (analise?.nomesSemNada.length ?? 0) === 1 ? "município sem nenhum envio" : "municípios sem nenhum envio", detalhe: lista(analise?.nomesSemNada ?? []), href: "/admin/entregas", fundo: "#E2EFFB", cor: "#0F4C85" },
  ].filter((i) => i.n > 0);

  return (
    <section className={`mb-4 grid gap-4 ${parte === "ambos" ? "xl:grid-cols-[1fr_1.2fr]" : ""}`}>
      {parte !== "andamento" && (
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
          <ul className="mt-4 grid gap-3 md:grid-cols-3">
            {itens.map((i) => (
              <li key={i.texto}>
                <Link href={i.href} className="flex h-full items-start gap-4 rounded-2xl px-5 py-4 transition hover:-translate-y-0.5 hover:shadow-md" style={{ background: i.fundo, color: i.cor }}>
                  <span className="min-w-[2.75rem] text-4xl font-extrabold leading-none">{i.n}</span>
                  <span className="flex-1 text-sm font-bold">{i.texto}{i.detalhe && <span className="mt-1 block text-xs font-medium opacity-80">{i.detalhe}</span>}</span>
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
        {analise && analise.ranking.length > 0 && (
          <div className="mt-4">
            <p className="mb-2 text-sm font-extrabold text-brand-dark">Quem está mais atrasado</p>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {analise.ranking.map((r) => {
                const pct = Math.round((r.escolasFalta / r.escolasEsperadas) * 100);
                return (
                  <li key={String(r.id)}>
                    <Link href={`/municipios/${r.id}`} className="block rounded-xl border border-black/5 bg-[#FFF8F7] px-4 py-3 transition hover:-translate-y-0.5 hover:shadow-md">
                      <span className="block truncate text-sm font-extrabold text-brand-dark">{r.nome}</span>
                      <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-black/[0.07]"><span className="block h-full rounded-full bg-[#D64545]" style={{ width: `${pct}%` }} /></span>
                      <span className="mt-2 flex items-baseline justify-between">
                        <span className="text-base font-extrabold text-[#9B1C1C]">{pct}%</span>
                        <span className="text-xs font-medium text-brand-dark/85">{r.escolasFalta} {r.escolasFalta === 1 ? "escola" : "escolas"}</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            {analise.totalComAtraso > analise.ranking.length && (
              <Link href="/admin/entregas" className="mt-2 inline-block text-xs font-bold text-[#0A6B36] hover:underline">Ver todos os {analise.totalComAtraso} municípios em atraso →</Link>
            )}
          </div>
        )}
      </div>
      )}

      {parte !== "atencao" && (
      <div className="flex flex-col rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
        <h2 className="flex items-center gap-3 text-lg font-extrabold text-[#0A6B36]">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#12A04A] text-white shadow-sm">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden><path d="M4 12l5 5L20 6" /></svg>
          </span>
          Andamento do envio dos relatórios
          {analise?.temVencidas && (
            <span className="ml-auto rounded-full bg-[#FDE2E2] px-3 py-1 text-xs font-bold text-[#9B1C1C]">{analise.pctAtraso}% das entregas em atraso</span>
          )}
        </h2>
        {!analise ? (
          <p className="mt-4 text-sm text-brand-dark/70">Carregando...</p>
        ) : analise.progresso.length === 0 ? (
          <p className="mt-4 rounded-2xl bg-[#DDF3E4] px-4 py-3 text-sm font-semibold text-[#17613B]">Nenhum documento aberto para envio agora.</p>
        ) : (
          <div className="mt-3 flex flex-1 flex-col overflow-hidden rounded-xl border border-black/5">
            {(() => {
              type P = (typeof analise.progresso)[number];
              const grupos: { titulo: string; itens: Record<string, P> }[] = [];
              analise.progresso.forEach((p) => {
                const partes = p.nome.split(" - ");
                const titulo = partes.length > 1 ? partes[partes.length - 1] : p.nome;
                const tipo = partes.length > 1 ? (partes[0].startsWith("Lista") ? "lista" : "relatorio") : "unico";
                let g = grupos.find((x) => x.titulo === titulo);
                if (!g) { g = { titulo, itens: {} }; grupos.push(g); }
                g.itens[tipo] = p;
              });
              const celula = (p?: P) => {
                if (!p) return <div className="text-xs text-brand-dark/40">—</div>;
                const pct = p.total > 0 ? Math.round((p.feitos / p.total) * 100) : 0;
                const atrasoReal = p.atrasado && p.feitos < p.total;
                return (
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-extrabold text-brand-dark">{pct}% <span className="font-semibold text-brand-dark/85">({p.feitos}/{p.total})</span></span>
                      {!p.aberto ? (
                        <span className="whitespace-nowrap rounded-full bg-[#E2EFFB] px-2 py-0.5 text-[11px] font-bold text-[#0F4C85]">abre {p.abre ? br(p.abre).slice(0, 5) : ""}</span>
                      ) : p.atrasado ? (
                        <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold ${atrasoReal ? "bg-[#FDE2E2] text-[#9B1C1C]" : "bg-[#DDF3E4] text-[#17613B]"}`}>{100 - pct}% atraso</span>
                      ) : (
                        <span className="whitespace-nowrap rounded-full bg-[#E3E8E5] px-2 py-0.5 text-[11px] font-bold text-brand-dark/85">no prazo</span>
                      )}
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-black/[0.07]">
                      <div className={`h-full rounded-full ${atrasoReal ? "bg-[#D64545]" : "bg-[#0A7A3E]"}`} style={{ width: `${pct}%` }} />
                    </div>
                    <p className="mt-0.5 text-xs font-medium text-brand-dark/85">{p.prazo ? `prazo ${br(p.prazo)}` : "sem prazo"}</p>
                  </div>
                );
              };
              return (
                <>
                  <div className="grid grid-cols-[124px_1fr_1fr] gap-3 bg-[var(--tab-fundo,#F1F8F3)] px-3 py-2 text-[13px] font-extrabold uppercase tracking-wide text-brand-dark/85">
                    <span className="inline-flex items-center gap-1.5"><BookOpenIcon className="h-[18px] w-[18px] shrink-0 text-[#12A04A]" />Formação</span>
                    <span className="inline-flex items-center gap-1.5"><FileTextIcon className="h-[18px] w-[18px] shrink-0 text-[#12A04A]" />Relatório</span>
                    <span className="inline-flex items-center gap-1.5"><ClipboardListIcon className="h-[18px] w-[18px] shrink-0 text-[#12A04A]" />Lista de presença</span>
                  </div>
                  {grupos.map((g) => (
                    <div key={g.titulo} className="grid flex-1 grid-cols-[124px_1fr_1fr] items-center gap-3 border-t border-black/5 px-3 py-2">
                      <span className="whitespace-nowrap text-sm font-extrabold text-brand-dark">{g.itens.unico ? g.titulo : g.titulo.replace(" Formação", "")}{!g.itens.unico && <span className="ml-1 text-sm font-extrabold text-brand-dark">Formação</span>}</span>
                      {g.itens.unico ? (
                        <div className="col-span-2">{celula(g.itens.unico)}</div>
                      ) : (
                        <>{celula(g.itens.relatorio)}{celula(g.itens.lista)}</>
                      )}
                    </div>
                  ))}
                </>
              );
            })()}
          </div>
        )}
      </div>
      )}
    </section>
  );
}
