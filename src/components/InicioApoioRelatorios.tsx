"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { apiGet, apiGetCache, Documento, EscolaParticipante, ehDocumentoPdf, Municipio } from "@/lib/api";
import { usePerfil } from "@/lib/usePerfil";
import { Paginacao } from "@/components/Paginacao";
import { CampoBusca, CLASSE_SELECT } from "@/components/Filtros";
import { AlcancePrograma } from "@/components/AlcancePrograma";
import MapaMunicipios, { MunicipioResumoMapa } from "@/components/MapaMunicipios";
import { AlertIcon, AwardIcon, BuildingIcon, UserIcon, CheckIcon, ClipboardListIcon, FileTextIcon, ImageIcon, MapPinIcon } from "@/components/icons";

// Início do Apoiador de Relatórios: visão macro de tudo o que passa por ele,
// nos municípios em que atua (envios, análises, validações e certificados).
export function InicioApoioRelatorios() {
  const { perfil } = usePerfil();
  const [docs, setDocs] = useState<Documento[] | null>(null);
  const [municipios, setMunicipios] = useState<Municipio[]>([]);
  const [certProntos, setCertProntos] = useState<number | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [mapaDados, setMapaDados] = useState<{ municipios: MunicipioResumoMapa[]; escolas: EscolaParticipante[]; numeros: Record<string, { professores: number; alunos: number; infantil_3?: number; infantil_4?: number; infantil_5?: number }> } | null>(null);

  useEffect(() => {
    let montado = true;
    apiGet("/api/documentos?fila_analise=1").then((l: Documento[]) => { if (montado) setDocs(l); }).catch((e) => { if (montado) setErro(e.message); });
    apiGetCache("/api/municipios", 30_000).then((m) => { if (montado) setMunicipios(m); }).catch(() => null);
    apiGet("/api/admin/certificados")
      .then((r) => { if (montado) setCertProntos((r?.coordenadores ?? []).filter((c: { pode_liberar?: boolean; liberado?: boolean }) => c.pode_liberar && !c.liberado).length); })
      .catch(() => null);
    apiGet("/api/apoio/mapa")
      .then((r) => { if (montado) setMapaDados({ municipios: r?.municipios ?? [], escolas: r?.escolas_participantes_lista ?? [], numeros: r?.numeros ?? {} }); })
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
    const vazio = () => ({ enviados: 0, para: 0, analisados: 0, validados: 0, atrasados: 0 });
    const porMunicipio = new Map<number, { rel: ReturnType<typeof vazio>; acao: ReturnType<typeof vazio>; ultimo: string }>();
    for (const d of ativos) {
      const par = porMunicipio.get(d.municipio_id) ?? { rel: vazio(), acao: vazio(), ultimo: "" };
      if ((d.created_at ?? "") > par.ultimo) par.ultimo = d.created_at ?? "";
      const m = ehDocumentoPdf(d) ? par.rel : par.acao;
      m.enviados += 1;
      if (!d.analise_status) m.para += 1; else m.analisados += 1;
      if (d.status === "aprovado") m.validados += 1;
      if (!d.analise_status && ehDocumentoPdf(d) && (d.dias_atraso ?? 0) > 0) m.atrasados += 1;
      porMunicipio.set(d.municipio_id, par);
    }
    const etapas = (l: Documento[]) => ({ enviados: l.length, analisados: l.filter((d) => d.analise_status).length, validados: l.filter((d) => d.status === "aprovado").length });
    return { etapasRel: etapas(relatorios), etapasAcoes: etapas(acoes), total: ativos.length, paraRel: paraAnalisar(relatorios), paraAcoes: paraAnalisar(acoes), atrasados, analisados, validados, porMunicipio };
  }, [docs]);

  const nomes = useMemo(() => new Map(municipios.map((m) => [m.id, m.nome])), [municipios]);
  const linhas = useMemo(() => {
    const ids = new Set<number>([...(perfil?.municipio_ids ?? []).map(Number), ...dados.porMunicipio.keys()]);
    const zero = () => ({ enviados: 0, para: 0, analisados: 0, validados: 0, atrasados: 0 });
    return Array.from(ids)
      .map((id) => ({ id, nome: nomes.get(id) ?? `Município ${id}`, ...(dados.porMunicipio.get(id) ?? { rel: zero(), acao: zero(), ultimo: "" }) }));
  }, [perfil?.municipio_ids, dados.porMunicipio, nomes]);
  type OrdemMun = "pendencias" | "recentes" | "antigos" | "az";
  const [ordemMun, setOrdemMun] = useState<OrdemMun>("pendencias");

  // com muitos municípios: busca, filtro "só com pendência" e páginas
  const [buscaMun, setBuscaMun] = useState("");
  const [soPendencia, setSoPendencia] = useState(false);
  const [pagMun, setPagMun] = useState(1);
  const [porPagMun, setPorPagMun] = useState(10);
  const linhasFiltradas = useMemo(() => {
    const termo = buscaMun.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    return linhas.filter((l) =>
      (!termo || l.nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().includes(termo)) &&
      (!soPendencia || l.rel.para + l.acao.para > 0));
  }, [linhas, buscaMun, soPendencia]);
  const linhasOrdenadas = useMemo(() => {
    const l = [...linhasFiltradas];
    if (ordemMun === "recentes") return l.sort((a, b) => b.ultimo.localeCompare(a.ultimo) || a.nome.localeCompare(b.nome));
    if (ordemMun === "antigos") return l.sort((a, b) => (a.ultimo || "9").localeCompare(b.ultimo || "9") || a.nome.localeCompare(b.nome));
    if (ordemMun === "az") return l.sort((a, b) => a.nome.localeCompare(b.nome));
    return l.sort((a, b) => (b.rel.para + b.acao.para) - (a.rel.para + a.acao.para) || b.rel.atrasados - a.rel.atrasados || a.nome.localeCompare(b.nome));
  }, [linhasFiltradas, ordemMun]);
  useEffect(() => { setPagMun(1); }, [buscaMun, soPendencia, porPagMun, ordemMun]);
  const linhasPagina = linhasOrdenadas.slice((pagMun - 1) * porPagMun, pagMun * porPagMun);

  const hora = new Date().getHours();
  const saudacao = hora < 12 ? "Bom dia" : hora < 18 ? "Boa tarde" : "Boa noite";
  const primeiroNome = (perfil?.nome ?? "").trim().split(/\s+/)[0];
  const totalPara = dados.paraRel + dados.paraAcoes;
  const partes: string[] = [];
  if (dados.paraRel > 0) partes.push(`${dados.paraRel} ${dados.paraRel === 1 ? "relatório" : "relatórios"}`);
  if (dados.paraAcoes > 0) partes.push(`${dados.paraAcoes} ${dados.paraAcoes === 1 ? "ação pedagógica" : "ações pedagógicas"}`);
  const resumo = !docs ? "Carregando seus números..." : partes.length ? `Hoje há ${partes.join(" e ")} para analisar.` : "Tudo em dia por aqui. Nada para analisar agora.";
  const destino = dados.paraRel === 0 && dados.paraAcoes > 0 ? "/analise/acoes" : "/analise";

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

      <div className="mb-4 rounded-3xl bg-[#E8F5EC] p-3 ring-1 ring-black/5">
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_1.5fr]">
          <AlcancePrograma municipios={mapaDados?.municipios ?? []} numeros={mapaDados?.numeros ?? null} titulo="Alcance dos meus municípios" subtitulo="Os municípios em que você atua." semGrafico />
          <MapaMunicipios municipios={mapaDados?.municipios ?? []} escolas={mapaDados?.escolas ?? []} numeros={mapaDados?.numeros ?? null} />
        </div>
      </div>

      <section className="mb-4 rounded-2xl border border-black/5 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#12A04A] text-white shadow-sm"><CheckIcon className="h-6 w-6" /></span>
          <div>
            <h2 className="text-xl font-extrabold text-[#0A6B36] sm:text-2xl">Do envio à validação</h2>
            <p className="text-sm text-brand-dark/70">O que os seus municípios enviaram nesta edição, separado em relatórios e ações pedagógicas, e em que etapa está.</p>
          </div>
        </div>
        {[
          { t: "Relatórios", Icone: FileTextIcon, cor: "#C2410C", fundo: "#FFEFE0", e: dados.etapasRel, href: "/analise" },
          { t: "Ações pedagógicas", Icone: ImageIcon, cor: "#B4236B", fundo: "#FBE9F1", e: dados.etapasAcoes, href: "/analise/acoes" },
        ].map((g) => (
          <div key={g.t} className="mt-4 rounded-xl p-4" style={{ background: g.fundo }}>
            <h3 className="mb-3 flex flex-wrap items-center gap-2 text-sm font-extrabold" style={{ color: g.cor }}>
              <g.Icone className="h-5 w-5" />{g.t}
              <span className="rounded-full bg-white/80 px-2.5 py-0.5 text-xs font-bold text-brand-dark/80">{g.e.enviados} {g.t === "Relatórios" ? "enviados" : "enviadas"} pelos municípios</span>
            </h3>
            <div className="grid gap-3 sm:grid-cols-3">
              {[
                { v: g.e.enviados - g.e.analisados, t: "esperando a sua análise", cor: "#B42318" },
                { v: g.e.analisados, t: "já analisados por você", cor: "#6B4C8A" },
                { v: g.e.validados, t: "já validados pelo administrador", cor: "#0A6B36" },
              ].map((e) => (
                <Link key={e.t} href={g.href} className="rounded-xl bg-white/85 px-4 py-3 transition hover:shadow-md">
                  <span className="block text-3xl font-extrabold leading-none" style={{ color: e.cor }}>{e.v}</span>
                  <span className="mt-1 block text-sm font-semibold text-brand-dark/80">{e.t}</span>
                </Link>
              ))}
            </div>
          </div>
        ))}
        <p className="mt-3 text-xs text-brand-dark/65">O administrador pode validar um envio mesmo sem a sua análise, por isso as três contagens não precisam somar o total.</p>
        {dados.atrasados > 0 && (
          <Link href="/analise" className="mt-4 flex items-center gap-2 rounded-xl border border-[#F2B8B5] bg-[#FDECEA] px-4 py-2.5 text-sm font-bold text-[#B42318]">
            <AlertIcon className="h-5 w-5 shrink-0" />
            {dados.atrasados} {dados.atrasados === 1 ? "relatório enviado fora do prazo está" : "relatórios enviados fora do prazo estão"} aguardando análise
          </Link>
        )}
      </section>

      <section className="rounded-2xl border border-black/5 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#12A04A] text-white shadow-sm"><MapPinIcon className="h-6 w-6" /></span>
          <div>
            <h2 className="text-xl font-extrabold text-[#0A6B36] sm:text-2xl">Meus municípios</h2>
            <p className="text-sm text-brand-dark/70">Relatórios e ações pedagógicas de cada município. Quem mais precisa da sua análise aparece primeiro.</p>
          </div>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
          <CampoBusca value={buscaMun} onChange={setBuscaMun} placeholder="Buscar município..." />
          <select value={soPendencia ? "pend" : "todos"} onChange={(e) => setSoPendencia(e.target.value === "pend")} className={CLASSE_SELECT} aria-label="Filtro">
            <option value="todos">Todos os municípios ({linhas.length})</option>
            <option value="pend">Só com algo para analisar ({linhas.filter((l) => l.rel.para + l.acao.para > 0).length})</option>
          </select>
          <select value={ordemMun} onChange={(e) => setOrdemMun(e.target.value as OrdemMun)} className={CLASSE_SELECT} aria-label="Ordem">
            <option value="pendencias">Mais a analisar primeiro</option>
            <option value="recentes">Envio mais recente</option>
            <option value="antigos">Envio mais antigo</option>
            <option value="az">Ordem alfabética</option>
          </select>
        </div>
        <div className="mt-4 hidden grid-cols-[minmax(9rem,1fr)_2fr_2fr] gap-3 px-3 pb-1 text-xs font-extrabold uppercase tracking-wide lg:grid">
          <span />
          <span className="flex items-center gap-1.5 text-[#C2410C]"><FileTextIcon className="h-4 w-4" />Relatórios</span>
          <span className="flex items-center gap-1.5 text-[#B4236B]"><ImageIcon className="h-4 w-4" />Ações pedagógicas</span>
        </div>
        <ul className="space-y-2">
          {linhasPagina.map((l) => (
            <li key={l.id} className="grid grid-cols-1 items-center gap-3 rounded-xl border border-black/[0.06] bg-[#FBFAF7] px-3 py-3 lg:grid-cols-[minmax(9rem,1fr)_2fr_2fr]">
              <div>
                <span className="inline-flex items-center gap-2 text-base font-extrabold text-[#0F2A1C]"><MapPinIcon className="h-5 w-5 shrink-0 text-brand-light" />{l.nome}</span>
                <span className="ml-7 block text-xs text-brand-dark/60">{l.ultimo ? `Último envio em ${formatarDataCurta(l.ultimo)}` : "Sem envios"}</span>
              </div>
              <ResumoGrupo g={l.rel} comPrazo rotulo="Relatórios" cor="#C2410C" fundo="#FFEFE0" href={`/analise?municipio=${l.id}`} />
              <ResumoGrupo g={l.acao} rotulo="Ações pedagógicas" cor="#B4236B" fundo="#FBE9F1" href={`/analise/acoes?municipio=${l.id}`} />
            </li>
          ))}
          {docs && linhasFiltradas.length === 0 && <li className="py-6 text-center text-sm text-brand-dark/70">{linhas.length === 0 ? "Nenhum município vinculado ainda." : "Nenhum município encontrado com esses filtros."}</li>}
        </ul>
        <Paginacao pagina={pagMun} total={linhasFiltradas.length} porPagina={porPagMun} onChange={setPagMun} onChangePorPagina={setPorPagMun} />
      </section>
    </div>
  );
}


type Grupo = { enviados: number; para: number; analisados: number; validados: number; atrasados: number };

function formatarDataCurta(iso: string) {
  const [ano, mes, dia] = iso.slice(0, 10).split("-");
  return ano && mes && dia ? `${dia}/${mes}/${ano}` : iso;
}

// Resumo de um município em um tipo de envio: o que falta analisar, o que está fora do prazo e o andamento.
function ResumoGrupo({ g, comPrazo = false, rotulo, cor, fundo, href }: { g: Grupo; comPrazo?: boolean; rotulo: string; cor: string; fundo: string; href: string }) {
  if (g.enviados === 0) {
    return <div className="rounded-lg px-3 py-2 text-sm text-brand-dark/55" style={{ background: "#F3F3F1" }}><span className="font-bold lg:hidden" style={{ color: cor }}>{rotulo}: </span>Nada enviado ainda</div>;
  }
  const p = Math.round((g.analisados / g.enviados) * 100);
  return (
    <Link href={href} title={`Abrir ${rotulo.toLowerCase()} deste município para analisar`} className="block rounded-lg px-3 py-2 transition hover:-translate-y-0.5 hover:shadow-md hover:ring-1 hover:ring-black/10" style={{ background: fundo }}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-extrabold uppercase lg:hidden" style={{ color: cor }}>{rotulo}</span>
        {g.para > 0
          ? <span className="rounded-full bg-status-pendente px-2.5 py-0.5 text-xs font-bold text-white">{g.para} para analisar</span>
          : <span className="inline-flex items-center gap-1 rounded-full bg-white/80 px-2.5 py-0.5 text-xs font-bold text-[#14612E]"><CheckIcon className="h-3.5 w-3.5" />Tudo analisado</span>}
        {comPrazo && g.atrasados > 0 && <span className="rounded-full bg-white/80 px-2.5 py-0.5 text-xs font-bold text-[#B42318]">{g.atrasados} fora do prazo</span>}
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/80"><div className="h-full rounded-full bg-[#6B4C8A]" style={{ width: `${p}%` }} /></div>
      <p className="mt-1 text-xs text-brand-dark/75">{g.analisados} de {g.enviados} analisados · {g.validados} validados</p>
    </Link>
  );
}
