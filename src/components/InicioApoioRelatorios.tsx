"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { apiGet, apiGetCache, Documento, EscolaParticipante, ehDocumentoPdf, Municipio } from "@/lib/api";
import { usePerfil } from "@/lib/usePerfil";
import MapaMunicipios, { MunicipioResumoMapa } from "@/components/MapaMunicipios";
import { AlertIcon, AwardIcon, CheckIcon, ClipboardListIcon, FileTextIcon, ImageIcon, MapPinIcon } from "@/components/icons";

// Início do Apoiador de Relatórios: visão macro de tudo o que passa por ele,
// nos municípios em que atua (envios, análises, validações e certificados).
export function InicioApoioRelatorios() {
  const { perfil } = usePerfil();
  const [docs, setDocs] = useState<Documento[] | null>(null);
  const [municipios, setMunicipios] = useState<Municipio[]>([]);
  const [certProntos, setCertProntos] = useState<number | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [mapaDados, setMapaDados] = useState<{ municipios: MunicipioResumoMapa[]; escolas: EscolaParticipante[] } | null>(null);

  useEffect(() => {
    let montado = true;
    apiGet("/api/documentos?fila_analise=1").then((l: Documento[]) => { if (montado) setDocs(l); }).catch((e) => { if (montado) setErro(e.message); });
    apiGetCache("/api/municipios", 30_000).then((m) => { if (montado) setMunicipios(m); }).catch(() => null);
    apiGet("/api/admin/certificados")
      .then((r) => { if (montado) setCertProntos((r?.coordenadores ?? []).filter((c: { pode_liberar?: boolean; liberado?: boolean }) => c.pode_liberar && !c.liberado).length); })
      .catch(() => null);
    apiGet("/api/apoio/mapa")
      .then((r) => { if (montado) setMapaDados({ municipios: r?.municipios ?? [], escolas: r?.escolas_participantes_lista ?? [] }); })
      .catch(() => null);
    return () => { montado = false; };
  }, []);

  const dados = useMemo(() => {
    const ativos = (docs ?? []).filter((d) => !d.arquivado);
    const relatorios = ativos.filter((d) => ehDocumentoPdf(d));
    const acoes = ativos.filter((d) => !ehDocumentoPdf(d));
    const paraAnalisar = (l: Documento[]) => l.filter((d) => !d.analise_status).length;
    const atrasados = relatorios.filter((d) => !d.analise_status && (d.dias_atraso ?? 0) > 0).length;
    const analisados = ativos.filter((d) => d.analise_status).length;
    const validados = ativos.filter((d) => d.status === "aprovado").length;
    const porMunicipio = new Map<number, { enviados: number; para: number; analisados: number; validados: number; atrasados: number }>();
    for (const d of ativos) {
      const m = porMunicipio.get(d.municipio_id) ?? { enviados: 0, para: 0, analisados: 0, validados: 0, atrasados: 0 };
      m.enviados += 1;
      if (!d.analise_status) m.para += 1; else m.analisados += 1;
      if (d.status === "aprovado") m.validados += 1;
      if (!d.analise_status && ehDocumentoPdf(d) && (d.dias_atraso ?? 0) > 0) m.atrasados += 1;
      porMunicipio.set(d.municipio_id, m);
    }
    return { total: ativos.length, paraRel: paraAnalisar(relatorios), paraAcoes: paraAnalisar(acoes), atrasados, analisados, validados, porMunicipio };
  }, [docs]);

  const nomes = useMemo(() => new Map(municipios.map((m) => [m.id, m.nome])), [municipios]);
  const linhas = useMemo(() => {
    const ids = new Set<number>([...(perfil?.municipio_ids ?? []).map(Number), ...dados.porMunicipio.keys()]);
    return Array.from(ids)
      .map((id) => ({ id, nome: nomes.get(id) ?? `Município ${id}`, ...(dados.porMunicipio.get(id) ?? { enviados: 0, para: 0, analisados: 0, validados: 0, atrasados: 0 }) }))
      .sort((a, b) => b.para - a.para || b.atrasados - a.atrasados || a.nome.localeCompare(b.nome));
  }, [perfil?.municipio_ids, dados.porMunicipio, nomes]);

  const hora = new Date().getHours();
  const saudacao = hora < 12 ? "Bom dia" : hora < 18 ? "Boa tarde" : "Boa noite";
  const primeiroNome = (perfil?.nome ?? "").trim().split(/\s+/)[0];
  const totalPara = dados.paraRel + dados.paraAcoes;
  const partes: string[] = [];
  if (dados.paraRel > 0) partes.push(`${dados.paraRel} ${dados.paraRel === 1 ? "relatório" : "relatórios"}`);
  if (dados.paraAcoes > 0) partes.push(`${dados.paraAcoes} ${dados.paraAcoes === 1 ? "ação pedagógica" : "ações pedagógicas"}`);
  const resumo = !docs ? "Carregando seus números..." : partes.length ? `Hoje há ${partes.join(" e ")} para analisar.` : "Tudo em dia por aqui. Nada para analisar agora.";
  const destino = dados.paraRel === 0 && dados.paraAcoes > 0 ? "/analise/acoes" : "/analise";

  const pct = (n: number) => (dados.total > 0 ? Math.round((n / dados.total) * 100) : 0);
  const cards = [
    { t: "Relatórios para analisar", v: dados.paraRel, href: "/analise", Icone: FileTextIcon, cor: "#C2410C", fundo: "#FFEFE0" },
    { t: "Ações pedagógicas para analisar", v: dados.paraAcoes, href: "/analise/acoes", Icone: ImageIcon, cor: "#B4236B", fundo: "#FBE9F1" },
    { t: "Certificados prontos para liberar", v: certProntos, href: "/admin/certificados", Icone: AwardIcon, cor: "#14612E", fundo: "#E8F5EC" },
  ];

  return (
    <div className="p-4 sm:p-8 max-w-[112.5rem]">
      <section className="mb-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-gradient-to-r from-[#0A6B36] to-[#12A04A] px-6 py-5 text-white shadow-sm">
        <div className="min-w-0">
          <p className="text-xl font-extrabold sm:text-2xl">{saudacao}{primeiroNome ? `, ${primeiroNome}` : ""}!</p>
          <p className="mt-1 text-sm font-medium text-white/90 sm:text-base">{resumo}</p>
        </div>
        {totalPara > 0 && (
          <Link href={destino} className="inline-flex items-center gap-2 rounded-xl bg-[#FFC83D] px-5 py-2.5 text-sm font-extrabold text-[#4A3300] shadow-md transition hover:-translate-y-0.5">
            Analisar agora <span aria-hidden>→</span>
          </Link>
        )}
      </section>

      {erro && <div className="mb-4 rounded-lg bg-status-pendente/10 px-4 py-3 text-sm text-status-pendente" role="alert">{erro}</div>}

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        {cards.map((c) => (
          <Link key={c.t} href={c.href} className="flex items-center gap-4 rounded-2xl border border-black/5 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full" style={{ background: c.fundo, color: c.cor }}><c.Icone className="h-6 w-6" /></span>
            <span>
              <span className="block text-3xl font-extrabold leading-none text-[#0F2A1C]">{c.v ?? "—"}</span>
              <span className="mt-1 block text-sm font-semibold text-brand-dark/80">{c.t}</span>
            </span>
          </Link>
        ))}
      </div>

      {mapaDados && (
        <div className="mb-4 rounded-3xl bg-[#E8F5EC] p-3 ring-1 ring-black/5 [&>section]:mb-0">
          <MapaMunicipios municipios={mapaDados.municipios} escolas={mapaDados.escolas} />
        </div>
      )}

      <section className="mb-4 rounded-2xl border border-black/5 bg-white p-5 shadow-sm">
        <h2 className="text-base font-extrabold text-[#0F2A1C]">Do envio à validação</h2>
        <p className="mt-0.5 text-sm text-brand-dark/75">Tudo o que os seus municípios enviaram nesta edição e em que etapa está.</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {[
            { t: "Enviados", v: dados.total, p: 100, cor: "#12A04A" },
            { t: "Analisados por você", v: dados.analisados, p: pct(dados.analisados), cor: "#6B4C8A" },
            { t: "Validados pelo administrador", v: dados.validados, p: pct(dados.validados), cor: "#0A6B36" },
          ].map((e) => (
            <div key={e.t}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-bold text-brand-dark/85">{e.t}</span>
                <span className="text-lg font-extrabold text-[#0F2A1C]">{e.v}</span>
              </div>
              <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-black/[0.07]"><div className="h-full rounded-full" style={{ width: `${e.p}%`, background: e.cor }} /></div>
              <span className="mt-1 block text-xs text-brand-dark/70">{e.p}% do total</span>
            </div>
          ))}
        </div>
        {dados.atrasados > 0 && (
          <Link href="/analise" className="mt-4 flex items-center gap-2 rounded-xl border border-[#F2B8B5] bg-[#FDECEA] px-4 py-2.5 text-sm font-bold text-[#B42318]">
            <AlertIcon className="h-5 w-5 shrink-0" />
            {dados.atrasados} {dados.atrasados === 1 ? "relatório enviado fora do prazo está" : "relatórios enviados fora do prazo estão"} aguardando análise
          </Link>
        )}
      </section>

      <section className="rounded-2xl border border-black/5 bg-white p-5 shadow-sm">
        <h2 className="text-base font-extrabold text-[#0F2A1C]">Meus municípios</h2>
        <p className="mt-0.5 text-sm text-brand-dark/75">Quem mais precisa da sua análise aparece primeiro.</p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[34rem] text-sm">
            <thead>
              <tr className="text-left text-xs font-bold uppercase tracking-wide text-brand-dark/70">
                <th className="py-2 pr-3">Município</th>
                <th className="px-3 py-2 text-center">Enviados</th>
                <th className="px-3 py-2 text-center">Para analisar</th>
                <th className="px-3 py-2 text-center">Fora do prazo</th>
                <th className="px-3 py-2 text-center">Analisados</th>
                <th className="px-3 py-2 text-center">Validados</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={l.id} className="border-t border-black/5">
                  <td className="py-2.5 pr-3 font-bold text-[#0F2A1C]"><span className="inline-flex items-center gap-1.5"><MapPinIcon className="h-4 w-4 text-brand-light" />{l.nome}</span></td>
                  <td className="px-3 py-2.5 text-center">{l.enviados}</td>
                  <td className="px-3 py-2.5 text-center">{l.para > 0 ? <span className="rounded-full bg-status-pendente px-2.5 py-0.5 text-xs font-bold text-white">{l.para}</span> : <CheckIcon className="mx-auto h-4 w-4 text-[#12A04A]" />}</td>
                  <td className="px-3 py-2.5 text-center">{l.atrasados > 0 ? <span className="font-bold text-[#B42318]">{l.atrasados}</span> : <span className="text-brand-dark/40">0</span>}</td>
                  <td className="px-3 py-2.5 text-center">{l.analisados}</td>
                  <td className="px-3 py-2.5 text-center">{l.validados}</td>
                </tr>
              ))}
              {docs && linhas.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-brand-dark/70">Nenhum município vinculado ainda.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
