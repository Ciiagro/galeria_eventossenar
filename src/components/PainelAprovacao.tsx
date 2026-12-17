"use client";

import { TituloPagina, Indicador } from "@/components/TituloPagina";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnaliseBadge } from "@/components/AnaliseBadge";
import { apiGet, apiPost, Documento, ehDocumentoPdf, Municipio, TipoDocumento, apiGetCache } from "@/lib/api";
import { AdminGuard } from "@/components/AdminGuard";
import PreviewLink from "@/components/PreviewLink";
import { normalizarLink } from "@/lib/linkIncorporavel";
import { MESES } from "@/lib/periodo";
import { noCicloEMes, useFiltroCiclo } from "@/lib/ciclos";
import { urlsMiniatura } from "@/lib/miniatura";
import { Paginacao } from "@/components/Paginacao";
import { SeloPrazo } from "@/components/DocumentoUI";
import { Abas, BarraFiltros, CampoBusca, CLASSE_SELECT, SeletorOrdem } from "@/components/Filtros";
import {
  CalendarIcon,
  CheckIcon,
  FileTextIcon,
  FolderIcon,
  ImageIcon,
  LinkIcon,
  MapPinIcon,
    UserIcon,
  VideoIcon,
  XIcon,
} from "@/components/icons";

// Painel de validação dividido em dois itens do menu: "Relatórios" (documentos em PDF) e "Ações Pedagógicas" (imagens e vídeos).
export default function PainelAprovacaoGuardado({ fixo }: { fixo: "acao" | "documento" }) {
  return (
    <AdminGuard>
      <PainelAprovacao fixo={fixo} />
    </AdminGuard>
  );
}

const POR_PAGINA_PADRAO = 10;

type Aba = "pendente" | "aprovado" | "arquivado" | "";
type Ordem = "recentes" | "antigos" | "data_acao";

// Relatório em PDF que passa pelo Apoiador de Relatórios; o que o Apoiador de Visitas envia vai direto para o administrador validar
function validaApoio(d: Documento) { return ehDocumentoPdf(d) && d.origem !== "visita"; }

function PainelAprovacao({ fixo }: { fixo: "acao" | "documento" }) {
  const [documentos, setDocumentos] = useState<Documento[] | null>(null);
  const [municipios, setMunicipios] = useState<Municipio[]>([]);
  const [tipos, setTipos] = useState<TipoDocumento[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [processando, setProcessando] = useState<string | null>(null);

  // Filtros
  const [aba, setAba] = useState<Aba | null>(null); // null = ainda decidindo (Pendentes se houver, senão Todos)
  const [ordem, setOrdem] = useState<Ordem>("data_acao");
  // Padrão: ciclo ativo, todos os meses ("" = todos os ciclos)
  const { ciclos, cicloId: filtroCiclo, setCicloId: setFiltroCiclo, ehPadrao: cicloPadrao } = useFiltroCiclo();
  const [filtroMes, setFiltroMes] = useState("");
  const [filtroMunicipio, setFiltroMunicipio] = useState("");
  const [filtroTipo, setFiltroTipo] = useState("");
  // vindo do painel geral (/admin/acoes-pedagogicas?acao=ID): abre já filtrado por aquela ação, em "Todos" (não só os pendentes)
  const [filtroAcaoId, setFiltroAcaoId] = useState("");
  useEffect(() => {
    try { const a = new URLSearchParams(window.location.search).get("acao"); if (a) { setFiltroAcaoId(a); setAba(""); } } catch { /* ignora */ }
  }, []);
  const grupo = fixo; // "documento" = Relatórios (PDF); "acao" = Ações Pedagógicas (imagens/vídeos)
  const [busca, setBusca] = useState("");
  const [filtroApoiadorNome, setFiltroApoiadorNome] = useState("");
  const [filtroApoio, setFiltroApoio] = useState<"" | "nao" | "sim" | "visita">(""); // só relatórios (PDF): já validados pelo Apoiador de Relatórios?

  // Interação
  const [selecionado, setSelecionado] = useState(0);
  // Lista compacta (padrão) cabe muito mais documentos na tela; "Detalhado" mostra os cartões completos
  const [compacto, setCompacto] = useState(true);
  const [pagina, setPagina] = useState(1);
  const [porPagina, setPorPagina] = useState(POR_PAGINA_PADRAO);
  useEffect(() => {
    try {
      if (window.localStorage.getItem("painel_visual") === "detalhado") setCompacto(false);
      const salvo = Number(window.localStorage.getItem("painel_por_pagina"));
      if ([10, 20, 50].includes(salvo)) setPorPagina(salvo);
    } catch { /* sem armazenamento: usa o padrão */ }
  }, []);
  function mudarPorPagina(valor: number) {
    setPorPagina(valor);
    setPagina(1);
    setSelecionado(0);
    try { window.localStorage.setItem("painel_por_pagina", String(valor)); } catch { /* ignora */ }
  }
  function irParaPagina(n: number) {
    setPagina(n);
    setSelecionado(0);
    cabecalhoListaRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function mudarVisual(valor: boolean) {
    setCompacto(valor);
    try { window.localStorage.setItem("painel_visual", valor ? "compacto" : "detalhado"); } catch { /* ignora */ }
  }
  useEffect(() => { setPagina(1); }, [aba, grupo, filtroMes, filtroMunicipio, filtroTipo, filtroCiclo, busca, ordem]);
  const [visualizando, setVisualizando] = useState<Documento | null>(null);
  const [documentoParaAprovar, setDocumentoParaAprovar] = useState<Documento | null>(null);
  const [publicarNaGaleria, setPublicarNaGaleria] = useState<boolean | null>(null);
  const [descricaoGaleria, setDescricaoGaleria] = useState("");
  const cardsRef = useRef<(HTMLElement | null)[]>([]);
  const cabecalhoListaRef = useRef<HTMLDivElement | null>(null);

  // ---------- dados ----------
  const carregar = useCallback(() => {
    const params = new URLSearchParams();
    if (filtroMunicipio) params.set("municipio_id", filtroMunicipio);
    if (filtroTipo) params.set("tipo_id", filtroTipo);
    const query = params.toString();
    return apiGet(`/api/documentos${query ? `?${query}` : ""}`)
      .then((lista: Documento[]) => {
        setDocumentos(lista);
        setErro(null);
        return lista;
      })
      .catch((e) => {
        setErro(e.message);
        return [] as Documento[];
      });
  }, [filtroMunicipio, filtroTipo]);

  useEffect(() => {
    carregar().then((lista) => {
      setAba((atual) => (atual === null ? (lista.some((d) => d.status === "pendente") ? "pendente" : "") : atual));
      // sempre abre em Relatórios (prioridade); o selo vermelho em Ações pedagógicas avisa se há algo a validar lá
    });
    const intervalo = window.setInterval(() => {
      // não recarrega enquanto a pessoa está aprovando (evita "pular" a tela)
      // nem com a aba em segundo plano (economiza o servidor)
      if (!document.hidden && !document.querySelector("[data-painel-ocupado]")) carregar();
    }, 30000);
    return () => window.clearInterval(intervalo);
  }, [carregar]);

  const ciclosLista = ciclos;
  // só municípios que participam do programa (têm escolas na edição ativa)
  const cicloAtivoId = useMemo(() => (ciclosLista.find((c) => c.ativo) ?? ciclosLista[0])?.id ?? "", [ciclosLista]);
  const [idsPrograma, setIdsPrograma] = useState<Set<string> | null>(null);
  useEffect(() => {
    if (!cicloAtivoId) return;
    apiGet(`/api/escolas-participantes?resumo=1&ciclo_id=${cicloAtivoId}`)
      .then((r) => setIdsPrograma(new Set(Object.keys(r.por_municipio ?? {}).filter((k) => (r.por_municipio[k] ?? 0) > 0))))
      .catch(() => null);
  }, [cicloAtivoId]);
  const municipiosPrograma = useMemo(
    () => (idsPrograma ? municipios.filter((m) => idsPrograma.has(String(m.id))) : municipios),
    [municipios, idsPrograma]
  );

  useEffect(() => {
    apiGetCache("/api/municipios", 30_000).then(setMunicipios).catch(() => null);
    apiGetCache("/api/tipos-documento", 30_000).then(setTipos).catch(() => null);
  }, []);

  const nomeMunicipio = useMemo(() => {
    const mapa = new Map(municipios.map((m) => [String(m.id), m.nome]));
    return (id?: number | string) => (id !== undefined ? mapa.get(String(id)) ?? `Município #${id}` : "—");
  }, [municipios]);

  // ---------- filtragem ----------
  const doFiltro = useMemo(() => {
    const termo = normalizar(busca.trim());
    return (documentos ?? []).filter(
      (doc) =>
        ehDocumentoPdf(doc) === (grupo === "documento") &&
        noCicloEMes(doc, filtroCiclo, ciclos, filtroMes) &&
        (!filtroApoio ||
          (filtroApoio === "visita" ? doc.origem === "visita" : doc.origem !== "visita" && (filtroApoio === "sim") === Boolean(doc.analise_status))) &&
        (!filtroAcaoId || doc.acao_pedagogica_id === filtroAcaoId) &&
        (!filtroApoiadorNome || doc.analise_por_nome === filtroApoiadorNome || Boolean(doc.apoio_relatorios_nomes?.includes(filtroApoiadorNome))) &&
        (!termo ||
          [doc.descricao, doc.acao_evento, doc.acoes_pedagogicas?.nome, doc.subtipo, doc.tipos_documento?.nome, doc.escolas?.nome, doc.responsavel_nome, nomeMunicipio(doc.municipio_id)]
            .some((v) => normalizar(v).includes(termo)))
    );
  }, [documentos, grupo, filtroCiclo, ciclos, filtroMes, busca, nomeMunicipio, filtroApoio, filtroApoiadorNome, filtroAcaoId]);

  const contagem = useMemo(
    () => ({
      pendente: doFiltro.filter((d) => d.status === "pendente" && !d.arquivado).length,
      aprovado: doFiltro.filter((d) => d.status === "aprovado" && !d.arquivado).length,
      arquivado: doFiltro.filter((d) => d.arquivado).length,
      "": doFiltro.filter((d) => !d.arquivado).length,
    }),
    [doFiltro]
  );

  const lista = useMemo(() => {
    const itens = doFiltro.filter((d) =>
      aba === "arquivado" ? Boolean(d.arquivado) : !d.arquivado && (!aba || d.status === aba)
    );
    const chave = (d: Documento) =>
      ordem === "data_acao" ? d.data_realizacao ?? "" : d.created_at ?? d.data_realizacao ?? "";
    return [...itens].sort((a, b) => (ordem === "antigos" ? chave(a).localeCompare(chave(b)) : chave(b).localeCompare(chave(a))));
  }, [doFiltro, aba, ordem]);

  // se a lista encolher (ex.: arquivou o último item da página), volta para a última página válida
  const ultimaPagina = Math.max(1, Math.ceil(lista.length / porPagina));
  useEffect(() => { if (pagina > ultimaPagina) setPagina(ultimaPagina); }, [pagina, ultimaPagina]);
  const itensDaPagina = useMemo(
    () => lista.slice((pagina - 1) * porPagina, pagina * porPagina),
    [lista, pagina, porPagina]
  );

  const pendPorGrupo = useMemo(() => ({
    acao: (documentos ?? []).filter((d) => d.status === "pendente" && !d.arquivado && !ehDocumentoPdf(d) && noCicloEMes(d, filtroCiclo, ciclos, "")).length,
    documento: (documentos ?? []).filter((d) => d.status === "pendente" && !d.arquivado && ehDocumentoPdf(d) && noCicloEMes(d, filtroCiclo, ciclos, "")).length,
  }), [documentos, filtroCiclo, ciclos]);
  // só o que é da edição escolhida: pendência de edição anterior não aparece na nova
  const pendentesForaDoPeriodo = (documentos ?? []).filter(
    (d) => d.status === "pendente" && !d.arquivado && ehDocumentoPdf(d) === (grupo === "documento") && noCicloEMes(d, filtroCiclo, ciclos, "") && !noCicloEMes(d, filtroCiclo, ciclos, filtroMes)
  ).length;
  const acoesDoGrupo = useMemo(() => {
    const mapa = new Map<string, string>();
    (documentos ?? []).forEach((d) => { if (d.acao_pedagogica_id && d.acoes_pedagogicas?.nome && !ehDocumentoPdf(d)) mapa.set(d.acao_pedagogica_id, d.acoes_pedagogicas.nome); });
    return Array.from(mapa, ([id, nome]) => ({ id, nome })).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  }, [documentos]);
  const nomesApoiadores = useMemo(() => {
    const nomes = new Set<string>();
    (documentos ?? []).forEach((d) => { if (d.analise_por_nome) nomes.add(d.analise_por_nome); (d.apoio_relatorios_nomes ?? []).forEach((n: string) => nomes.add(n)); });
    return Array.from(nomes).sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [documentos]);
  const temFiltro = Boolean(!cicloPadrao || filtroMes || filtroMunicipio || filtroTipo || filtroAcaoId || filtroApoio || filtroApoiadorNome || busca.trim());

  useEffect(() => {
    setSelecionado((i) => Math.min(i, Math.max(0, itensDaPagina.length - 1)));
  }, [itensDaPagina.length]);

  // ---------- ações ----------
  // guarda quando o administrador leu (o Apoiador de Visitas vê essa data nos envios dele)
  function marcarLido(doc: Documento) {
    if (!doc.lido_admin_em) apiPost("/api/documentos/lido", { documento_id: doc.id }).catch(() => null);
  }

  async function abrirAprovacao(doc: Documento) {
    marcarLido(doc);
    // Documento em PDF (relatório, lista, portfólio): valida direto, sem galeria
    if (ehDocumentoPdf(doc) && doc.status === "pendente") {
      setProcessando(doc.id);
      try {
        await apiPost("/api/validar", { documento_id: doc.id, status: "aprovado", na_galeria: false });
        await carregar();
      } catch (e) {
        setErro(e instanceof Error ? e.message : "Erro ao validar documento.");
      } finally {
        setProcessando(null);
      }
      return;
    }
    const tipo = (doc.tipos_documento?.nome ?? "").toLowerCase();
    const ehMidia = /imagem|foto|v[ií]deo/.test(tipo);
    setDocumentoParaAprovar(doc);
    setPublicarNaGaleria(doc.status === "aprovado" ? Boolean(doc.na_galeria) : ehMidia ? true : null);
    setDescricaoGaleria(doc.descricao_galeria || doc.descricao || "");
  }

  async function confirmarAprovacao() {
    if (!documentoParaAprovar || publicarNaGaleria === null) return;
    if (publicarNaGaleria && !descricaoGaleria.trim()) return;
    setProcessando(documentoParaAprovar.id);
    try {
      await apiPost("/api/validar", {
        documento_id: documentoParaAprovar.id,
        status: "aprovado",
        na_galeria: publicarNaGaleria,
        descricao_galeria: publicarNaGaleria ? descricaoGaleria.trim() : undefined,
      });
      setDocumentoParaAprovar(null);
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Erro ao aprovar documento.");
    } finally {
      setProcessando(null);
    }
  }

  async function arquivar(doc: Documento, valor: boolean) {
    setProcessando(doc.id);
    try {
      await apiPost("/api/arquivar", { documento_id: doc.id, arquivado: valor });
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Erro ao arquivar documento.");
    } finally {
      setProcessando(null);
    }
  }

  // ---------- atalhos de teclado ----------
  useEffect(() => {
    function aoTeclar(e: KeyboardEvent) {
      const alvo = e.target as HTMLElement;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(alvo.tagName) || alvo.isContentEditable) return;
      if (documentoParaAprovar || visualizando || e.ctrlKey || e.metaKey || e.altKey) return;
      const doc = itensDaPagina[selecionado];
      if (e.key === "ArrowRight" || e.key === "ArrowDown") {
        e.preventDefault();
        setSelecionado((i) => Math.min(i + 1, itensDaPagina.length - 1));
      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        setSelecionado((i) => Math.max(i - 1, 0));
      } else if ((e.key === "a" || e.key === "A") && doc?.status === "pendente" && !validaApoio(doc)) {
        e.preventDefault();
        abrirAprovacao(doc);
      }
    }
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    cardsRef.current[selecionado]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selecionado]);

  const ocupado = Boolean(documentoParaAprovar || visualizando);

  return (
    <div className="p-4 sm:p-8 max-w-[112.5rem]" {...(ocupado ? { "data-painel-ocupado": "" } : {})}>
      <div className="bg-white rounded-2xl border border-black/5 shadow-sm p-5 sm:p-7">
        {/* Cabeçalho */}
        <TituloPagina
          descricao={grupo === "documento"
            ? "Veja os relatórios (PDF) enviados pelos municípios e valide. Arquive o que não precisa ficar na lista."
            : "Veja as ações pedagógicas (imagens e vídeos) enviadas pelos municípios e aprove. Ao aprovar, decida se vai para a galeria. Arquive o que não precisa ficar na lista."}
          acao={<Indicador valor={pendPorGrupo[grupo]} rotulo="aguardando validação" alerta={pendPorGrupo[grupo] > 0} />}
        >{grupo === "documento" ? "Relatórios" : "Ações Pedagógicas"}</TituloPagina>

        {/* Abas + ordenação */}
        <Abas<Aba>
          abas={[
            { valor: "pendente", rotulo: "Aguardando Validação", contagem: contagem.pendente },
            { valor: "aprovado", rotulo: "Validados", contagem: contagem.aprovado },
            { valor: "arquivado", rotulo: "Arquivados", contagem: contagem.arquivado },
            { valor: "", rotulo: "Todos", contagem: contagem[""] },
          ]}
          valor={aba}
          onChange={(v) => { setAba(v); setSelecionado(0); }}
          direita={
            <div className="flex items-end gap-2">
              <div className="mb-2 inline-flex overflow-hidden rounded-lg border border-black/10 bg-white" role="group" aria-label="Visual da lista">
                {([[true, "Lista compacta"], [false, "Cartões detalhados"]] as [boolean, string][]).map(([valor, rotulo]) => (
                  <button
                    key={rotulo}
                    type="button"
                    aria-pressed={compacto === valor}
                    aria-label={rotulo}
                    title={rotulo}
                    onClick={() => mudarVisual(valor)}
                    className={`flex h-[38px] w-10 items-center justify-center transition-colors ${compacto === valor ? "bg-brand-light text-white" : "text-brand-dark/70 hover:bg-black/5"}`}
                  >
                    {valor ? (
                      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><path d="M4 6h16M4 10h16M4 14h16M4 18h16" /></svg>
                    ) : (
                      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round"><rect x="4" y="4" width="16" height="7" rx="1.5" /><rect x="4" y="13" width="16" height="7" rx="1.5" /></svg>
                    )}
                  </button>
                ))}
              </div>
              <SeletorOrdem
                valor={ordem}
                onChange={(v) => setOrdem(v as Ordem)}
                opcoes={[["recentes", "Enviados mais recentes"], ["antigos", "Enviados mais antigos"], ["data_acao", "Data da ação"]]}
              />
            </div>
          }
        />

        {/* Filtros */}
        <BarraFiltros
          colunas={grupo === "documento" ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1.3fr_1fr_1.3fr_1.5fr_1.7fr]" : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1.2fr_0.9fr_1fr_1fr_1.2fr_1.3fr_1fr]"}
          mostrarLimpar={temFiltro}
          onLimpar={() => { setFiltroCiclo(null); setFiltroMes(""); setFiltroMunicipio(""); setFiltroTipo(""); setFiltroApoio(""); setFiltroApoiadorNome(""); setFiltroAcaoId(""); setBusca(""); }}
        >
          <CampoBusca value={busca} onChange={setBusca} placeholder="Buscar escola, ação pedagógica, município..." />
          <select value={filtroMes} onChange={(e) => setFiltroMes(e.target.value)} className={CLASSE_SELECT}>
            <option value="">Todos os meses</option>
            {MESES.map((mes, i) => <option key={mes} value={String(i + 1)}>{mes}</option>)}
          </select>
          <select value={filtroMunicipio} onChange={(e) => setFiltroMunicipio(e.target.value)} className={CLASSE_SELECT}>
            <option value="">Todos os municípios</option>
            {municipiosPrograma.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
          </select>
          <select value={filtroApoiadorNome} onChange={(e) => setFiltroApoiadorNome(e.target.value)} className={CLASSE_SELECT}>
            <option value="">Todos os apoiadores</option>
            {nomesApoiadores.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          {(
            <select value={filtroApoio} onChange={(e) => setFiltroApoio(e.target.value as "" | "nao" | "sim" | "visita")} className={CLASSE_SELECT}>
              <option value="">Todos (apoiador)</option>
              <option value="nao">Ainda não validados pelo apoiador</option>
              <option value="sim">Validados pelo apoiador</option>
              <option value="visita">Enviados pelo Apoiador de Visitas</option>
            </select>
          )}
          {grupo === "acao" && (
            <select value={filtroAcaoId} onChange={(e) => setFiltroAcaoId(e.target.value)} className={CLASSE_SELECT}>
              <option value="">Todas as ações</option>
              {acoesDoGrupo.map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}
            </select>
          )}
          {grupo === "acao" && (
            <select value={filtroTipo} onChange={(e) => setFiltroTipo(e.target.value)} className={CLASSE_SELECT}>
              <option value="">Todos os tipos</option>
              {tipos.filter((t) => t.nome !== "PDF").map((t) => <option key={t.id} value={t.id}>{t.nome}</option>)}
            </select>
          )}
        </BarraFiltros>

        {pendentesForaDoPeriodo > 0 && (aba === "pendente" || aba === "") && (
          <div className="mt-4 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 px-4 py-2.5 text-sm flex flex-wrap items-center gap-2">
            ⚠️ Há {pendentesForaDoPeriodo} {pendentesForaDoPeriodo === 1 ? "pendência" : "pendências"} fora do mês escolhido.
            <button onClick={() => { setFiltroMes(""); setAba("pendente"); }} className="font-semibold underline">
              Ver todas as pendências
            </button>
          </div>
        )}

        {erro && <p className="mt-4 text-sm text-status-pendente">{erro}</p>}

        {/* Lista */}
        <div ref={cabecalhoListaRef} className={`mt-5 scroll-mt-4 ${compacto ? "space-y-1.5" : "space-y-3"}`}>
          {(!documentos || aba === null) && !erro && <p className="text-sm text-brand-dark/75">Carregando...</p>}
          {documentos && aba !== null && lista.length === 0 && (
            <div className="rounded-xl border border-dashed border-black/10 p-8 text-center text-sm text-brand-dark/75">
              {aba === "pendente" ? "🎉 Nada aguardando validação neste período." : "Nenhum documento encontrado com esses filtros."}
            </div>
          )}

          {aba !== null && itensDaPagina.map((doc, i) => (
            <CartaoDocumento
              key={doc.id}
              refFn={(el) => { cardsRef.current[i] = el; }}
              doc={doc}
              compacto={compacto}
              selecionado={i === selecionado}
              municipio={nomeMunicipio(doc.municipio_id)}
              processando={processando === doc.id}
              onSelecionar={() => setSelecionado(i)}
              onAprovar={() => abrirAprovacao(doc)}
              onArquivar={() => arquivar(doc, true)}
              onDesarquivar={() => arquivar(doc, false)}
              onVisualizar={() => { marcarLido(doc); setVisualizando(doc); }}
            />
          ))}
        </div>

        {aba !== null && (
          <Paginacao
            pagina={pagina}
            total={lista.length}
            porPagina={porPagina}
            onChange={irParaPagina}
            onChangePorPagina={mudarPorPagina}
          />
        )}

        {/* Atalhos */}
        {lista.length > 0 && (
          <div className="mt-5 rounded-lg bg-sky-50 border border-sky-100 px-4 py-2.5 text-center text-sm text-sky-900">
            ⌨️ <strong>A</strong> = Validar · <strong>← →</strong> navegar
          </div>
        )}
      </div>

      {/* Visualização grande */}
      {visualizando && (
        <div className="fixed inset-0 z-50 bg-brand-dark/40 flex items-center justify-center p-4" onClick={() => setVisualizando(null)}>
          <div className="w-full max-w-4xl bg-white rounded-xl shadow-xl p-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3 mb-3">
              <p className="font-semibold text-brand-dark truncate">
                {visualizando.tipos_documento?.nome} — {visualizando.acao_evento ?? "Sem ação/evento"}
              </p>
              <div className="flex items-center gap-3 shrink-0">
                <a href={normalizarLink(visualizando.drive_file_link ?? visualizando.link_externo) ?? undefined} target="_blank" rel="noreferrer" className="text-sm font-medium text-brand-light hover:underline">
                  Abrir em nova aba
                </a>
                <button onClick={() => setVisualizando(null)} className="p-1 rounded hover:bg-black/5" aria-label="Fechar">
                  <XIcon className="w-5 h-5" />
                </button>
              </div>
            </div>
            {visualizando.descricao && (
              <div className="mb-3 max-h-40 overflow-y-auto rounded-lg bg-black/[0.03] px-3 py-2">
                <p className="text-xs font-semibold text-brand-dark/70">
                  Texto enviado{visualizando.responsavel_nome ? ` por ${visualizando.responsavel_nome}` : ""} · {nomeMunicipio(visualizando.municipio_id)}{visualizando.escolas?.nome ? ` · ${visualizando.escolas.nome}` : ""}
                </p>
                <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-brand-dark">{visualizando.descricao}</p>
              </div>
            )}
            <PreviewLink
              link={visualizando.drive_file_link ?? visualizando.link_externo}
              className="w-full h-[70vh]"
              fallback={<p className="text-sm text-brand-dark/75">Este link não pode ser exibido aqui. Use "Abrir em nova aba".</p>}
            />
          </div>
        </div>
      )}

      {documentoParaAprovar && (
        <div className="fixed inset-0 z-50 bg-brand-dark/30 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={(e) => { e.preventDefault(); confirmarAprovacao(); }}
            className="w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-white rounded-xl shadow-xl p-6"
          >
            <h2 className="text-lg font-semibold text-brand-dark">
              {documentoParaAprovar.status === "aprovado" ? "Publicação na galeria" : "Validar documento"}
            </h2>
            <p className="text-sm text-brand-dark/80 mt-1">
              {documentoParaAprovar.tipos_documento?.nome} — {documentoParaAprovar.acao_evento ?? "Sem ação/evento"} ·{" "}
              {nomeMunicipio(documentoParaAprovar.municipio_id)}
            </p>

            <div className="mt-4">
              <PreviewLink link={documentoParaAprovar.drive_file_link ?? documentoParaAprovar.link_externo} className="w-full h-56" />
            </div>
            {documentoParaAprovar.descricao && (
              <div className="mt-3 max-h-40 overflow-y-auto rounded-lg bg-black/[0.03] px-3 py-2">
                <p className="text-xs font-semibold text-brand-dark/70">Texto enviado{documentoParaAprovar.responsavel_nome ? ` por ${documentoParaAprovar.responsavel_nome}` : ""}</p>
                <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-brand-dark">{documentoParaAprovar.descricao}</p>
              </div>
            )}

            <p className="text-sm font-semibold text-brand-dark mt-5 mb-2">Este documento vai para a galeria pública?</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPublicarNaGaleria(true)}
                className={`text-left rounded-lg border px-4 py-3 text-sm transition-colors ${publicarNaGaleria === true ? "border-sky-500 bg-sky-50 ring-2 ring-sky-200" : "border-black/10 hover:bg-black/[0.02]"}`}
              >
                <span className="font-semibold text-brand-dark block">🖼️ Sim, publicar na galeria</span>
                <span className="text-xs text-brand-dark/75">Aparece para o público com a descrição abaixo.</span>
              </button>
              <button
                type="button"
                onClick={() => setPublicarNaGaleria(false)}
                className={`text-left rounded-lg border px-4 py-3 text-sm transition-colors ${publicarNaGaleria === false ? "border-brand-light bg-brand-light/5 ring-2 ring-brand-light/20" : "border-black/10 hover:bg-black/[0.02]"}`}
              >
                <span className="font-semibold text-brand-dark block">✅ Não, só aprovar</span>
                <span className="text-xs text-brand-dark/75">Fica registrado, mas não aparece na galeria.</span>
              </button>
            </div>

            {publicarNaGaleria && (
              <div className="mt-5">
                <div className="flex items-end justify-between gap-2 mb-1.5">
                  <label htmlFor="descricao-galeria" className="block text-sm font-medium text-brand-dark">
                    Descrição para a galeria <span className="text-status-pendente">*</span>
                  </label>
                  {documentoParaAprovar.descricao && descricaoGaleria !== documentoParaAprovar.descricao && (
                    <button
                      type="button"
                      onClick={() => setDescricaoGaleria(documentoParaAprovar.descricao ?? "")}
                      className="text-xs font-medium text-brand-light hover:underline"
                    >
                      Voltar ao texto original
                    </button>
                  )}
                </div>
                <p className="text-xs text-brand-dark/75 mb-2">
                  Já veio preenchida com o texto de quem enviou{documentoParaAprovar.responsavel_nome ? ` (${documentoParaAprovar.responsavel_nome})` : ""}. Corrija e melhore antes de publicar.
                </p>
                <textarea
                  id="descricao-galeria"
                  value={descricaoGaleria}
                  onChange={(e) => setDescricaoGaleria(e.target.value)}
                  rows={6}
                  maxLength={2000}
                  required
                  className="w-full border border-black/10 rounded-lg px-3 py-2.5 text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-sky-200"
                />
                <p className="text-xs text-brand-dark/70 text-right mt-1">{descricaoGaleria.length}/2000</p>
              </div>
            )}

            <div className="flex justify-end gap-2 mt-5">
              <button
                type="button"
                onClick={() => setDocumentoParaAprovar(null)}
                className="px-3 py-2 rounded-lg border border-black/10 text-sm font-medium text-brand-dark/85 hover:bg-brand-light/5"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={
                  publicarNaGaleria === null ||
                  (publicarNaGaleria && !descricaoGaleria.trim()) ||
                  processando === documentoParaAprovar.id
                }
                className={`px-4 py-2 rounded-lg text-white text-sm font-medium disabled:opacity-50 ${publicarNaGaleria ? "bg-sky-700 hover:bg-sky-800" : "bg-status-completo"}`}
              >
                {publicarNaGaleria === null
                  ? "Escolha uma opção"
                  : publicarNaGaleria
                    ? documentoParaAprovar.status === "aprovado" ? "Salvar e publicar" : "Validar e publicar na galeria"
                    : documentoParaAprovar.status === "aprovado"
                      ? documentoParaAprovar.na_galeria ? "Tirar da galeria" : "Manter fora da galeria"
                      : "Validar sem publicar"}
              </button>
            </div>
          </form>
        </div>
      )}

    </div>
  );
}

// ================================================================
// Card de um documento
// ================================================================
type CartaoProps = {
  doc: Documento;
  compacto: boolean;
  refFn: (el: HTMLElement | null) => void;
  selecionado: boolean;
  municipio: string;
  processando: boolean;
  onSelecionar: () => void;
  onAprovar: () => void;
  onArquivar: () => void;
  onDesarquivar: () => void;
  onVisualizar: () => void;
};

// ================================================================
// Linha compacta (visual novo): uma linha por item, status único, ações fixas e menu ⋮
// ================================================================
function LinhaCompacta(p: CartaoProps) {
  const { doc } = p;
  const pdf = ehDocumentoPdf(doc);
  const [menu, setMenu] = useState(false);
  const [obsAberta, setObsAberta] = useState(false);
  const [descAberta, setDescAberta] = useState(false);
  const origem = doc.origem === "visita" ? "Apoiador de Visitas" : doc.origem === "apoio_relatorios" ? "Apoiador de Relatórios" : null;
  const titulo = pdf && doc.subtipo ? doc.subtipo.replace("Relatório de Formação", "Relatório") : pdf ? "Relatório da Visita - PDF" : doc.tipos_documento?.nome ?? "Documento";

  // um único status por linha (cor da barra lateral e da etiqueta)
  let status: { texto: string; barra: string; fundo: string; cor: string };
  if (doc.arquivado) status = { texto: "Arquivado", barra: "#9AA39D", fundo: "#E8EAE8", cor: "#3F4A44" };
  else if (doc.status === "aprovado") status = { texto: doc.na_galeria ? "Validado · Na galeria" : "Validado", barra: "#1E7A3E", fundo: "#CDEBD4", cor: "#0E5A2D" };
  else if (validaApoio(doc)) status = doc.analise_status
    ? { texto: "Analisado", barra: "#2678C4", fundo: "#D6E8FA", cor: "#0F4C85" }
    : { texto: "Em análise", barra: "#9AA39D", fundo: "#E8EAE8", cor: "#3F4A44" };
  else status = { texto: "Aguardando validação", barra: "#E0A100", fundo: "#FFE3A0", cor: "#6B4000" };

  const podeArquivar = !doc.arquivado && (pdf || (doc.status === "aprovado" && !doc.na_galeria));
  const itensMenu: { rotulo: string; onClick: () => void }[] = [];
  if (doc.status === "aprovado" && !pdf && !doc.arquivado) itensMenu.push({ rotulo: doc.na_galeria ? "Editar publicação na galeria" : "Publicar na galeria", onClick: p.onAprovar });
  if (podeArquivar) itensMenu.push({ rotulo: "Arquivar", onClick: p.onArquivar });
  if (doc.arquivado) itensMenu.push({ rotulo: "Desarquivar", onClick: p.onDesarquivar });
  const descricao = (doc.descricao ?? "").replace(/\s*\n\s*/g, " · ");
  const temLinkPdf = Boolean(doc.drive_file_link || doc.link_externo);
  const btn = "inline-flex h-8 items-center justify-center rounded-lg px-3 text-sm font-semibold transition";

  return (
    <article
      ref={p.refFn}
      onClick={p.onSelecionar}
      style={{ borderLeftColor: status.barra }}
      className={`relative rounded-xl border border-l-[5px] bg-white px-3 py-2 transition-shadow ${p.selecionado ? "border-black/10 ring-2 ring-brand-light/25 shadow-md" : "border-black/10 shadow-sm hover:shadow-md"}`}
    >
      <div className="flex items-center gap-3">
        {pdf ? (
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#E3F4EA] text-[#1E7A3E]"><FileTextIcon className="h-5 w-5" /></span>
        ) : (
          <Miniatura doc={doc} onClick={p.onVisualizar} pequena />
        )}

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <h2 className="text-[0.9375rem] font-bold leading-tight text-brand-dark">
              {titulo}
              {doc.acao_evento && <span className="font-semibold text-brand-dark/85"> — {doc.acao_evento}</span>}
            </h2>
            {ehDocumentoPdf(doc) && <SeloPrazo diasAtraso={doc.dias_atraso} />}
            {origem && <span className="rounded-full bg-[#E4D7F0] px-2 py-0.5 text-[0.6875rem] font-semibold text-[#5B3485]">{origem}</span>}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-brand-dark/80">
            <Info icone={MapPinIcon} texto={p.municipio} forte />
            {doc.escolas_ids && doc.escolas_ids.length > 1
              ? <Info icone={HomeEscola} texto={(doc.escolas_nomes ?? []).join(" · ") || `${doc.escolas_ids.length} escolas`} />
              : doc.escolas?.nome && <Info icone={HomeEscola} texto={doc.escolas.nome} />}
            {!pdf && doc.acoes_pedagogicas?.nome && <Info icone={FolderIcon} texto={`${doc.acoes_pedagogicas.nome}${doc.subtipo ? ` · ${doc.subtipo}` : ""}`} />}
            <Info icone={CalendarIcon} texto={formatarData(doc.data_realizacao)} />
          </div>
          {doc.responsavel_nome && (
            <div className="mt-0.5 text-xs text-brand-dark/80"><Info icone={UserIcon} texto={doc.responsavel_nome} forte /></div>
          )}
          {descricao && (
            <p
              role="button" tabIndex={0}
              onClick={(e) => { e.stopPropagation(); setDescAberta((v) => !v); }}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); setDescAberta((v) => !v); } }}
              title={descAberta ? "Clique para recolher" : "Clique para ler o texto completo"}
              className={`mt-0.5 cursor-pointer text-[0.8125rem] text-brand-dark/75 hover:text-brand-dark ${descAberta ? "whitespace-pre-line rounded-lg bg-black/[0.03] px-3 py-2 text-sm leading-relaxed text-brand-dark" : "line-clamp-1"}`}
            >
              {descAberta ? (doc.descricao ?? "") : descricao}
              {descAberta && <span className="mt-1 block text-xs font-semibold text-brand-light">▲ recolher</span>}
            </p>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          {doc.analise_obs && (
            <button type="button" title="Ver observação do analista" aria-label="Ver observação do analista" aria-expanded={obsAberta}
              onClick={(e) => { e.stopPropagation(); setObsAberta((v) => !v); }}
              className={`${btn} w-8 border px-0 ${obsAberta ? "border-[#E0A800] bg-[#FFE082] text-[#6B4000]" : "border-[#F0C94A] bg-[#FFF3CC] text-[#6B4000] hover:bg-[#FFE9A6]"}`}>
              💬
            </button>
          )}
          <div className="flex w-40 flex-col items-end gap-0.5 text-right">
          <span className="inline-flex h-6 items-center whitespace-nowrap rounded-full px-2.5 text-[0.6875rem] font-bold" title={status.texto === "Em análise" ? "Aguardando o Apoiador de Relatórios" : status.texto === "Analisado" ? "Validado pelo Apoiador de Relatórios" : undefined} style={{ background: status.fundo, color: status.cor }}>
            {status.texto}
          </span>
          {!doc.arquivado && doc.status !== "aprovado" && (validaApoio(doc) || doc.analise_por_nome || doc.apoio_relatorios_nomes?.length) ? (
            <span className="max-w-full truncate text-[0.8125rem] font-medium text-[#6B4C8A]" title="Apoiador de Relatórios">
              Apoiador: <strong className="font-bold text-[#4B2A75]">{doc.analise_por_nome || (doc.apoio_relatorios_nomes?.length ? doc.apoio_relatorios_nomes.join(", ") : "Sem apoiador definido")}</strong>
            </span>
          ) : null}
          </div>
          {pdf ? (
            temLinkPdf && <button type="button" onClick={(e) => { e.stopPropagation(); p.onVisualizar(); }} className={`${btn} !h-7 !px-2.5 !text-xs border border-brand-light text-brand-light hover:bg-brand-light/5`}>Abrir PDF</button>
          ) : (
            <button type="button" onClick={(e) => { e.stopPropagation(); p.onVisualizar(); }} className={`${btn} !h-7 !px-2.5 !text-xs border border-brand-light text-brand-light hover:bg-brand-light/5`}>Visualizar</button>
          )}
          {doc.status === "pendente" && !validaApoio(doc) && !doc.arquivado && (
            <button type="button" disabled={p.processando}
              onClick={(e) => { e.stopPropagation(); p.onSelecionar(); p.onAprovar(); }}
              className={`${btn} gap-1.5 bg-[#1E4632] text-white shadow-sm hover:bg-[#245A3E] disabled:opacity-50`}>
              <CheckIcon className="h-4 w-4" /> Validar
            </button>
          )}
          {itensMenu.length > 0 && (
            <div className="relative">
              <button type="button" aria-label="Mais ações" aria-haspopup="menu" aria-expanded={menu}
                onClick={(e) => { e.stopPropagation(); setMenu((v) => !v); }}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-black/[0.04] text-lg font-bold leading-none text-brand-dark hover:bg-black/10">⋮</button>
              {menu && (
                <>
                  <div className="fixed inset-0 z-40" onClick={(e) => { e.stopPropagation(); setMenu(false); }} />
                  <div role="menu" className="absolute right-0 top-9 z-50 w-60 overflow-hidden rounded-xl border border-black/10 bg-white py-1 shadow-xl">
                    {itensMenu.map((i) => (
                      <button key={i.rotulo} role="menuitem" type="button" disabled={p.processando}
                        onClick={(e) => { e.stopPropagation(); setMenu(false); i.onClick(); }}
                        className="block w-full px-4 py-2 text-left text-sm font-medium text-brand-dark hover:bg-black/5 disabled:opacity-50">
                        {i.rotulo}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
      {obsAberta && doc.analise_obs && (
        <p className="mt-2 whitespace-pre-line rounded-lg bg-[#FFF8E1] px-3 py-1.5 text-xs text-[#6B4000]">
          <strong>Observação do analista{doc.analise_por_nome ? ` (${doc.analise_por_nome})` : ""}:</strong> {doc.analise_obs}
        </p>
      )}
    </article>
  );
}

function CartaoDocumento(p: CartaoProps) {
  if (p.compacto) return <LinhaCompacta {...p} />;
  return <CartaoDetalhado {...p} />;
}

function CartaoDetalhado(p: CartaoProps) {
  const { doc } = p;
  const [expandido, setExpandido] = useState(false);
  const descricao = doc.descricao ?? "";
  const { compacto } = p;
  const longa = descricao.length > (compacto ? 90 : 180);

  return (
    <article
      ref={p.refFn}
      onClick={p.onSelecionar}
      className={`relative rounded-xl border bg-white transition-shadow ${compacto ? "p-2.5" : "p-3 sm:p-4"} ${
        p.selecionado ? "border-brand-light/40 ring-2 ring-brand-light/20 shadow-md" : "border-black/25 shadow-sm hover:shadow-md"
      }`}
    >
      <div className={compacto ? "flex gap-3" : "flex flex-col sm:flex-row gap-4"}>
        {!ehDocumentoPdf(doc) && <Miniatura doc={p.doc} onClick={p.onVisualizar} pequena={compacto} />}

        <div className="min-w-0 flex-1">
          <div className={`flex ${compacto ? "flex-row items-start justify-between gap-2" : "flex-col lg:flex-row lg:items-start lg:justify-between gap-3"}`}>
            <div className="min-w-0">
              <h2 className={`${compacto ? "text-[0.9375rem]" : "text-lg"} font-bold text-brand-dark leading-snug`}>
                {ehDocumentoPdf(doc) && doc.subtipo ? doc.subtipo.replace("Relatório de Formação", "Relatório") : ehDocumentoPdf(doc) ? "Relatório da Visita - PDF" : doc.tipos_documento?.nome ?? "Documento"}
                {doc.acao_evento && <span className="font-semibold text-brand-dark/85"> — {doc.acao_evento}</span>}
              </h2>
              <div className={`${compacto ? "mt-0.5 text-xs" : "mt-1.5 text-[0.8125rem]"} flex flex-wrap items-center gap-x-3 gap-y-1 text-brand-dark/80`}>
                <Info icone={MapPinIcon} texto={p.municipio} forte />
                {doc.escolas_ids && doc.escolas_ids.length > 1
                  ? <Info icone={HomeEscola} texto={(doc.escolas_nomes ?? []).join(" · ") || `${doc.escolas_ids.length} escolas`} forte />
                  : doc.escolas?.nome && <Info icone={HomeEscola} texto={doc.escolas.nome} />}
                {!ehDocumentoPdf(doc) && doc.acoes_pedagogicas?.nome && <Info icone={FolderIcon} texto={`${doc.acoes_pedagogicas.nome}${doc.subtipo ? ` · ${doc.subtipo}` : ""}`} forte />}
                <Info icone={CalendarIcon} texto={`Realizado em ${formatarData(doc.data_realizacao)}`} />
                {doc.responsavel_nome && <Info icone={UserIcon} texto={`Enviado por ${doc.responsavel_nome}`} />}
                {ehDocumentoPdf(doc) && descricao && <span className="whitespace-normal">{descricao.replace(/\s*\n\s*/g, " · ")}</span>}
                {compacto && (doc.status === "pendente" || ehDocumentoPdf(doc)) && <AnaliseBadge doc={doc} compacto validado />}
                {compacto && !expandido && doc.analise_obs && (
                  <span className="basis-full whitespace-pre-line rounded-lg bg-[#FFF8E1] px-2.5 py-1 text-xs text-[#6E4B00]">
                    <strong>Observação do analista{doc.analise_por_nome ? ` (${doc.analise_por_nome})` : ""}:</strong> {doc.analise_obs}
                  </span>
                )}
              </div>
            </div>

            {doc.status === "pendente" && validaApoio(doc) && (
              <div className="flex gap-2 shrink-0">
                <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${doc.analise_status ? "bg-[#E2EFFB] text-[#0F4C85]" : "bg-black/5 text-brand-dark/70"}`}>
                  {doc.analise_status ? <><CheckIcon className="w-3.5 h-3.5" /> Validado pelo Apoiador de Relatórios</> : "Aguardando o Apoiador de Relatórios"}
                </span>
              </div>
            )}

            {doc.status === "pendente" && !validaApoio(doc) && (
              <div className="flex gap-2 shrink-0">
                <button
                  onClick={(e) => { e.stopPropagation(); p.onSelecionar(); p.onAprovar(); }}
                  disabled={p.processando}
                  className={`inline-flex items-center gap-1.5 rounded-lg bg-status-completo font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-50 ${compacto ? "px-3 py-1.5 text-sm" : "px-4 py-2 text-sm"}`}
                >
                  <CheckIcon className="w-4 h-4" /> Validar
                </button>
              </div>
            )}
          </div>

          {(doc.status === "pendente" || ehDocumentoPdf(doc)) && (!compacto || expandido) && <AnaliseBadge doc={doc} validado />}

          {descricao && !ehDocumentoPdf(doc) && (
            <p className={`${compacto ? "mt-1 text-[0.8125rem]" : "mt-2 text-sm"} text-brand-dark/85 whitespace-pre-line ${!expandido && longa ? (compacto ? "line-clamp-1" : "line-clamp-2") : ""}`}>
              {descricao}
            </p>
          )}
          {longa && !ehDocumentoPdf(doc) && (
            <button onClick={(e) => { e.stopPropagation(); setExpandido((v) => !v); }} className="mt-1 text-sm font-semibold text-brand-light hover:underline">
              {expandido ? "ver menos" : "ver mais"}
            </button>
          )}

          {/* Documento (PDF): não passa por aprovação, então só mostra arquivar/desarquivar */}
          {ehDocumentoPdf(doc) && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[0.8125rem]">
              {(doc.drive_file_link || doc.link_externo) && (
                <button onClick={(e) => { e.stopPropagation(); p.onVisualizar(); }} className="rounded-lg border border-brand-light px-3 py-1 text-xs font-semibold text-brand-light hover:bg-brand-light/5">
                  Abrir PDF
                </button>
              )}
              {doc.arquivado ? (
                <>
                  <span className="rounded-full bg-black/5 px-2.5 py-0.5 text-xs font-semibold text-brand-dark/75">📁 Arquivado</span>
                  <button onClick={(e) => { e.stopPropagation(); p.onDesarquivar(); }} disabled={p.processando} className="text-xs font-semibold text-brand-light hover:underline disabled:opacity-50">Desarquivar</button>
                </>
              ) : (
                <button onClick={(e) => { e.stopPropagation(); p.onArquivar(); }} disabled={p.processando} className="text-xs font-semibold text-brand-dark/70 hover:underline disabled:opacity-50">📁 Arquivar</button>
              )}
            </div>
          )}

          {/* Pendente que foi arquivado na análise: o admin pode devolver à fila */}
          {doc.status === "pendente" && doc.arquivado && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[0.8125rem]">
              <span className="rounded-full bg-black/5 px-2.5 py-0.5 text-xs font-semibold text-brand-dark/75">📁 Arquivado antes da aprovação</span>
              <button
                onClick={(e) => { e.stopPropagation(); p.onDesarquivar(); }}
                disabled={p.processando}
                className="text-xs font-semibold text-brand-light hover:underline disabled:opacity-50"
              >
                Desarquivar
              </button>
            </div>
          )}

          {/* Situação */}
          {doc.status === "aprovado" && !ehDocumentoPdf(doc) && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[0.8125rem]">
              <span className="inline-flex items-center gap-1.5 text-brand-dark/85">
                <span className="w-5 h-5 rounded-full bg-status-completo text-white flex items-center justify-center"><CheckIcon className="w-3 h-3" /></span>
                Validado{doc.validado_por_nome ? <> por <strong>{doc.validado_por_nome}</strong></> : ""}
                {doc.validado_em && <> · {formatarDataHora(doc.validado_em)}</>}
              </span>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${doc.na_galeria ? "bg-sky-100 text-sky-800" : "bg-black/5 text-brand-dark/75"}`}>
                {doc.na_galeria ? "🖼️ Na galeria" : "Fora da galeria"}
              </span>
              {!doc.arquivado && (
                <button onClick={(e) => { e.stopPropagation(); p.onAprovar(); }} className="text-xs font-semibold text-sky-800 hover:underline">
                  {doc.na_galeria ? "Editar publicação na galeria" : "Publicar na galeria"}
                </button>
              )}
              {!doc.na_galeria && !doc.arquivado && (
                <button
                  onClick={(e) => { e.stopPropagation(); p.onArquivar(); }}
                  disabled={p.processando}
                  className="text-xs font-semibold text-brand-dark/70 hover:underline disabled:opacity-50"
                >
                  📁 Arquivar
                </button>
              )}
              {doc.arquivado && (
                <>
                  <span className="rounded-full bg-black/5 px-2.5 py-0.5 text-xs font-semibold text-brand-dark/75">📁 Arquivado</span>
                  <button
                    onClick={(e) => { e.stopPropagation(); p.onDesarquivar(); }}
                    disabled={p.processando}
                    className="text-xs font-semibold text-brand-light hover:underline disabled:opacity-50"
                  >
                    Desarquivar
                  </button>
                </>
              )}
            </div>
          )}
          {doc.status === "aprovado" && doc.na_galeria && doc.descricao_galeria && doc.descricao_galeria !== doc.descricao && (
            <p className="mt-2 text-sm text-sky-900 bg-sky-50 border border-sky-100 rounded-lg px-3 py-2">
              <span className="font-semibold">Texto na galeria:</span> {doc.descricao_galeria}
            </p>
          )}
        </div>
      </div>

    </article>
  );
}

// ================================================================
// Miniatura (imagem do Drive, capa do YouTube ou ícone)
// ================================================================
function Miniatura({ doc, onClick, pequena }: { doc: Documento; onClick: () => void; pequena?: boolean }) {
  // tenta cada endereço em ordem; se todos falharem, mostra o ícone
  const candidatos = urlsMiniatura(doc);
  const [tentativa, setTentativa] = useState(0);
  const url = candidatos[tentativa] ?? null;
  const falhou = !url;
  const tipo = (doc.tipos_documento?.nome ?? "").toLowerCase();
  const Icone = /v[ií]deo/.test(tipo) ? VideoIcon : /imag|foto/.test(tipo) ? ImageIcon : doc.link_externo && !doc.drive_file_link ? LinkIcon : FileTextIcon;
  const ehVideo = /v[ií]deo/.test(tipo);

  return (
    <button
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      className={`group relative shrink-0 overflow-hidden rounded-lg border border-black/10 bg-brand-light/[0.06] ${pequena ? "h-16 w-20" : "w-full sm:w-32 h-28 sm:h-20"}`}
      title="Ver em tamanho grande"
    >
      {url && !falhou ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setTentativa((t) => t + 1)} className="w-full h-full object-cover" />
      ) : (
        <span className="flex h-full w-full flex-col items-center justify-center gap-1 text-brand-light">
          <Icone className={pequena ? "w-6 h-6" : "w-8 h-8"} />
          {!pequena && <span className="text-xs font-medium">{doc.tipos_documento?.nome ?? "Arquivo"}</span>}
        </span>
      )}
      {ehVideo && url && !falhou && (
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="w-10 h-10 rounded-full bg-black/55 text-white flex items-center justify-center text-lg">▶</span>
        </span>
      )}
      {!pequena && (
        <span className="absolute inset-x-0 bottom-0 bg-black/55 py-1 text-center text-xs font-medium text-white opacity-0 transition-opacity group-hover:opacity-100">
          🔍 Ampliar
        </span>
      )}
    </button>
  );
}

// ================================================================
// Pequenos auxiliares
// ================================================================
function HomeEscola({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 10l9-6 9 6" /><path d="M5 10v9h14v-9" /><path d="M10 19v-5h4v5" />
    </svg>
  );
}

function Info({ icone: Icone, texto, forte }: { icone: (p: { className?: string }) => JSX.Element; texto: string; forte?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1 ${forte ? "font-semibold text-brand-dark" : ""}`}>
      <Icone className="w-3.5 h-3.5 shrink-0 text-brand-light" />
      {texto}
    </span>
  );
}

function normalizar(texto?: string | null) {
  return (texto ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function formatarData(data?: string | null) {
  if (!data) return "—";
  const [ano, mes, dia] = data.slice(0, 10).split("-");
  return `${dia}/${mes}/${ano}`;
}

function formatarDataHora(data: string) {
  const d = new Date(data);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
}
