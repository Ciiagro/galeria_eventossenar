"use client";

import { TituloPagina } from "@/components/TituloPagina";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AcaoPedagogica, AcaoResumo, apiGet, EscolaParticipante, Municipio, ResumoDashboard, apiGetCache } from "@/lib/api";
import { usePerfil } from "@/lib/usePerfil";
import { AlertIcon, CheckIcon, ClipboardListIcon, FileTextIcon, FolderIcon, ImageIcon, MapPinIcon, SearchIcon, UploadCloudIcon, VideoIcon } from "@/components/icons";
import { IconeAcao } from "@/components/IconesAcoes";
import { AlcancePrograma } from "@/components/AlcancePrograma";
import { NumerosGerais } from "@/components/NumerosGerais";
import { BoasVindas } from "@/components/BoasVindas";
import { GaleriaRecente } from "@/components/GaleriaRecente";
import { Destaques } from "@/components/Destaques";
import { AtencaoProgresso } from "@/components/AtencaoProgresso";
import { PainelCoordenador } from "@/components/PainelCoordenador";
import MapaMunicipios from "@/components/MapaMunicipios";
import { Ciclo, useCiclos } from "@/lib/ciclos";

export default function HomePage() {
  const router = useRouter();
  const { perfil, carregando: carregandoPerfil } = usePerfil();
  const [municipios, setMunicipios] = useState<Municipio[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [municipioId, setMunicipioId] = useState("");
  const [resumo, setResumo] = useState<ResumoDashboard | null>(null);
  const [erroResumo, setErroResumo] = useState<string | null>(null);
  const [acoes, setAcoes] = useState<AcaoPedagogica[]>([]);
  // Padrão: ciclo ativo, todos os meses. ciclo null = ativo · "" = todos os ciclos
  const { ciclos, ativo: cicloAtivo, carregando: carregandoCiclos } = useCiclos();
  const [filtros, setFiltros] = useState<FiltrosPainel>({ acao: "", ciclo: null, mes: "" });
  const cicloEfetivo = filtros.ciclo ?? cicloAtivo?.id ?? "";
  const [atualizandoResumo, setAtualizandoResumo] = useState(false);

  const ehAdmin = !carregandoPerfil && perfil?.role === "admin";

  useEffect(() => {
    if (!ehAdmin) return;
    apiGetCache("/api/acoes-pedagogicas", 30_000).then(setAcoes).catch(() => setAcoes([]));
  }, [ehAdmin]);

  useEffect(() => {
    if (!ehAdmin || carregandoCiclos) return;
    let cancelado = false;
    setAtualizandoResumo(true);
    const params = new URLSearchParams();
    if (filtros.acao) params.set("acao_id", filtros.acao);
    if (cicloEfetivo) params.set("ciclo_id", cicloEfetivo);
    if (filtros.mes) params.set("mes", filtros.mes);
    const query = params.toString();
    const chaveCache = `resumo:${query}`;
    // mostra na hora o último resumo visto (se houver) e atualiza em segundo plano
    try {
      const guardado = sessionStorage.getItem(chaveCache);
      if (guardado) { setResumo(JSON.parse(guardado)); setErroResumo(null); }
    } catch { /* sem cache, segue normal */ }
    apiGet(query ? `/api/resumo?${query}` : "/api/resumo")
      .then((dados) => {
        if (cancelado) return;
        setResumo(dados);
        setErroResumo(null);
        try { sessionStorage.setItem(chaveCache, JSON.stringify(dados)); } catch { /* cheio: ignora */ }
      })
      .catch((e) => { if (!cancelado) setErroResumo(e.message); })
      .finally(() => { if (!cancelado) setAtualizandoResumo(false); });
    return () => { cancelado = true; };
  }, [ehAdmin, filtros, cicloEfetivo, carregandoCiclos]);

  useEffect(() => {
    // o painel do administrador não usa essa lista (vem no resumo): só carrega para os outros perfis
    if (carregandoPerfil || perfil?.role === "admin") return;
    // quem será redirecionado (coordenador aguardando liberação, apoiador de relatórios) não usa esta lista
    if ((perfil?.role === "municipio" && !perfil.municipio_id) || perfil?.role === "apoiador_relatorios") return;
    apiGet("/api/municipios")
      .then((lista: Municipio[]) => {
        setMunicipios(lista);
        setMunicipioId((atual) => atual || String(lista[0]?.id ?? ""));
      })
      .catch((e) => setErro(e.message));
  }, [carregandoPerfil, perfil?.role]);

  // Coordenador recém-cadastrado (ainda sem município liberado) começa pela ficha de adesão
  const aguardandoAdesao = !carregandoPerfil && perfil?.role === "municipio" && !perfil.municipio_id;
  useEffect(() => {
    if (aguardandoAdesao) router.replace("/adesao/ficha");
  }, [aguardandoAdesao, router]);

  // Coordenador já liberado: a página dele é Relatórios/Ações (sem passar pelo Início)
  const ehCoordLiberado = !carregandoPerfil && perfil?.role === "municipio" && Boolean(perfil.municipio_id);

  // Apoiador de Relatórios só analisa os documentos (não envia): a página dele é a Análise
  const ehApoioRelatorios = !carregandoPerfil && perfil?.role === "apoiador_relatorios";
  useEffect(() => {
    if (ehApoioRelatorios) router.replace("/analise");
  }, [ehApoioRelatorios, router]);

  // Apoiador de Visitas: a página dele é Relatórios/Ações do município que atende (sem passar pelo Início)
  const municipioApoioVisitas = !carregandoPerfil && perfil?.role === "apoiador_visitas" ? perfil.municipio_ids?.[0] : undefined;
  useEffect(() => {
    if (municipioApoioVisitas) router.replace(`/municipios/${municipioApoioVisitas}`);
  }, [municipioApoioVisitas, router]);

  function irParaEnvio(e: React.FormEvent) {
    e.preventDefault();
    if (municipioId) router.push(`/municipios/${municipioId}/novo-documento`);
  }

  if (carregandoPerfil || aguardandoAdesao || ehApoioRelatorios || municipioApoioVisitas) return null;
  if (ehCoordLiberado && perfil?.municipio_id) return <PainelCoordenador nome={perfil.nome} municipioId={perfil.municipio_id} />;

  if (perfil?.role === "admin") {
    if (erroResumo) {
      return <div className="p-8 text-sm text-status-pendente">Não foi possível carregar o painel: {erroResumo}</div>;
    }
    if (!resumo) return <div className="p-8 text-sm text-brand-dark/75">Carregando painel...</div>;
    return (
      <Dashboard
        resumo={resumo}
        acoes={acoes}
        ciclos={ciclos}
        cicloEfetivo={cicloEfetivo}
        filtros={filtros}
        onFiltrosChange={setFiltros}
        atualizando={atualizandoResumo}
      />
    );
  }

  return (
    <div className="p-8">
      <TituloPagina
        className="mb-6"
        descricao={
          perfil?.role === "apoiador_visitas"
            ? "Escolha o município que você visitou para enviar o relatório, as imagens e os vídeos das suas visitas."
            : perfil?.role === "apoiador_relatorios"
              ? "Envie relatórios ou, na Análise de documentos, confira o que foi enviado antes da validação do administrador."
              : "Selecione o seu município para enviar as imagens, vídeos e relatórios das ações pedagógicas realizadas."
        }
      >Projeto Valores Humanos</TituloPagina>

      {perfil?.role === "apoiador_relatorios" && (
        <Link
          href="/analise"
          className="mb-5 flex max-w-xl items-center gap-3 rounded-xl border border-[#2F9E62]/30 bg-[#E3F4EA] p-4 text-[#17613B] shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#2F9E62] text-white">
            <CheckIcon className="h-5 w-5" />
          </span>
          <span>
            <span className="block font-bold">Análise de documentos</span>
            <span className="block text-xs">Veja os envios pendentes e escreva suas observações para o administrador.</span>
          </span>
        </Link>
      )}

      <form
        onSubmit={irParaEnvio}
        className="bg-white rounded-xl border border-black/5 shadow-sm p-6 max-w-xl flex flex-col gap-4"
      >
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-brand-light/10 text-brand-light flex items-center justify-center shrink-0">
            <UploadCloudIcon className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-medium text-brand-dark">Enviar Relatórios/Ações pedagógicas</h2>
            <p className="text-xs text-brand-dark/80">Escolha o município e siga para o envio.</p>
          </div>
        </div>

        {erro && (
          <div className="rounded-md bg-status-pendente/10 text-status-pendente px-4 py-2 text-sm">
            Não foi possível carregar os municípios: {erro}
          </div>
        )}

        <div>
          <label className="block text-sm font-medium mb-1.5 text-brand-dark/90">Município</label>
          <select
            value={municipioId}
            onChange={(e) => setMunicipioId(e.target.value)}
            className="w-full border border-black/10 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-light/30 focus:border-brand-light"
          >
            {!municipios && <option value="">Carregando...</option>}
            {municipios?.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nome}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <button
            type="submit"
            disabled={!municipioId}
            className="flex-1 px-5 py-2.5 rounded-lg bg-brand text-white text-sm font-medium hover:bg-brand-dark transition-colors disabled:opacity-50"
          >
            Enviar Relatórios/Ações
          </button>
          <Link
            href={municipioId ? `/municipios/${municipioId}` : "#"}
            aria-disabled={!municipioId}
            className={`flex-1 text-center px-5 py-2.5 rounded-lg border border-brand-light/30 text-brand-light text-sm font-medium hover:bg-brand-light/5 transition-colors ${
              !municipioId ? "pointer-events-none opacity-50" : ""
            }`}
          >
            Ver o que foi enviado
          </Link>
        </div>
      </form>
    </div>
  );
}

type FiltrosPainel = { acao: string; ciclo: string | null; mes: string };

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

type DashboardProps = {
  resumo: ResumoDashboard;
  acoes: AcaoPedagogica[];
  ciclos: Ciclo[];
  cicloEfetivo: string;
  filtros: FiltrosPainel;
  onFiltrosChange: (filtros: FiltrosPainel) => void;
  atualizando: boolean;
};

function Dashboard({ resumo, acoes, ciclos, cicloEfetivo, filtros, onFiltrosChange, atualizando }: DashboardProps) {
  const router = useRouter();
  const [municipioSelecionado, setMunicipioSelecionado] = useState("");
  // pendências reais de validação (relatórios + ações da edição ativa): mesmo número em todo o painel
  const [pendValidacao, setPendValidacao] = useState<number | null>(null);
  useEffect(() => {
    let montado = true;
    apiGet("/api/admin/pendentes-validacao")
      .then((r) => { if (montado && r && typeof r.relatorios === "number") setPendValidacao(r.relatorios + (r.acoes ?? 0)); })
      .catch(() => null);
    return () => { montado = false; };
  }, []);
  // lista "Município por município": busca, filtro de situação e página (para quando houver 80+ municípios)
  const [buscaMun, setBuscaMun] = useState("");
  const [sitMun, setSitMun] = useState<"" | "pend" | "escolas" | "ok">("");
  const [paginaMun, setPaginaMun] = useState(1);
  const POR_PAGINA_MUN = 10;
  const cicloAtual = ciclos.find((c) => c.id === cicloEfetivo);
  const filtrosNaUrl = cicloEfetivo ? `?ciclo=${cicloEfetivo}${filtros.mes ? `&mes=${filtros.mes}` : ""}` : "?ciclo=todos";
  const descricaoPeriodo = cicloEfetivo
    ? `${cicloAtual?.nome ?? "Edição"}${filtros.mes ? ` · ${MESES[Number(filtros.mes) - 1]}` : ""}`
    : "Todas as edições";
  const filtrosPadrao = !filtros.acao && filtros.ciclo === null && !filtros.mes;
  const municipios = useMemo(
    () => resumo.municipios.filter((municipio) =>
      !municipioSelecionado || String(municipio.id) === municipioSelecionado
    ),
    [municipioSelecionado, resumo.municipios]
  );
  const municipiosComEnvio = useMemo(
    () => resumo.municipios
      .filter((municipio) => (municipio.total_documentos ?? 0) > 0 || String(municipio.id) === municipioSelecionado)
      .sort((a, b) => a.nome.localeCompare(b.nome)),
    [municipioSelecionado, resumo.municipios]
  );
  const escolasFiltradas = useMemo(() => {
    const ids = new Set(municipios.map((municipio) => String(municipio.id)));
    return (resumo.escolas_participantes_lista ?? []).filter((escola) => ids.has(String(escola.municipio_id)));
  }, [municipios, resumo.escolas_participantes_lista]);
  // "Documentos" (PDF: relatórios, ficha de frequência, portfólio) não é ação pedagógica: fica de fora do ranking das ações
  const soAcoesPedagogicas = useMemo(
    () => (resumo.por_acao ?? []).filter((a) => a.nome.trim().toLowerCase() !== "documentos"),
    [resumo.por_acao]
  );
  const indicadores = useMemo(() => ({
    municipios_total: municipios.length,
    municipios_participantes: municipios.filter((municipio) => (municipio.total_documentos ?? 0) > 0).length,
    escolas_total: municipios.reduce((total, municipio) => total + municipio.escolas_total, 0),
    escolas_participantes: municipios.reduce((total, municipio) => total + municipio.escolas_participantes, 0),
    documentos_total: municipios.reduce((total, municipio) => total + (municipio.total_documentos ?? 0), 0),
    documentos_aprovados: municipios.reduce((total, municipio) => total + (municipio.aprovados ?? 0), 0),
    documentos_pendentes: municipios.reduce((total, municipio) => total + (municipio.pendentes ?? 0), 0),
    documentos_rejeitados: municipios.reduce((total, municipio) => total + municipio.rejeitados, 0),
  }), [municipios]);
  const percentualParticipacao = indicadores.municipios_total
    ? Math.round((indicadores.municipios_participantes / indicadores.municipios_total) * 100)
    : 0;
  const percentualEscolas = indicadores.escolas_total
    ? Math.round((indicadores.escolas_participantes / indicadores.escolas_total) * 100)
    : 0;
  const percentualDocumentosAprovados = indicadores.documentos_total
    ? Math.round((indicadores.documentos_aprovados / indicadores.documentos_total) * 100)
    : 0;
  const rankingMunicipios = municipios
    .filter((municipio) => (municipio.total_documentos ?? 0) > 0)
    .sort((a, b) => (b.total_documentos ?? 0) - (a.total_documentos ?? 0));
  const rankingTipos = useMemo(() => {
    if (!municipioSelecionado) return resumo.ranking_tipos;
    const soma: Record<string, number> = {};
    municipios.forEach((municipio) => {
      Object.entries(resumo.tipos_por_municipio?.[String(municipio.id)] ?? {}).forEach(([nome, total]) => {
        soma[nome] = (soma[nome] ?? 0) + total;
      });
    });
    return Object.entries(soma).map(([nome, total]) => ({ nome, total })).sort((a, b) => b.total - a.total);
  }, [municipioSelecionado, municipios, resumo.ranking_tipos, resumo.tipos_por_municipio]);
  const totalTipos = rankingTipos.reduce((total, tipo) => total + tipo.total, 0);

  return (
    <div className="p-5 sm:p-8 max-w-[112.5rem]">
      <TituloPagina
        className="mb-4"
        descricao={<>Projeto Valores Humanos · {descricaoPeriodo}</>}
        acao={
          <Link
            href="/admin/pendencias"
            className="inline-flex items-center gap-2 rounded-xl bg-[var(--tab-cor,#8E5BB5)] px-4 py-2.5 text-sm font-bold text-white shadow-md transition hover:-translate-y-0.5 hover:brightness-90"
          >
            Validar documentos
            {(pendValidacao ?? indicadores.documentos_pendentes) > 0 && (
              <span className="rounded-full bg-[#E5231B] px-2.5 py-0.5 text-xs font-bold text-white">{pendValidacao ?? indicadores.documentos_pendentes}</span>
            )}
            <span aria-hidden>→</span>
          </Link>
        }
      >Painel geral</TituloPagina>

      <BoasVindas pendentes={indicadores.documentos_pendentes} />

      <NumerosGerais />

      <p className="mb-1.5 px-1 text-xs font-semibold text-brand-dark/65">Os filtros valem para o mapa e para as ações pedagógicas.</p>
      <section className="mb-4 rounded-2xl bg-white/80 px-4 py-3 shadow-sm ring-1 ring-black/5 sm:px-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1fr_1.3fr_auto] gap-3 items-end">
          <CampoFiltro rotulo="Mês" id="mes-dashboard" icone={<><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M8 3v4M16 3v4M3 10h18" /></svg></>}>
            <select id="mes-dashboard" value={filtros.mes} onChange={(e) => onFiltrosChange({ ...filtros, mes: e.target.value })} className={`${CLASSE_SELECT} disabled:bg-black/[0.03] disabled:text-brand-dark/50`}>
              <option value="">Todos os meses</option>
              {MESES.map((mes, i) => <option key={mes} value={String(i + 1)}>{mes}</option>)}
            </select>
          </CampoFiltro>
          <CampoFiltro rotulo="Município" id="municipio-dashboard" icone={<><svg viewBox="0 0 24 24" fill="currentColor" className="h-5 w-5" aria-hidden><path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" /></svg></>}>
            <select id="municipio-dashboard" value={municipioSelecionado} onChange={(e) => setMunicipioSelecionado(e.target.value)} className={CLASSE_SELECT}>
              <option value="">Todos os municípios</option>
              {municipiosComEnvio.map((municipio) => <option key={municipio.id} value={municipio.id}>{municipio.nome}</option>)}
            </select>
          </CampoFiltro>
          <div className="flex items-center gap-3 h-[42px]">
            {(!filtrosPadrao || municipioSelecionado) && (
              <button
                onClick={() => { onFiltrosChange({ acao: "", ciclo: null, mes: "" }); setMunicipioSelecionado(""); }}
                className="text-sm font-medium text-brand-light hover:underline whitespace-nowrap"
              >
                Limpar filtros
              </button>
            )}
            {atualizando && <span className="text-xs text-brand-dark/70 whitespace-nowrap">Atualizando...</span>}
          </div>
        </div>
      </section>

      <div className="mb-4 rounded-3xl bg-[#E8F5EC] p-3 ring-1 ring-black/5">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_1.5fr]">
      <AlcancePrograma municipios={municipios} />
      <MapaMunicipios municipios={municipios} escolas={escolasFiltradas} />
      </div>
      </div>

<div className="mb-4 rounded-3xl p-3 ring-1 ring-black/5 [&>section]:mb-0" style={{ background: "#FBE9F1" }}>
      <AcoesPedagogicasDoCiclo
        acoes={soAcoesPedagogicas}
        semAcao={resumo.sem_acao ?? 0}
        selecionada={filtros.acao}
        onSelecionar={(acao) => { if (acao) router.push(`/admin/acoes-pedagogicas?acao=${acao}`); }}
      />
      </div>

      <Destaques municipios={municipios} escolas={escolasFiltradas} acoes={soAcoesPedagogicas} />

      <GaleriaRecente nomeMunicipio={(id) => String(municipios.find((m) => String(m.id) === String(id))?.nome ?? "")} />

      <div className="mb-4 rounded-3xl p-3 ring-1 ring-black/5 [&>section]:mb-0" style={{ background: "#EFE9F8" }}>
      <AtencaoProgresso pendentes={indicadores.documentos_pendentes} parte="andamento" />
      </div>

      <div className="mb-4 rounded-3xl p-3 ring-1 ring-black/5 [&>section]:mb-0" style={{ background: "#FFEFE0" }}>
      <AtencaoProgresso pendentes={indicadores.documentos_pendentes} parte="atencao" />
      </div>

    </div>
  );
}

function AcoesPedagogicasDoCiclo({
  acoes,
  semAcao,
  selecionada,
  onSelecionar,
}: {
  acoes: AcaoResumo[];
  semAcao: number;
  selecionada: string;
  onSelecionar: (id: string) => void;
}) {
  if (!acoes.length) return null;
  const total = acoes.reduce((soma, a) => soma + a.total, 0) + semAcao;
  // só as que tiveram envio (e a escolhida, mesmo vazia), da maior para a menor
  const comEnvio = acoes.filter((a) => a.total > 0 || a.id === selecionada).sort((x, y) => y.total - x.total);
  const semEnvio = acoes.filter((a) => a.total === 0 && a.id !== selecionada);
  const escolhida = acoes.find((a) => a.id === selecionada);
  return (
    <section className="mb-5 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#12A04A] text-white shadow-sm"><svg viewBox="0 0 24 24" fill="currentColor" className="h-5 w-5" aria-hidden><path d="m12 2.5 2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z" /></svg></span>
          <div>
            <h2 className="text-lg font-extrabold text-[#0A6B36]">Ações pedagógicas</h2>
            <p className="text-xs text-brand-dark/65">Imagens e vídeos enviados. Clique em uma ação para ver os envios dela.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {escolhida && (
            <button type="button" onClick={() => onSelecionar("")} className="rounded-full bg-[#FFF1CC] px-3 py-1.5 text-xs font-bold text-[#7A5200] hover:brightness-95">
              Filtrando: {escolhida.nome} ✕
            </button>
          )}
          <span className="inline-flex items-center gap-2 rounded-xl bg-[#DDF3E4] px-4 py-2 text-sm font-bold text-[#17613B]">{total.toLocaleString("pt-BR")} {total === 1 ? "envio" : "envios"}</span>
        </div>
      </div>
      {comEnvio.length === 0 ? (
        <p className="rounded-xl bg-black/[0.03] px-4 py-3 text-sm text-brand-dark/70">Nenhuma ação pedagógica enviada ainda neste filtro.</p>
      ) : (
        <>
          {(() => {
            const cartao = (acao: AcaoResumo, destaque: number) => {
              const marcada = selecionada === acao.id;
              const pct = total ? Math.round((acao.total / total) * 100) : 0;
              const grande = destaque > 0;
              return (
                <button
                  type="button"
                  aria-pressed={marcada}
                  onClick={() => onSelecionar(marcada ? "" : acao.id)}
                  className={`relative h-full w-full rounded-xl border text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/40 ${grande ? "p-4" : "p-3"} ${
                    marcada ? "border-[#12A04A] bg-[#E8F7EE] ring-2 ring-[#12A04A]/40 shadow-md" : "border-black/5 bg-white shadow-sm hover:-translate-y-0.5 hover:shadow-md"
                  }`}
                >
                  {grande && (
                    <span className="absolute right-3 top-3 flex h-7 w-7 items-center justify-center rounded-full text-sm font-extrabold text-white shadow-sm" style={{ background: destaque === 1 ? "#D99A00" : destaque === 2 ? "#8A94A0" : "#B0703A" }}>{destaque}º</span>
                  )}
                  <div className="flex items-center gap-2.5 pr-8">
                    <IconeAcao nome={acao.nome} />
                    <p className={`${grande ? "text-base" : "text-sm"} font-semibold leading-snug text-brand-dark`}>{acao.nome}</p>
                  </div>
                  <p className="mt-2 flex items-baseline gap-2">
                    <span className={`${grande ? "text-4xl" : "text-2xl"} font-extrabold leading-tight text-brand-dark`}>{acao.total.toLocaleString("pt-BR")}</span>
                    <span className="text-xs font-bold text-brand-dark/60">{pct}% dos envios</span>
                  </p>
                  {grande && <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-black/[0.07]"><span className="block h-full rounded-full bg-[#12A04A]" style={{ width: `${pct}%` }} /></span>}
                </button>
              );
            };
            return (
              <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {comEnvio.map((acao) => <li key={acao.id}>{cartao(acao, 0)}</li>)}
              </ul>
            );
          })()}
        </>
      )}
      {semEnvio.length > 0 && (
        <p className="mt-3 text-xs text-brand-dark/70">
          <span className="font-bold">Sem envio ainda:</span>{" "}
          {semEnvio.map((a, i) => (
            <span key={a.id}>
              <button type="button" onClick={() => onSelecionar(a.id)} className="hover:underline">{a.nome}</button>
              {i < semEnvio.length - 1 ? " · " : ""}
            </span>
          ))}
        </p>
      )}
      {semAcao > 0 && (
        <p className="mt-2 text-xs text-brand-dark/75">
          {semAcao} {semAcao === 1 ? "documento" : "documentos"} sem ação pedagógica (enviados antes desta etapa).
        </p>
      )}
    </section>
  );
}

// Documentos em PDF (não são ações pedagógicas): relatórios, ficha de frequência e portfólio
function DocumentosDoCiclo({ documentos }: { documentos: { nome: string; total: number; aprovados?: number }[] }) {
  if (!documentos.length) return null;
  const total = documentos.reduce((soma, d) => soma + d.total, 0);
  return (
    <section className="mb-6 rounded-3xl bg-white p-4 shadow-md ring-1 ring-black/5 sm:p-6">
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#12A04A] text-white shadow-sm"><FileTextIcon className="h-6 w-6" /></span>
          <div>
            <h2 className="text-xl font-extrabold text-[#0A6B36]">Documentos</h2>
            <p className="text-sm text-brand-dark/70">Relatórios, fichas de frequência e portfólios enviados em PDF.</p>
          </div>
        </div>
        <span className="inline-flex items-center gap-2 self-start rounded-xl bg-[#DDF3E4] px-4 py-2 text-sm font-bold text-[#17613B] sm:self-auto"><FileTextIcon className="h-4 w-4" />{total.toLocaleString("pt-BR")} {total === 1 ? "documento" : "documentos"}</span>
      </div>
      <ul className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        {documentos.map((d) => (
          <li key={d.nome} className="rounded-2xl border border-black/5 bg-white p-4 shadow-md shadow-black/5">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600"><FileTextIcon className="h-5 w-5" /></span>
              <p className="text-sm font-semibold text-brand-dark leading-snug">{d.nome}</p>
            </div>
            <p className="mt-2 text-3xl font-extrabold leading-tight text-brand-dark">{d.total.toLocaleString("pt-BR")}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function MetricCard({ label, value, detail, tone }: { label: string; value: number; detail: string; tone: "green" | "blue" | "amber" | "red" }) {
  const styles = { green: "bg-brand-light/10 text-brand-light", blue: "bg-sky-100 text-sky-700", amber: "bg-amber-100 text-amber-700", red: "bg-red-100 text-red-700" };
  const Icon = tone === "green" ? CheckIcon : tone === "blue" ? MapPinIcon : tone === "amber" ? FileTextIcon : AlertIcon;
  return <div className="rounded-2xl bg-white p-4 shadow-md ring-1 ring-black/5 sm:p-5"><div className={`mb-4 flex h-11 w-11 items-center justify-center rounded-full ${styles[tone]}`}><Icon className="w-5 h-5" /></div><p className="text-xs text-brand-dark/80 leading-snug">{label}</p><p className="text-2xl sm:text-3xl font-semibold text-brand-dark mt-1">{value.toLocaleString("pt-BR")}</p><p className="text-xs text-brand-dark/70 mt-1">{detail}</p></div>;
}

function iconeDoTipo(nome: string) {
  const n = nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (n.includes("foto") || n.includes("imagem")) return ImageIcon;
  if (n.includes("video")) return VideoIcon;
  if (n.includes("presenca") || n.includes("ficha") || n.includes("lista")) return ClipboardListIcon;
  if (n.includes("pdf") || n.includes("relatorio") || n.includes("ata") || n.includes("document")) return FileTextIcon;
  return FolderIcon;
}

function TabelaEscolas({ escolas }: { escolas: EscolaParticipante[] }) {
  const [busca, setBusca] = useState("");
  const [pagina, setPagina] = useState(1);
  const [soSemLocalizacao, setSoSemLocalizacao] = useState(false);
  const POR_PAGINA = 20;
  const semLocalizacao = escolas.filter((e) => e.latitude == null || e.longitude == null).length;
  const lista = useMemo(() => {
    const normalizar = (texto: string) => texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const termo = normalizar(busca.trim());
    return escolas
      .filter((escola) => !soSemLocalizacao || escola.latitude == null || escola.longitude == null)
      .filter((escola) =>
        !termo ||
        normalizar(escola.nome).includes(termo) ||
        normalizar(escola.municipio_nome ?? "").includes(termo) ||
        escola.programas.some((programa) => normalizar(programa).includes(termo))
      )
      .sort((a, b) => b.documentos - a.documentos || a.nome.localeCompare(b.nome));
  }, [busca, escolas, soSemLocalizacao]);
  const totalPaginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
  const paginaAtual = Math.min(pagina, totalPaginas);
  const inicio = (paginaAtual - 1) * POR_PAGINA;

  return (
    <section className="bg-white rounded-xl border border-black/5 shadow-sm overflow-hidden mb-5">
      <div className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="font-semibold text-brand-dark">Escolas participantes</h2>
          <p className="text-xs text-brand-dark/75 mt-1">
            {lista.length.toLocaleString("pt-BR")} escolas com documentos enviados
            {semLocalizacao > 0 && (
              <button
                onClick={() => { setSoSemLocalizacao((v) => !v); setPagina(1); }}
                className={`ml-2 rounded-full px-2 py-0.5 font-semibold ${soSemLocalizacao ? "bg-status-pendente text-white" : "bg-status-pendente/10 text-status-pendente hover:bg-status-pendente/20"}`}
                title="Mostrar só as escolas sem latitude/longitude"
              >
                {semLocalizacao} sem georreferência{soSemLocalizacao ? " ✕" : ""}
              </button>
            )}
          </p>
        </div>
        <div className="relative w-full sm:w-72">
          <SearchIcon className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-brand-dark/65" />
          <input
            value={busca}
            onChange={(e) => { setBusca(e.target.value); setPagina(1); }}
            placeholder="Buscar escola, município ou ação pedagógica..."
            className="w-full border border-black/10 rounded-lg pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-light/30"
          />
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm min-w-[680px]">
          <thead className="bg-brand-light/[0.05] text-xs text-brand-dark/80 uppercase tracking-wide">
            <tr>
              <th className="text-left font-medium px-5 py-3">Escola</th>
              <th className="text-left font-medium px-3 py-3">Município</th>
              <th className="text-left font-medium px-3 py-3">Ações pedagógicas</th>
              <th className="text-right font-medium px-5 py-3">Documentos</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black/5">
            {lista.slice(inicio, inicio + POR_PAGINA).map((escola) => (
              <tr
                key={escola.id}
                className="hover:bg-brand-light/[0.03] cursor-pointer"
                onClick={() => (window.location.href = `/municipios/${escola.municipio_id}`)}
              >
                <td className="px-5 py-3">
                  <span className="font-medium text-brand-dark">{escola.nome}</span>
                  <Coordenadas latitude={escola.latitude} longitude={escola.longitude} />
                </td>
                <td className="px-3 py-3 text-brand-dark/85">{escola.municipio_nome ?? "—"}</td>
                <td className="px-3 py-3">
                  <div className="flex flex-wrap gap-1">
                    {escola.programas.map((acao) => (
                      <span
                        key={acao}
                        className={`text-xs px-2 py-0.5 rounded-full ${acao.startsWith("Sem ") ? "bg-black/5 text-brand-dark/75" : "bg-brand-light/10 text-brand-light"}`}
                      >
                        {acao}
                      </span>
                    ))}
                  </div>
                </td>
                <td className="px-5 py-3 text-right text-brand-dark/85">{escola.documentos}</td>
              </tr>
            ))}
            {!lista.length && (
              <tr><td colSpan={4} className="px-5 py-6 text-center text-sm text-brand-dark/75">Nenhuma escola encontrada.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      {lista.length > POR_PAGINA && (
        <div className="px-5 py-3 flex items-center justify-between gap-3 border-t border-black/5 text-sm">
          <span className="text-xs text-brand-dark/75">
            {(inicio + 1).toLocaleString("pt-BR")}–{Math.min(inicio + POR_PAGINA, lista.length).toLocaleString("pt-BR")} de {lista.length.toLocaleString("pt-BR")}
          </span>
          <div className="flex items-center gap-2">
            <button onClick={() => setPagina(paginaAtual - 1)} disabled={paginaAtual === 1} className="px-3 py-1.5 rounded-lg border border-black/10 text-brand-dark disabled:opacity-40 hover:bg-brand-light/5">‹ Anterior</button>
            <span className="text-xs text-brand-dark/80">Página {paginaAtual} de {totalPaginas}</span>
            <button onClick={() => setPagina(paginaAtual + 1)} disabled={paginaAtual === totalPaginas} className="px-3 py-1.5 rounded-lg border border-black/10 text-brand-dark disabled:opacity-40 hover:bg-brand-light/5">Próxima ›</button>
          </div>
        </div>
      )}
    </section>
  );
}

const CLASSE_SELECT =
  "w-full h-[42px] border border-black/10 rounded-lg bg-white px-3 text-sm font-medium text-brand-dark focus:outline-none focus:ring-2 focus:ring-brand-light/30";

function CampoFiltro({ rotulo, id, dica, icone, children }: { rotulo: string; id: string; dica?: string; icone?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 flex items-center gap-2 text-sm font-bold text-[#0A6B36]" title={dica}>
        {icone}
        {rotulo}
      </label>
      {children}
    </div>
  );
}

function Coordenadas({ latitude, longitude }: { latitude: number | null; longitude: number | null }) {
  if (latitude == null || longitude == null) {
    return (
      <span className="mt-0.5 flex items-center gap-1 text-xs font-medium text-status-pendente">
        ⚠️ Sem georreferência (latitude/longitude não cadastradas)
      </span>
    );
  }
  return (
    <a
      href={`https://www.google.com/maps?q=${latitude},${longitude}`}
      target="_blank"
      rel="noreferrer"
      onClick={(e) => e.stopPropagation()}
      className="mt-0.5 inline-flex items-center gap-1 text-xs text-brand-dark/75 hover:text-brand-light hover:underline"
      title="Ver no Google Maps"
    >
      📍 Lat {latitude.toFixed(6)} · Long {longitude.toFixed(6)}
    </a>
  );
}
