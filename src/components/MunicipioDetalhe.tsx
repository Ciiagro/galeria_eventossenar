"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { apiDelete, apiGet, apiPut, Documento, ehDocumentoPdf, Municipio, apiGetCache } from "@/lib/api";
import { CalendarIcon, CheckIcon, FileTextIcon, FolderIcon, MapPinIcon, SearchIcon, UserIcon, XIcon } from "@/components/icons";
import { EscolaIcon, Info, Miniatura, SeloPrazo, formatarData, formatarDataHora, normalizarTexto } from "@/components/DocumentoUI";
import PreviewLink from "@/components/PreviewLink";
import { MESES } from "@/lib/periodo";
import { noCicloEMes, useFiltroCiclo } from "@/lib/ciclos";
import { SeletorCiclo } from "@/components/SeletorCiclo";
import { normalizarLink } from "@/lib/linkIncorporavel";
import { BotaoEditar, BotaoExcluir } from "@/components/BotoesIcone";
import { AnaliseBadge } from "@/components/AnaliseBadge";
import { usePerfil } from "@/lib/usePerfil";
import { Paginacao } from "@/components/Paginacao";
import { PrazosEnvio } from "@/components/PrazosEnvio";
import { Indicador, TituloPagina } from "@/components/TituloPagina";

type Aba = "" | "pendente" | "aprovado" | "arquivado";
type Ordem = "recentes" | "antigos" | "data_acao";

const SELECT =
  "w-full border border-black/10 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-light/30";

// fixo: tela só de Relatórios ou só de Ações pedagógicas (menu do coordenador e do apoiador de visitas).
// Sem `fixo`, quem não é coordenador/apoiador (o administrador) continua vendo as duas abas.
export default function MunicipioDetalhe({ fixo }: { fixo?: "acao" | "documento" }) {
  const { id } = useParams<{ id: string }>();
  // Coordenador do município vê só "Todos" e "Novos" e não escolhe ciclo (fica sempre no ciclo ativo)
  const { perfil, carregando: carregandoPerfil } = usePerfil();
  const ehCoordenador = perfil?.role === "municipio";
  // Apoiador de Visitas não precisa saber se o envio foi validado: não vê as abas Novos/Validados/Arquivados
  const ehApoioVisitas = perfil?.role === "apoiador_visitas";
  const [documentos, setDocumentos] = useState<Documento[] | null>(null);
  const [municipio, setMunicipio] = useState<Municipio | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [excluindoId, setExcluindoId] = useState<string | null>(null);
  const [visualizando, setVisualizando] = useState<Documento | null>(null);

  // Filtros (padrão: ciclo ativo, todos os meses)
  const [aba, setAba] = useState<Aba>("");
  const [grupo, setGrupo] = useState<"acao" | "documento">("documento"); // Documentos (PDF) primeiro, depois Ações (imagens/vídeos)
  const [grupoEscolhido, setGrupoEscolhido] = useState(false);
  const grupoFixo: "acao" | "documento" | undefined = fixo ?? (ehCoordenador || ehApoioVisitas ? "documento" : undefined);
  useEffect(() => { if (grupoFixo) { setGrupo(grupoFixo); setGrupoEscolhido(true); } }, [grupoFixo]);
  const [ordem, setOrdem] = useState<Ordem>("recentes");
  const { ciclos, cicloId: filtroCiclo, setCicloId: setFiltroCiclo, ehPadrao: cicloPadrao } = useFiltroCiclo();
  const [filtroMes, setFiltroMes] = useState("");
  const [filtroTipo, setFiltroTipo] = useState("");
  const [filtroAcao, setFiltroAcao] = useState("");
  const [filtroEscola, setFiltroEscola] = useState("");
  const [filtroMunicipio, setFiltroMunicipio] = useState("");
  const [busca, setBusca] = useState("");
  const [pagina, setPagina] = useState(1);
  const [porPagina, setPorPagina] = useState(10);

  // Chegando do painel com ?ciclo=<id>&mes=9, já abre filtrado
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    // sem ?ciclo= na URL abre no ciclo ativo; ?ciclo=todos abre sem filtro de ciclo
    const ciclo = params.get("ciclo");
    if (ciclo !== null) {
      setFiltroCiclo(ciclo === "todos" ? "" : ciclo);
      setFiltroMes(params.get("mes") ?? "");
    }
  }, [setFiltroCiclo]);

  // Apoiador de Visitas vê TODOS os seus envios (de todos os municípios em que atua) numa lista só;
  // o servidor já devolve para ele apenas o que ele mesmo enviou.
  useEffect(() => {
    if (carregandoPerfil) return;
    apiGet(ehApoioVisitas ? "/api/documentos" : `/api/documentos?municipio_id=${id}`)
      .then(setDocumentos)
      .catch((e) => setErro(e.message));
  }, [id, ehApoioVisitas, carregandoPerfil]);

  const [todosMunicipios, setTodosMunicipios] = useState<Municipio[]>([]);
  useEffect(() => {
    apiGetCache("/api/municipios", 30_000)
      .then((lista: Municipio[]) => {
        setTodosMunicipios(lista);
        setMunicipio(lista.find((item) => String(item.id) === String(id)) ?? null);
      })
      .catch(() => null);
  }, [id]);

  // Esc fecha a visualização grande
  useEffect(() => {
    if (!visualizando) return;
    const aoTeclar = (e: KeyboardEvent) => e.key === "Escape" && setVisualizando(null);
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [visualizando]);

  // ---------- opções dos filtros ----------
  const tiposDisponiveis = useMemo(
    () => Array.from(new Map((documentos ?? []).filter((d) => d.tipos_documento?.nome).map((d) => [d.tipo_id, d.tipos_documento!.nome])).entries()),
    [documentos]
  );
  const acoesDisponiveis = useMemo(
    () => Array.from(new Map((documentos ?? []).filter((d) => d.acoes_pedagogicas?.nome).map((d) => [d.acao_pedagogica_id, d.acoes_pedagogicas!.nome])).entries()),
    [documentos]
  );
  // nomes das escolas do município (um relatório de formação pode valer para várias escolas)
  const [nomesEscolas, setNomesEscolas] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!id) return;
    apiGet(`/api/escolas?municipio_id=${id}`)
      .then((lista: { id: string; nome: string }[]) => setNomesEscolas(Object.fromEntries((lista ?? []).map((e) => [String(e.id), e.nome]))))
      .catch(() => null);
  }, [id]);
  const escolasDisponiveis = useMemo(
    () => {
      const m = new Map<string, string>();
      for (const d of documentos ?? []) {
        if (filtroMunicipio && String(d.municipio_id) !== filtroMunicipio) continue;
        for (const eid of idsEscolasDoc(d)) {
          const nome = nomesEscolas[eid] ?? (String(d.escola_id) === eid ? d.escolas?.nome : undefined);
          if (nome) m.set(eid, nome);
        }
      }
      return Array.from(m.entries()).sort((a, b) => a[1].localeCompare(b[1]));
    },
    [documentos, nomesEscolas, filtroMunicipio]
  );

  // ---------- filtragem ----------
  // "doFiltro" vale para todas as abas; a aba (status) é aplicada depois
  const doFiltro = useMemo(
    () =>
      (documentos ?? []).filter(
        (d) =>
          ehDocumentoPdf(d) === (grupo === "documento") &&
          (!filtroMunicipio || String(d.municipio_id) === filtroMunicipio) &&
          (!filtroEscola || idsEscolasDoc(d).includes(String(filtroEscola))) &&
          (!filtroAcao || d.acao_pedagogica_id === filtroAcao) &&
          (!filtroTipo || d.tipo_id === filtroTipo) &&
          noCicloEMes(d, ehApoioVisitas ? "" : filtroCiclo, ciclos, filtroMes) &&
          correspondeBusca(d, busca, nomesEscolas)
      ),
    [documentos, grupo, filtroMunicipio, filtroEscola, filtroAcao, filtroTipo, filtroCiclo, ciclos, filtroMes, busca, nomesEscolas]
  );

  const totalPorGrupo = useMemo(() => ({
    acao: (documentos ?? []).filter((d) => !ehDocumentoPdf(d)).length,
    documento: (documentos ?? []).filter((d) => ehDocumentoPdf(d)).length,
  }), [documentos]);
  // se não há nenhum documento enviado, abre direto em Ações
  useEffect(() => {
    if (!grupoEscolhido && documentos && totalPorGrupo.documento === 0 && totalPorGrupo.acao > 0) setGrupo("acao");
  }, [documentos, totalPorGrupo, grupoEscolhido]);

  const contagem = useMemo(
    () => ({
      pendente: doFiltro.filter((d) => d.status === "pendente").length,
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
    const chave = (d: Documento) => (ordem === "data_acao" ? d.data_realizacao ?? "" : d.created_at ?? d.data_realizacao ?? "");
    return [...itens].sort((a, b) => (ordem === "antigos" ? chave(a).localeCompare(chave(b)) : chave(b).localeCompare(chave(a))));
  }, [doFiltro, aba, ordem]);

  // volta para a primeira página quando muda o filtro, a aba ou a ordem
  useEffect(() => { setPagina(1); }, [grupo, filtroMunicipio, filtroEscola, filtroAcao, filtroTipo, filtroCiclo, filtroMes, busca, aba, ordem, porPagina]);
  const listaDaPagina = useMemo(() => lista.slice((pagina - 1) * porPagina, pagina * porPagina), [lista, pagina, porPagina]);

  const doGrupoFixo = (documentos ?? []).filter((d) => !grupoFixo || ehDocumentoPdf(d) === (grupoFixo === "documento"));
  const pendentesTotal = doGrupoFixo.filter((d) => d.status === "pendente").length;
  const temFiltro = Boolean(
    filtroMunicipio || filtroEscola || filtroAcao || filtroTipo || !cicloPadrao || filtroMes || busca.trim()
  );
  function limparFiltros() {
    setFiltroMunicipio("");
    setFiltroEscola("");
    setFiltroAcao("");
    setFiltroTipo("");
    setFiltroCiclo(null);
    setFiltroMes("");
    setBusca("");
  }

  // Período = da primeira à última data de realização dos documentos exibidos
  const datasRealizacao = lista.map((d) => d.data_realizacao).filter(Boolean).sort();
  const periodoInicio = datasRealizacao[0];
  const periodoFim = datasRealizacao[datasRealizacao.length - 1];
  const textoPeriodo = !periodoInicio
    ? "sem ações registradas"
    : periodoInicio === periodoFim
      ? formatarData(periodoInicio)
      : `${formatarData(periodoInicio)} a ${formatarData(periodoFim)}`;

  // edição (só enquanto o Gestor ainda não validou): data, escola e descrição
  const [editando, setEditando] = useState<Documento | null>(null);
  const [formData, setFormData] = useState("");
  const [formEscola, setFormEscola] = useState("");
  const [formDescricao, setFormDescricao] = useState("");
  const [escolasEdicao, setEscolasEdicao] = useState<{ id: string; nome: string }[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [erroEdicao, setErroEdicao] = useState<string | null>(null);

  function abrirEdicao(doc: Documento) {
    setEditando(doc);
    setFormData(String(doc.data_realizacao ?? "").slice(0, 10));
    setFormEscola(String(doc.escola_id ?? ""));
    setFormDescricao(doc.descricao ?? "");
    setErroEdicao(null);
    setEscolasEdicao([]);
    apiGet(`/api/escolas?municipio_id=${doc.municipio_id}`)
      .then((l: { id: string; nome: string }[]) => setEscolasEdicao((l ?? []).slice().sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))))
      .catch(() => null);
  }

  async function salvarEdicao() {
    if (!editando) return;
    setSalvando(true);
    setErroEdicao(null);
    try {
      const corpo: Record<string, string> = { data_realizacao: formData, descricao: formDescricao };
      if (formEscola && formEscola !== String(editando.escola_id ?? "")) corpo.escola_id = formEscola;
      await apiPut(`/api/documentos?id=${encodeURIComponent(editando.id)}`, corpo);
      const nomeEscola = escolasEdicao.find((e) => String(e.id) === formEscola)?.nome;
      setDocumentos((atual) =>
        (atual ?? []).map((d) =>
          d.id === editando.id
            ? {
                ...d,
                data_realizacao: formData,
                descricao: formDescricao.trim() || undefined,
                ...(corpo.escola_id ? { escola_id: corpo.escola_id, escolas: nomeEscola ? { ...(d.escolas ?? {}), nome: nomeEscola } : d.escolas } : {}),
              } as Documento
            : d
        )
      );
      setEditando(null);
    } catch (e) {
      setErroEdicao(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      setSalvando(false);
    }
  }

  async function excluirDocumento(documento: Documento) {
    if (!window.confirm("Excluir este documento? Essa ação não pode ser desfeita. (Depois de validado pelo Gestor, um documento não pode mais ser excluído.)")) return;

    setExcluindoId(documento.id);
    setErro(null);
    try {
      await apiDelete(`/api/documentos?id=${encodeURIComponent(documento.id)}`);
      setDocumentos((atual) => (atual ?? []).filter((item) => item.id !== documento.id));
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível excluir o documento.");
    } finally {
      setExcluindoId(null);
    }
  }

  const carregando = !documentos && !erro;

  return (
    <div className="p-4 sm:p-8 max-w-[112.5rem]">
      <div className="bg-white rounded-2xl border border-black/5 shadow-sm p-5 sm:p-7">
        {/* Cabeçalho (mesmo padrão das outras telas: faixa colorida com o ícone do menu) */}
        {!ehCoordenador && !ehApoioVisitas && (
          <Link href="/" className="mb-2 inline-block text-sm text-brand-dark/75 hover:underline">
            ← Municípios
          </Link>
        )}
        <TituloPagina
          descricao={
            <>
              {ehApoioVisitas
                ? "Tudo o que você enviou, de todos os municípios em que atua."
                : ehCoordenador
                  ? <>{municipio?.nome ? <strong className="text-brand-dark/90">{municipio.nome} · </strong> : null}Relatórios e ações enviados pelo município.</>
                  : "Relatórios e ações enviados para este município."}
            </>
          }
          acao={
            <div className="flex items-center gap-3">
              <Link
                href={`/municipios/${id}/novo-documento`}
                className="bg-brand-light text-white text-sm font-semibold px-4 py-2.5 rounded-lg shadow-sm hover:bg-brand-accent transition-colors"
              >
                {grupoFixo === "documento" ? "+ Enviar relatório" : grupoFixo === "acao" ? "+ Enviar ação" : "+ Enviar relatório/ação"}
              </Link>
              {perfil?.role === "apoiador_visitas"
                ? <Indicador valor={doGrupoFixo.filter((d) => !d.lido_admin_em).length} rotulo="não lidos" alerta={false} />
                : <Indicador valor={pendentesTotal} rotulo={pendentesTotal === 1 ? "pendente" : "pendentes"} alerta={pendentesTotal > 0} />}
            </div>
          }
        >
          {ehCoordenador || ehApoioVisitas ? (grupoFixo === "acao" ? "Ações Pedagógicas" : "Relatórios") : municipio?.nome ?? "Documentos do município"}
        </TituloPagina>

        {(ehCoordenador || ehApoioVisitas) && (
          <p className="mt-3 flex items-start gap-2.5 rounded-xl border border-[#F2B705]/50 bg-[#FFF8E1] px-4 py-2 text-sm text-[#6B4000]" role="note">
            <span aria-hidden className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#F2B705] text-xs font-bold text-white">!</span>
            <span><strong>Importante:</strong> quando o Gestor validar um relatório ou ação, ele <strong>não poderá mais ser excluído</strong>. Se precisar corrigir algo, exclua e envie de novo antes da validação.</span>
          </p>
        )}

        {erro && (
          <div className="mt-5 rounded-lg bg-status-pendente/10 text-status-pendente px-4 py-3 text-sm">{erro}</div>
        )}

        {ehCoordenador && grupo === "documento" && <PrazosEnvio municipioId={id} />}

        {documentos && documentos.length > 0 && (
          <>
            {/* Ações (imagens e vídeos) × Documentos (PDF) */}
            {!grupoFixo && (
            <div className="mt-5 inline-flex gap-1 rounded-2xl bg-black/[0.04] p-1" role="tablist" aria-label="Tipo de envio">
              {([["documento", "Relatórios"], ["acao", "Ações pedagógicas"]] as ["acao" | "documento", string][]).map(([valor, rotulo]) => (
                <button
                  key={valor}
                  type="button"
                  role="tab"
                  aria-selected={grupo === valor}
                  onClick={() => { setGrupo(valor); setGrupoEscolhido(true); setFiltroTipo(""); setFiltroAcao(""); }}
                  className={`flex items-center gap-2 rounded-xl border-b-[3px] px-4 py-1.5 text-sm font-bold transition-colors ${grupo === valor ? "border-[#1E9E4A] bg-white text-[#14612E] shadow-sm" : "border-transparent text-brand-dark/70 hover:text-brand-dark"}`}
                >
                  {valor === "documento" ? (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden><rect x="3" y="12" width="4" height="8" rx="1" /><rect x="10" y="7" width="4" height="13" rx="1" /><rect x="17" y="3" width="4" height="17" rx="1" /></svg>
                  ) : (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden><path d="M2 9.5 12 5l10 4.5L12 14 2 9.5z" /><path d="M6 11.5V16c0 1.4 2.7 3 6 3s6-1.6 6-3v-4.5" /><path d="M22 9.5V15" /></svg>
                  )}
                  {rotulo}
                  <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${grupo === valor ? "bg-[#CDEBD4] text-[#14612E]" : "bg-black/[0.08] text-brand-dark/80"}`}>{totalPorGrupo[valor]}</span>
                </button>
              ))}
            </div>
            )}

            {/* Abas + ordenação */}
            <div className="mt-4 flex flex-col-reverse sm:flex-row sm:items-end sm:justify-between gap-3 border-b border-black/10">
              <nav className="flex gap-1 overflow-x-auto -mb-px">
                {(
                  [
                    ["", "Todos"],
                    ["pendente", "Novos"],
                    ["aprovado", "Validados"],
                    ["arquivado", "Arquivados"],
                  ] as [Aba, string][]
                ).filter(([valor]) => (!ehCoordenador && !ehApoioVisitas) || valor === "").map(([valor, rotulo]) => (
                  <button
                    key={rotulo}
                    onClick={() => setAba(valor)}
                    className={`whitespace-nowrap px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
                      aba === valor ? "border-brand-light text-brand-light" : "border-transparent text-brand-dark/75 hover:text-brand-dark"
                    }`}
                  >
                    {rotulo} ({contagem[valor]})
                  </button>
                ))}
              </nav>
              <select
                value={ordem}
                onChange={(e) => setOrdem(e.target.value as Ordem)}
                className="mb-2 self-start sm:self-auto border border-black/10 rounded-lg px-3 py-2 text-sm bg-white"
                aria-label="Ordenar"
              >
                <option value="recentes">⇅ Enviados mais recentes</option>
                <option value="antigos">⇅ Enviados mais antigos</option>
                <option value="data_acao">⇅ Data da ação</option>
              </select>
            </div>

            {/* Filtros */}
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2">
              <div className={`relative ${ehCoordenador ? "lg:col-span-5" : ehApoioVisitas ? "lg:col-span-4" : "lg:col-span-4"}`}>
                <SearchIcon className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-brand-dark/60" />
                <input
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Buscar ação pedagógica ou escola..."
                  className="w-full border border-black/10 rounded-lg pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-light/30"
                />
              </div>
              {!ehCoordenador && !ehApoioVisitas && <SeletorCiclo ciclos={ciclos} valor={filtroCiclo} onChange={setFiltroCiclo} className={`${SELECT} lg:col-span-2`} />}
              <select
                value={filtroMes}
                onChange={(e) => setFiltroMes(e.target.value)}
                className={`${SELECT} ${ehCoordenador ? "lg:col-span-3" : "lg:col-span-2"}`}
              >
                <option value="">Todos os meses</option>
                {MESES.map((mes, i) => (
                  <option key={mes} value={String(i + 1)}>{mes}</option>
                ))}
              </select>
              {grupo === "acao" && (
                <select value={filtroTipo} onChange={(e) => setFiltroTipo(e.target.value)} className={`${SELECT} lg:col-span-4 ${ehApoioVisitas ? "lg:order-last" : ""}`}>
                  <option value="">Todos os tipos</option>
                  {tiposDisponiveis.filter(([, nome]) => nome !== "PDF").map(([tid, nome]) => (
                    <option key={tid} value={tid}>{nome}</option>
                  ))}
                </select>
              )}
              {grupo === "acao" && (
                <select value={filtroAcao} onChange={(e) => setFiltroAcao(e.target.value)} className={`${SELECT} lg:col-span-6 ${ehApoioVisitas ? "lg:order-last" : ""}`}>
                  <option value="">Todas as ações pedagógicas</option>
                  {acoesDisponiveis.filter(([pid]) => (documentos ?? []).some((d) => d.acao_pedagogica_id === pid && !ehDocumentoPdf(d))).map(([pid, nome]) => (
                    <option key={pid} value={pid ?? ""}>{nome}</option>
                  ))}
                </select>
              )}
              {ehApoioVisitas && (
                <select
                  value={filtroMunicipio}
                  onChange={(e) => { setFiltroMunicipio(e.target.value); setFiltroEscola(""); }}
                  className={`${SELECT} lg:col-span-3`}
                >
                  <option value="">Todos os municípios</option>
                  {todosMunicipios
                    .filter((m) => (documentos ?? []).some((d) => String(d.municipio_id) === String(m.id)))
                    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))
                    .map((m) => (
                      <option key={m.id} value={String(m.id)}>{m.nome}</option>
                    ))}
                </select>
              )}
              <select value={filtroEscola} onChange={(e) => setFiltroEscola(e.target.value)} className={`${SELECT} ${ehApoioVisitas ? "lg:col-span-3" : grupo === "acao" ? "lg:col-span-6" : "lg:col-span-4"}`}>
                <option value="">Todas as escolas</option>
                {escolasDisponiveis.map(([eid, nome]) => (
                  <option key={eid} value={eid}>{nome}</option>
                ))}
              </select>
            </div>
            {temFiltro && (
              <button onClick={limparFiltros} className="mt-2 text-sm font-medium text-brand-light hover:underline">
                Limpar filtros
              </button>
            )}

          </>
        )}

        {/* Lista */}
        <div className="mt-5 space-y-3">
          {carregando && <p className="text-sm text-brand-dark/75">Carregando...</p>}

          {documentos && documentos.length === 0 && (
            <div className="rounded-xl border border-dashed border-black/10 p-8 text-center text-sm text-brand-dark/75">
              Nenhum documento enviado ainda.
            </div>
          )}
          {documentos && documentos.length > 0 && lista.length === 0 && (
            <div className="rounded-xl border border-dashed border-black/10 p-8 text-center text-sm text-brand-dark/75">
              Nenhum documento encontrado com esses filtros.
            </div>
          )}

          {listaDaPagina.map((doc) => (
            <CartaoDocumento
              key={doc.id}
              doc={doc}
              nomesEscolas={nomesEscolas}
              municipioNome={ehApoioVisitas ? (todosMunicipios.find((m) => String(m.id) === String(doc.municipio_id))?.nome ?? municipio?.nome) : municipio?.nome}
              excluindo={excluindoId === doc.id}
              onExcluir={() => excluirDocumento(doc)}
              onEditar={() => abrirEdicao(doc)}
              onVisualizar={() => setVisualizando(doc)}
            />
          ))}
          <Paginacao pagina={pagina} total={lista.length} porPagina={porPagina} onChange={setPagina} onChangePorPagina={setPorPagina} opcoesPorPagina={[5, 10, 20, 50]} />
        </div>
      </div>

      {/* Edição de um envio ainda não validado */}
      {editando && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" onClick={() => !salvando && setEditando(null)}>
          <div className="w-full max-w-lg rounded-xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between gap-3">
              <p className="font-bold text-brand-dark">Editar envio</p>
              <button onClick={() => setEditando(null)} className="rounded p-1 hover:bg-black/5" aria-label="Fechar"><XIcon className="h-5 w-5" /></button>
            </div>
            <p className="mb-4 text-xs text-brand-dark/70">Você pode corrigir os dados enquanto o Gestor não validar. Para trocar o arquivo, exclua e envie de novo.</p>
            <label className="mb-3 block text-sm font-semibold text-brand-dark">
              Data de realização
              <input type="date" value={formData} onChange={(e) => setFormData(e.target.value)} className="mt-1 w-full rounded-lg border border-black/10 px-3 py-2 text-sm font-normal focus:outline-none focus:ring-2 focus:ring-brand-light/30" />
            </label>
            {(editando.escolas_ids?.length ?? 0) <= 1 && (
              <label className="mb-3 block text-sm font-semibold text-brand-dark">
                Escola
                <select value={formEscola} onChange={(e) => setFormEscola(e.target.value)} className="mt-1 w-full rounded-lg border border-black/10 bg-white px-3 py-2 text-sm font-normal focus:outline-none focus:ring-2 focus:ring-brand-light/30">
                  {!escolasEdicao.some((e) => String(e.id) === formEscola) && <option value={formEscola}>{editando.escolas?.nome ?? "Escola atual"}</option>}
                  {escolasEdicao.map((e) => (<option key={e.id} value={String(e.id)}>{e.nome}</option>))}
                </select>
              </label>
            )}
            <label className="mb-3 block text-sm font-semibold text-brand-dark">
              Descrição
              <textarea value={formDescricao} onChange={(e) => setFormDescricao(e.target.value)} rows={4} className="mt-1 w-full rounded-lg border border-black/10 px-3 py-2 text-sm font-normal focus:outline-none focus:ring-2 focus:ring-brand-light/30" />
            </label>
            {erroEdicao && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{erroEdicao}</p>}
            <div className="flex justify-end gap-2">
              <button onClick={() => setEditando(null)} disabled={salvando} className="rounded-lg border border-black/10 px-4 py-2 text-sm font-semibold text-brand-dark hover:bg-black/5">Cancelar</button>
              <button onClick={salvarEdicao} disabled={salvando || !formData} className="rounded-lg bg-brand-light px-4 py-2 text-sm font-bold text-white hover:opacity-90 disabled:opacity-50">{salvando ? "Salvando..." : "Salvar"}</button>
            </div>
          </div>
        </div>
      )}

      {/* Visualização grande */}
      {visualizando && (
        <div
          className="fixed inset-0 z-50 bg-brand-dark/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setVisualizando(null)}
        >
          <div className="w-full max-w-4xl bg-white rounded-xl shadow-xl p-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3 mb-3">
              <p className="font-semibold text-brand-dark truncate">
                {visualizando.tipos_documento?.nome} — {visualizando.acao_evento ?? "Sem ação/evento"}
              </p>
              <div className="flex items-center gap-3 shrink-0">
                <a
                  href={normalizarLink(visualizando.drive_file_link ?? visualizando.link_externo) ?? undefined}
                  target="_blank"
                  rel="noreferrer"
                  className="text-sm font-medium text-brand-light hover:underline"
                >
                  Abrir em nova aba
                </a>
                <button onClick={() => setVisualizando(null)} className="p-1 rounded hover:bg-black/5" aria-label="Fechar">
                  <XIcon className="w-5 h-5" />
                </button>
              </div>
            </div>
            <PreviewLink
              link={visualizando.drive_file_link ?? visualizando.link_externo}
              className="w-full h-[70vh]"
              fallback={<p className="text-sm text-brand-dark/75">Este link não pode ser exibido aqui. Use &quot;Abrir em nova aba&quot;.</p>}
            />
            {visualizando.drive_file_link && /v[ií]deo/i.test(visualizando.tipos_documento?.nome ?? "") && (
              <p className="text-xs text-brand-dark/70 mt-2">
                Vídeos recém-enviados podem aparecer como &quot;sendo processado&quot; por alguns minutos enquanto o Google Drive prepara a reprodução.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ================================================================
// Card de um documento (mesmo desenho do Painel de Aprovação)
// ================================================================
function CartaoDocumento({
  doc,
  nomesEscolas,
  municipioNome,
  excluindo,
  onExcluir,
  onEditar,
  onVisualizar,
}: {
  doc: Documento;
  nomesEscolas: Record<string, string>;
  municipioNome?: string;
  excluindo: boolean;
  onExcluir: () => void;
  onEditar: () => void;
  onVisualizar: () => void;
}) {
  const [expandido, setExpandido] = useState(false);
  const { perfil: perfilCartao } = usePerfil();
  const semStatus = perfilCartao?.role === "municipio"; // o coordenador não vê a validação: ela é entre o apoio e o administrador
  const descricao = doc.descricao ?? "";
  const longa = descricao.length > 180;
  const temArquivo = Boolean(doc.drive_file_link || doc.link_externo);
  const ehDoc = ehDocumentoPdf(doc); // Documento (PDF): não passa por aprovação

  return (
    <article className="rounded-2xl border border-black/10 bg-white shadow-sm px-3 py-2.5 sm:px-4 transition-shadow hover:shadow-md">
      <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
        {/* a imagem de prévia é só para ações (vídeo/imagem); documentos PDF mostram um ícone */}
        {ehDoc
          ? <span className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#DDF3E3] to-[#BFE6CB] text-[#1E7A3E] sm:flex"><FileTextIcon className="h-6 w-6" /></span>
          : <Miniatura doc={doc} onClick={temArquivo ? onVisualizar : undefined} />}

        <div className="min-w-0 flex-1">
          <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-base font-bold text-[#0F2A1C] leading-snug">
                {ehDoc && doc.subtipo ? doc.subtipo.replace("Relatório de Formação", "Relatório") : ehDoc ? "Relatório da Visita - PDF" : doc.tipos_documento?.nome ?? "Documento"}
                {doc.acao_evento && <span className="font-semibold text-brand-dark/85"> — {doc.acao_evento}</span>}
                {ehDoc && <span className="ml-2 align-middle"><SeloPrazo diasAtraso={doc.dias_atraso} /></span>}
              </h2>
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[0.8125rem] text-brand-dark/80">
                {municipioNome && <Info icone={MapPinIcon} texto={municipioNome} forte />}
                {doc.escolas_ids && doc.escolas_ids.length > 1
                  ? <Info icone={EscolaIcon} texto={doc.escolas_ids.map((i) => nomesEscolas[String(i)] ?? "Escola").join(" · ")} forte />
                  : doc.escolas?.nome && <Info icone={EscolaIcon} texto={doc.escolas.nome} forte />}
                {!ehDoc && doc.acoes_pedagogicas?.nome && <Info icone={FolderIcon} texto={`${doc.acoes_pedagogicas.nome}${doc.subtipo ? ` · ${doc.subtipo}` : ""}`} forte />}
                <Info icone={CalendarIcon} texto={`Realizado em ${formatarData(doc.data_realizacao)}`} />
                {doc.responsavel_nome && <Info icone={UserIcon} texto={`Enviado por ${doc.responsavel_nome}`} />}
                {ehDoc && descricao && <span className="flex basis-full items-start gap-1.5 whitespace-normal text-brand-dark/75"><span aria-hidden className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-brand-dark/40 text-[0.625rem] font-bold leading-none">i</span>{descricao.replace(/\s*\n\s*/g, " · ")}</span>}
              </div>
            </div>

            {(doc.status === "pendente" || ehDoc) && (
              <div className="flex items-center gap-2 shrink-0">
                {ehDoc && temArquivo && (
                  <button type="button" onClick={onVisualizar} className="inline-flex items-center gap-1.5 rounded-lg border border-brand-light px-3 py-1.5 text-xs font-bold text-brand-light transition hover:bg-brand-light/10">
                    <FileTextIcon className="h-4 w-4" /> Abrir PDF
                  </button>
                )}
                {perfilCartao?.role === "apoiador_visitas" ? null : !semStatus && (doc.status === "aprovado" ? (
                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-xs font-semibold text-emerald-900">
                    ✓ Validado
                  </span>
                ) : (
                  <span className="rounded-full bg-[#FFF3CC] border border-[#F2B705]/50 px-2.5 py-1 text-xs font-semibold text-[#6E4B00]">
                    Aguardando validação
                  </span>
                ))}
                {doc.status === "pendente" && <BotaoEditar onClick={onEditar} rotulo="envio" />}
                {doc.status === "pendente" && <BotaoExcluir onClick={onExcluir} disabled={excluindo} rotulo="documento" />}
              </div>
            )}
          </div>

          {descricao && !ehDoc && (
            <p className={`mt-2 text-sm text-brand-dark/85 whitespace-pre-line ${!expandido && longa ? "line-clamp-2" : ""}`}>
              {descricao}
            </p>
          )}
          {longa && !ehDoc && (
            <button onClick={() => setExpandido((v) => !v)} className="mt-1 text-sm font-semibold text-brand-light hover:underline">
              {expandido ? "ver menos" : "ver mais"}
            </button>
          )}


          {/* Situação */}
          {doc.status === "aprovado" && !ehDoc && !semStatus && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[0.8125rem]">
              <span className="inline-flex items-center gap-1.5 text-brand-dark/85">
                <span className="w-5 h-5 rounded-full bg-status-completo text-white flex items-center justify-center">
                  <CheckIcon className="w-3 h-3" />
                </span>
                Validado{doc.validado_por_nome ? <> por <strong>{doc.validado_por_nome}</strong></> : ""}
                {doc.validado_em && <> · {formatarDataHora(doc.validado_em)}</>}
              </span>
              {doc.arquivado && (
                <span className="rounded-full bg-black/5 px-2.5 py-0.5 text-xs font-semibold text-brand-dark/75">📁 Arquivado</span>
              )}
              {doc.na_galeria && (
                <span className="rounded-full px-2.5 py-0.5 text-xs font-semibold bg-sky-100 text-sky-800" title="Publicado na galeria pública">
                  🖼️ Na galeria
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

function idsEscolasDoc(d: Documento): string[] {
  const ids = new Set<string>();
  if (d.escola_id != null && d.escola_id !== "") ids.add(String(d.escola_id));
  for (const i of d.escolas_ids ?? []) ids.add(String(i));
  return Array.from(ids);
}

function correspondeBusca(doc: Documento, busca: string, nomesEscolas: Record<string, string> = {}) {
  const termo = normalizarTexto(busca.trim());
  if (!termo) return true;
  const campos = [
    doc.acao_evento,
    doc.acoes_pedagogicas?.nome,
    doc.subtipo,
    doc.descricao,
    doc.finalidade,
    doc.responsavel_nome,
    doc.escolas?.nome,
    ...idsEscolasDoc(doc).map((i) => nomesEscolas[i]),
    doc.tipos_documento?.nome,
    formatarData(doc.data_realizacao),
  ];
  return campos.some((campo) => normalizarTexto(campo).includes(termo));
}
