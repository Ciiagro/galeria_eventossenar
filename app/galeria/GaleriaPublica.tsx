"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { apiGet, apiGetCache, apiPost, esquecerCacheApiPor, DocumentoGaleria, EscolaParticipanteGaleria } from "@/lib/api";
import MapaCearaGaleria, { COR_PARTICIPANTE } from "@/components/MapaCearaGaleria";
import PreviewLink from "@/components/PreviewLink";
import { normalizarLink } from "@/lib/linkIncorporavel";
import { urlsMiniatura } from "@/lib/miniatura";
import { useFiltroCiclo } from "@/lib/ciclos";
import { FundoFestivo, LogoValores } from "@/components/Sol";
import CabecalhoPublico from "@/components/CabecalhoPublico";
import { VALORES } from "@/lib/valoresProjeto";
import { corDaAcao, IconeAcao, SimboloAcao } from "@/components/IconesAcoes";
import { BookOpenIcon, BuildingIcon, ImageIcon, UserIcon } from "@/components/icons";

type Ordem = "recentes" | "antigas";
type MunicipioGaleria = { id: number; nome: string; publicacoes: number };
type Resumo = { escolas_com_acoes?: number; infantil_3?: number; infantil_4?: number; infantil_5?: number; total_escolas_ceara?: number | null; municipios: number; escolas: number; professores?: number; alunos?: number; coordenadores?: number; por_municipio?: Record<string, { professores: number; alunos: number; coordenadores?: number; escolas?: number; nome?: string }>; publicacoes: number; visualizacoes: number };

// Ordem em que as ações aparecem na vitrine (a da apresentação do projeto); as demais vêm depois
const ORDEM_ACOES = ["acolh", "meditac", "civico", "circulo", "conto", "pratica", "cultura", "familia", "refeic", "aniversari"];
// ATENÇÃO: frases PROVISÓRIAS para os cartões. A equipe do projeto precisa revisar cada uma.
const DESCRICAO_ACAO: [string, string][] = [
  ["acolh", "Receber cada criança com carinho, começando o dia com afeto e presença."],
  ["meditac", "Um momento de silêncio e atenção para acalmar a mente e o corpo."],
  ["civico", "Vivenciar o respeito à pátria, aos símbolos e à convivência em comunidade."],
  ["circulo", "Crianças e professor em roda, compartilhando gestos de amor e cuidado."],
  ["conto", "Histórias que ensinam e despertam os valores humanos."],
  ["pratica", "Atividades em grupo que ensinam a cooperar e a partilhar."],
  ["cultura", "Cuidar da natureza e valorizar a cultura no dia a dia da escola."],
  ["familia", "A família participa e fortalece, junto com a escola, a formação das crianças."],
  ["refeic", "Partilhar a refeição com gratidão, respeito e boas maneiras."],
  ["aniversari", "Celebrar cada criança, valorizando a alegria de estar juntos."],
];
const ordemDaAcao = (nome: string) => {
  const n = normalizar(nome);
  const i = ORDEM_ACOES.findIndex((chave) => n.includes(chave));
  return i === -1 ? ORDEM_ACOES.length : i;
};
const descricaoDaAcao = (nome: string) => {
  const n = normalizar(nome);
  return DESCRICAO_ACAO.find(([chave]) => n.includes(chave))?.[1] ?? "Registros desta ação pedagógica.";
};

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

export default function GaleriaPublica() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const municipioId = searchParams.get("municipio_id") ?? "";

  // dados
  const [municipios, setMunicipios] = useState<MunicipioGaleria[]>([]);
  const [escolasMapa, setEscolasMapa] = useState<EscolaParticipanteGaleria[]>([]);
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [verTodasAsAcoes, setVerTodasAsAcoes] = useState(false);
  const [documentos, setDocumentos] = useState<DocumentoGaleria[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  // ciclo (cada ano é um ciclo): abre no ativo; "" = todos
  const { ciclos, cicloId, setCicloId, ehPadrao: cicloPadrao, carregando: carregandoCiclos } = useFiltroCiclo(true);
  // Ciclo padrão = "ativo" (o servidor resolve): a galeria começa a carregar já, sem esperar a lista de ciclos
  const parametroCiclo = cicloPadrao ? "ciclo_id=ativo" : cicloId ? `ciclo_id=${cicloId}` : "";

  // filtros
  const [categoria, setCategoria] = useState("");
  const [periodo, setPeriodo] = useState(""); // "AAAA-MM"
  const [acaoPed, setAcaoPed] = useState("");
  const [escola, setEscola] = useState("");
  const [busca, setBusca] = useState("");
  const [ordem, setOrdem] = useState<Ordem>("recentes");

  // interação
  const [destaqueId, setDestaqueId] = useState<number | null>(null);
  const [zoomMapaId, setZoomMapaId] = useState<number | null>(null); // município escolhido (fica em foco no mapa)
  const [aberto, setAberto] = useState<DocumentoGaleria | null>(null);
  const [verDetalhes, setVerDetalhes] = useState(false);
  const [buscaDetalhes, setBuscaDetalhes] = useState(""); // lista dos municípios participantes
  const [escolaAberta, setEscolaAberta] = useState<string | null>(null);
  const [buscaEscola, setBuscaEscola] = useState("");
  const [copiado, setCopiado] = useState<string | null>(null);
  const [buscaLista, setBuscaLista] = useState("");
  const [midia, setMidia] = useState<"" | "foto" | "video">("");
  const [visao, setVisao] = useState<"" | "municipio" | "escola">("");
  const [curtidos, setCurtidos] = useState<Set<string>>(new Set());
  const escolaPendente = useRef<string | null>(null);
  const listaRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const extra = parametroCiclo ? `&${parametroCiclo}` : "";
    // apiGetCache: voltar para a galeria (ou ir e voltar de "O projeto") não refaz os pedidos
    apiGetCache(`/api/galeria?municipios=1${extra}`).then(setMunicipios).catch(() => null);
    apiGetCache(`/api/galeria?mapa=1${extra}`).then(setEscolasMapa).catch(() => null);
    apiGetCache(`/api/galeria?resumo=1${extra}`).then(setResumo).catch(() => null);
  }, [parametroCiclo]);

  useEffect(() => {
    setDocumentos(null);
    setAcaoPed("");
    setEscola(escolaPendente.current ?? "");
    escolaPendente.current = null;
    const consulta = [municipioId ? `municipio_id=${municipioId}` : "", parametroCiclo].filter(Boolean).join("&");
    apiGetCache(`/api/galeria${consulta ? `?${consulta}` : ""}`)
      .then((lista: DocumentoGaleria[]) => setDocumentos(lista))
      .catch((e) => setErro(e.message));
    // filtro em "Todos os municípios" também desfaz a seleção do mapa (cor amarela e totais)
    setDestaqueId(municipioId ? Number(municipioId) : null);
    setZoomMapaId(municipioId ? Number(municipioId) : null);
  }, [municipioId, parametroCiclo]);

  function mudarMunicipio(novoId: string) {
    router.replace(novoId ? `/galeria?municipio_id=${novoId}` : "/galeria", { scroll: false });
  }
  const [resetMapa, setResetMapa] = useState(0); // pede ao mapa para voltar à visão geral
  function voltarAoCeara() {
    setResetMapa((n) => n + 1);
    mudarMunicipio("");
    setDestaqueId(null);
    setZoomMapaId(null);
  }
  function irParaLista() {
    setTimeout(() => listaRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 350);
  }

  const nomeMunicipio = useMemo(() => {
    const mapa = new Map(municipios.map((m) => [m.id, m.nome]));
    return (id?: number | null) => (id != null ? mapa.get(Number(id)) ?? "" : "");
  }, [municipios]);

  const municipiosParticipantes = useMemo(() => {
    const ids = new Set<number>(municipios.map((m) => m.id));
    escolasMapa.forEach((e) => e.municipio_id && ids.add(e.municipio_id));
    return ids;
  }, [municipios, escolasMapa]);

  // ---------- filtros ----------
  const categorias = useMemo(
    () => Array.from(new Set((documentos ?? []).map((d) => rotuloTipo(d)))).sort(),
    [documentos]
  );
  const periodos = useMemo(
    () => Array.from(new Set((documentos ?? []).map((d) => (d.data_realizacao ?? "").slice(0, 7)).filter((p) => /^\d{4}-\d{2}$/.test(p)))).sort().reverse(),
    [documentos]
  );
  const acoesPedagogicas = useMemo(
    () => Array.from(new Set((documentos ?? []).map((d) => d.acoes_pedagogicas?.nome).filter(Boolean) as string[])).sort((a, b) => a.localeCompare(b)),
    [documentos]
  );

  const lista = useMemo(() => {
    const termo = normalizar(busca.trim());
    const filtrada = (documentos ?? []).filter(
      (d) =>
        (!categoria || rotuloTipo(d) === categoria) &&
        (!midia || (midia === "video") === ehVideo(d)) &&
        (!periodo || (d.data_realizacao ?? "").startsWith(periodo)) &&
        (!acaoPed || d.acoes_pedagogicas?.nome === acaoPed) &&
        (!escola || d.escolas?.nome === escola) &&
        (!termo || [d.acao_evento, d.acoes_pedagogicas?.nome, d.descricao, d.escolas?.nome, nomeMunicipio(d.municipio_id)].some((v) => normalizar(v).includes(termo)))
    );
    return [...filtrada].sort((a, b) => (ordem === "recentes" ? chaveData(b).localeCompare(chaveData(a)) : chaveData(a).localeCompare(chaveData(b))));
  }, [documentos, categoria, midia, periodo, acaoPed, escola, busca, ordem, nomeMunicipio]);

  // Escolas do programa no município escolhido, com quantas publicações cada uma tem na galeria
  const escolasDoMunicipio = useMemo(() => {
    if (!municipioId) return [];
    const total = new Map<string, number>();
    (documentos ?? []).forEach((d) => d.escolas?.nome && total.set(d.escolas.nome, (total.get(d.escolas.nome) ?? 0) + 1));
    return escolasMapa
      .filter((e) => String(e.municipio_id) === municipioId)
      .map((e) => ({ id: e.id, nome: e.nome, publicacoes: total.get(e.nome) ?? 0 }))
      .sort((a, b) => b.publicacoes - a.publicacoes || a.nome.localeCompare(b.nome, "pt-BR"));
  }, [municipioId, escolasMapa, documentos]);

  // Cartões por ação: respeitam os demais filtros, mas não o de ação (cada cartão mostra a sua)
  const cartoesAcoes = useMemo(() => {
    const termo = normalizar(busca.trim());
    const base = (documentos ?? []).filter(
      (d) =>
        d.acoes_pedagogicas?.nome &&
        (!categoria || rotuloTipo(d) === categoria) &&
        (!midia || (midia === "video") === ehVideo(d)) &&
        (!periodo || (d.data_realizacao ?? "").startsWith(periodo)) &&
        (!escola || d.escolas?.nome === escola) &&
        (!termo || [d.acao_evento, d.acoes_pedagogicas?.nome, d.descricao, d.escolas?.nome, nomeMunicipio(d.municipio_id)].some((v) => normalizar(v).includes(termo)))
    );
    const porAcao = new Map<string, DocumentoGaleria[]>();
    for (const d of base) {
      const nome = d.acoes_pedagogicas!.nome;
      porAcao.set(nome, [...(porAcao.get(nome) ?? []), d]);
    }
    return Array.from(porAcao.entries())
      .map(([nome, docs]) => ({ nome, total: docs.length, docs: [...docs].sort((a, b) => chaveData(b).localeCompare(chaveData(a))).slice(0, 5) }))
      .sort((a, b) => ordemDaAcao(a.nome) - ordemDaAcao(b.nome) || a.nome.localeCompare(b.nome));
  }, [documentos, categoria, midia, periodo, escola, busca, nomeMunicipio]);

  // Panorama inteligente: frases e números calculados sozinhos a partir das ações que estão na tela (respeita os filtros)
  const panorama = useMemo(() => {
    if (!lista.length) return null;
    const contar = (chave: (d: DocumentoGaleria) => string | undefined | null) => {
      const m = new Map<string, number>();
      lista.forEach((d) => { const k = chave(d); if (k) m.set(k, (m.get(k) ?? 0) + 1); });
      return [...m.entries()].sort((x, y) => y[1] - x[1]);
    };
    const topAcao = contar((d) => d.acoes_pedagogicas?.nome)[0];
    const topMun = contar((d) => nomeMunicipio(d.municipio_id))[0];
    const topEscola = contar((d) => d.escolas?.nome)[0];
    const meses = contar((d) => (d.data_realizacao ?? "").slice(0, 7)).filter(([k]) => /^\d{4}-\d{2}$/.test(k));
    const topMes = meses[0];
    const porMes = new Map(meses);
    const ult = [...porMes.keys()].sort().reverse();
    const atual = ult[0], anterior = ult[1];
    const variacao = atual && anterior && porMes.get(anterior) ? Math.round(((porMes.get(atual)! - porMes.get(anterior)!) / porMes.get(anterior)!) * 100) : null;
    const maisVista = [...lista].sort((x, y) => (y.visualizacoes ?? 0) - (x.visualizacoes ?? 0))[0];
    const rotuloMes = (k: string) => `${MESES[Number(k.slice(5, 7)) - 1]}/${k.slice(0, 4)}`;
    return {
      total: lista.length,
      escolas: new Set(lista.map((d) => d.escolas?.nome).filter(Boolean)).size,
      municipios: new Set(lista.map((d) => d.municipio_id).filter((v) => v != null)).size,
      topAcao, topMun, topEscola,
      topMes: topMes ? { nome: rotuloMes(topMes[0]), n: topMes[1] } : null,
      atual: atual ? { nome: rotuloMes(atual), n: porMes.get(atual)! } : null,
      variacao,
      maisVista: maisVista && (maisVista.visualizacoes ?? 0) > 0 ? maisVista : null,
    };
  }, [lista, nomeMunicipio]);

  // O que mais se pratica + linha do tempo (calculados das ações na tela)
  const rankingAcoes = useMemo(() => {
    const m = new Map<string, number>();
    lista.forEach((d) => { const n = d.acoes_pedagogicas?.nome; if (n) m.set(n, (m.get(n) ?? 0) + 1); });
    return [...m.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0], "pt-BR"));
  }, [lista]);
  const linhaTempo = useMemo(() => {
    const por = new Map<string, DocumentoGaleria[]>();
    lista.forEach((d) => { const k = (d.data_realizacao ?? "").slice(0, 7); if (/^\d{4}-\d{2}$/.test(k)) por.set(k, [...(por.get(k) ?? []), d]); });
    const chaves = [...por.keys()].sort();
    if (!chaves.length) return [];
    const itens: { chave: string; docs: DocumentoGaleria[] }[] = [];
    let [ano, mes] = chaves[0].split("-").map(Number);
    const [anoFim, mesFim] = chaves[chaves.length - 1].split("-").map(Number);
    while (ano < anoFim || (ano === anoFim && mes <= mesFim)) {
      const k = `${ano}-${String(mes).padStart(2, "0")}`;
      itens.push({ chave: k, docs: por.get(k) ?? [] });
      mes += 1; if (mes > 12) { mes = 1; ano += 1; }
    }
    return itens.reverse();
  }, [lista]);

  const destaques = useMemo(() => [...lista].sort((a, b) => chaveData(b).localeCompare(chaveData(a))).slice(0, 3), [lista]);

  // Painel ao lado do mapa: o município escolhido; sem escolha, o resumo do Ceará inteiro (todos os municípios)
  const idPainel = destaqueId ?? null;
  const escolasDestaque = useMemo(() => {
    const mapa = new Map<string, { nome: string; municipio: string; total: number; tipos: Set<string>; recente: DocumentoGaleria }>();
    for (const d of lista) {
      const nome = d.escolas?.nome;
      if (!nome) continue;
      const chave = d.escola_id || nome;
      const item = mapa.get(chave) ?? { nome, municipio: nomeMunicipio(d.municipio_id) || "", total: 0, tipos: new Set<string>(), recente: d };
      item.total += 1;
      if (d.acoes_pedagogicas?.nome) item.tipos.add(d.acoes_pedagogicas.nome);
      if ((d.data_realizacao || "") > (item.recente.data_realizacao || "")) item.recente = d;
      mapa.set(chave, item);
    }
    return Array.from(mapa.values()).sort((a, b) => b.total - a.total || b.tipos.size - a.tipos.size).slice(0, 5);
  }, [lista, nomeMunicipio]);

  const acoesDoPainel = useMemo(
    () => (documentos ?? []).filter((d) => idPainel == null || d.municipio_id === idPainel).sort((a, b) => chaveData(b).localeCompare(chaveData(a))),
    [documentos, idPainel]
  );
  const infoPainel = idPainel
    ? {
        nome: `${nomeMunicipio(idPainel)} (CE)`,
        escolas: escolasMapa.filter((e) => e.municipio_id === idPainel).length,
        publicacoes: municipios.find((m) => m.id === idPainel)?.publicacoes ?? acoesDoPainel.length,
        ultima: acoesDoPainel[0]?.data_realizacao,
      }
    : {
        nome: "Todos os municípios",
        escolas: resumo?.escolas ?? escolasMapa.length,
        publicacoes: resumo?.publicacoes ?? (documentos ?? []).length,
        ultima: acoesDoPainel[0]?.data_realizacao,
      };

  // Totais ao lado do mapa: Ceará inteiro, ou só o município selecionado no mapa/filtro
  // cartão que aparece sobre o mapa ao passar o mouse num município
  const cartaoMunicipio = (id: number, nome: string) => {
    const pm = resumo?.por_municipio?.[String(id)] as any;
    const v = (x?: number) => (x != null ? x.toLocaleString("pt-BR") : "—");
    const ico = "h-6 w-6 text-[#12A04A]";
    const tr = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;
    const caixas: [string, string, React.ReactNode][] = [
      ["Escolas", String(pm?.escolas ?? escolasMapa.filter((e) => e.municipio_id === id).length).padStart(2, "0"), <svg key="e" viewBox="0 0 24 24" className={ico} {...tr} aria-hidden="true"><path d="M3 21h18M5 21V10l7-5 7 5v11M9 21v-5h6v5" /></svg>],
      ["Professores", v(pm?.professores), <svg key="p" viewBox="0 0 24 24" className={ico} {...tr} aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="1.5" /><path d="M8 20h8M12 16v4" /></svg>],
      ["Alunos", v(pm?.alunos), <svg key="a" viewBox="0 0 24 24" className={ico} {...tr} aria-hidden="true"><circle cx="9" cy="8" r="3" /><circle cx="17" cy="9" r="2.4" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M15 14.5c3 0 6 1.7 6 5" /></svg>],
    ];
    return (
      <div className="rounded-xl border border-[#BFE3CB] bg-white p-3 shadow-xl">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#DDF3E4]">
            <svg viewBox="0 0 24 24" className="h-4 w-4 text-[#0A7A3E]" {...tr} aria-hidden="true"><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z" /><circle cx="12" cy="10" r="2.5" /></svg>
          </span>
          <p className="min-w-0 flex-1 truncate text-base font-extrabold leading-tight text-[#0A6B36]">{nome}</p>
        </div>
        <div className="mt-2 grid grid-cols-3 gap-1.5 text-center">
          {caixas.map(([rot, val, icone]) => (
            <div key={rot} className="rounded-lg bg-[#F1FAF4] px-1 py-1.5">
              <span className="flex justify-center [&>svg]:h-4 [&>svg]:w-4">{icone}</span>
              <p className="mt-0.5 text-base font-extrabold leading-none text-[#0A6B36]">{val}</p>
              <p className="mt-0.5 text-[10px] text-brand-dark/70">{rot}</p>
            </div>
          ))}
        </div>
        <p className="mt-2 text-center text-[11px] font-semibold text-brand-dark/70">
          Infantil 3: <b className="text-brand-dark">{v(pm?.infantil_3)}</b> · 4: <b className="text-brand-dark">{v(pm?.infantil_4)}</b> · 5: <b className="text-brand-dark">{v(pm?.infantil_5)}</b>
        </p>
      </div>
    );
  };

  const totaisMapa = useMemo(() => {
    if (destaqueId != null) {
      const doMunicipio = resumo?.por_municipio?.[String(destaqueId)];
      return {
        municipios: 1,
        escolas: escolasMapa.filter((e) => e.municipio_id === destaqueId).length,
        professores: resumo ? doMunicipio?.professores ?? 0 : undefined,
        alunos: resumo ? doMunicipio?.alunos ?? 0 : undefined,
        coordenadores: resumo ? doMunicipio?.coordenadores ?? 0 : undefined,
      };
    }
    return {
      municipios: resumo?.municipios ?? municipiosParticipantes.size,
      escolas: resumo?.escolas ?? escolasMapa.length,
      professores: resumo?.professores,
      alunos: resumo?.alunos,
      coordenadores: resumo?.coordenadores,
    };
  }, [destaqueId, resumo, escolasMapa, municipiosParticipantes]);

  // link compartilhado (/galeria?acao=ID): abre a ação direto
  const acaoDoLink = searchParams.get("acao");
  const abriuDoLink = useRef(false);
  useEffect(() => {
    if (!acaoDoLink || abriuDoLink.current || !documentos) return;
    const d = documentos.find((x) => String(x.id) === acaoDoLink);
    abriuDoLink.current = true;
    if (d) abrir(d);
  }, [acaoDoLink, documentos]); // eslint-disable-line react-hooks/exhaustive-deps

  function linkDaAcao(doc: DocumentoGaleria) {
    return `${window.location.origin}/galeria?acao=${doc.id}`;
  }
  function compartilhar(doc: DocumentoGaleria, canal: "whatsapp" | "copiar" | "sistema") {
    const texto = `${tituloDe(doc)} — Projeto Valores`;
    const url = linkDaAcao(doc);
    if (canal === "whatsapp") window.open(`https://wa.me/?text=${encodeURIComponent(`${texto}\n${url}`)}`, "_blank", "noopener");
    else if (canal === "sistema" && navigator.share) navigator.share({ title: texto, url }).catch(() => {});
    else navigator.clipboard?.writeText(url).then(() => { setCopiado(doc.id); setTimeout(() => setCopiado(null), 2000); }).catch(() => {});
  }

  // ---------- ações ----------
  function abrir(doc: DocumentoGaleria) {
    setAberto(doc);
    // mostra +1 na hora (card, janela aberta e número do topo) e depois confirma com o total do servidor
    atualizar(doc.id, { visualizacoes: (doc.visualizacoes ?? 0) + 1 });
    setResumo((r) => (r ? { ...r, visualizacoes: r.visualizacoes + 1 } : r));
    apiPost("/api/galeria", { acao: "visualizar", documento_id: doc.id })
      .then((resp) => {
        if (resp?.visualizacoes !== undefined) atualizar(doc.id, { visualizacoes: resp.visualizacoes });
        esquecerCacheApiPor("/api/galeria"); // ao voltar para a galeria, busca os números novos
      })
      .catch(() => {
        // não conseguiu registrar: desfaz o +1 para não mostrar um número que o servidor não tem
        atualizar(doc.id, { visualizacoes: doc.visualizacoes ?? 0 });
        setResumo((r) => (r ? { ...r, visualizacoes: Math.max(0, r.visualizacoes - 1) } : r));
      });
  }
  function atualizar(id: string, campos: Partial<DocumentoGaleria>) {
    setDocumentos((atual) => atual?.map((d) => (d.id === id ? { ...d, ...campos } : d)) ?? atual);
    setAberto((atual) => (atual?.id === id ? { ...atual, ...campos } : atual));
  }
  async function curtir(doc: DocumentoGaleria) {
    if (curtidos.has(doc.id)) return;
    setCurtidos((atual) => new Set(atual).add(doc.id));
    atualizar(doc.id, { curtidas: doc.curtidas + 1 });
    try {
      const resp = await apiPost("/api/galeria", { acao: "curtir", documento_id: doc.id });
      if (resp?.curtidas !== undefined) atualizar(doc.id, { curtidas: resp.curtidas });
    } catch {
      atualizar(doc.id, { curtidas: doc.curtidas });
      setCurtidos((atual) => { const novo = new Set(atual); novo.delete(doc.id); return novo; });
    }
  }
  function verAcoesDaEscola(e: EscolaParticipanteGaleria) {
    if (String(e.municipio_id) === municipioId) { setAcaoPed(""); setEscola(e.nome); }
    else { escolaPendente.current = e.nome; mudarMunicipio(String(e.municipio_id)); }
    irParaLista();
  }
  function limparFiltros() {
    setBusca(""); setMidia(""); setVisao(""); setCategoria(""); setPeriodo(""); setAcaoPed(""); setEscola(""); setDestaqueId(null); setZoomMapaId(null); setCicloId(null);
    mudarMunicipio("");
  }

  const temFiltro = Boolean(midia || municipioId || categoria || periodo || acaoPed || escola || busca || !cicloPadrao);
  // sem filtro, a lista mostra só a primeira fileira; com filtro (ex.: "Ver mais" de uma ação) mostra tudo
  const recolhida = !verTodasAsAcoes && !temFiltro;

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#f3f7f2] text-brand-dark">
      {/* ================= Topo ================= */}
      <CabecalhoPublico ativo="galeria" busca={busca} onBusca={setBusca} />

      <main className="w-full max-w-[120rem] mx-auto px-4 sm:px-8 2xl:px-12 py-3 space-y-3">
        {/* ================= Topo compacto: logo, texto, valores, botão e o sol (sem cortar nada) ================= */}
        <FundoFestivo className="rounded-2xl border border-black/5" mostrarSol={false}>
          <section className="relative p-3 sm:px-6 sm:py-4">
            <div className="relative flex flex-wrap items-center gap-x-6 gap-y-3">
              <LogoValores className="order-1 w-36 shrink-0 sm:w-52 lg:w-64" />

              {/* o girassol (sol) continua como era: no fluxo da página, então nunca é cortado */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/sol-valores.png" alt="" width={900} height={545} className="order-2 ml-auto h-auto w-28 shrink-0 sm:order-3 sm:w-44 lg:w-60" />

              <div className="order-3 w-full sm:order-2 sm:w-auto sm:min-w-[280px] sm:flex-1 sm:border-l sm:border-black/15 sm:pl-6">
                {municipioId && nomeMunicipio(Number(municipioId)) ? (
                  <h1 className="mb-2 text-xl font-bold sm:text-2xl">Galeria de {nomeMunicipio(Number(municipioId))}</h1>
                ) : (
                  <h1 className="mb-2 text-xl font-extrabold leading-tight text-[#0B4D2E] sm:text-2xl lg:text-3xl">
                    Sejam bem-vindos(as) ao Programa Valores!
                  </h1>
                )}
                <p className="max-w-2xl text-sm leading-relaxed text-brand-dark/90 sm:text-base">
                  Colabore com a formação do caráter na <strong>educação infantil</strong>, proporcionando à sociedade um ser integral dotado dos valores humanos universais.
                </p>
                <ul className="mt-3 flex flex-wrap gap-2" aria-label="Valores humanos do projeto">
                  {VALORES.map((v) => <PilulaValor key={v.nome} nome={v.nome} />)}
                </ul>
                <BotaoConheca />
              </div>
            </div>
          </section>
        </FundoFestivo>

        {/* ================= Números (com a % do Ceará atendida) ================= */}
        {resumo && (() => {
          const TOTAL_MUNICIPIOS_CE = 184;
          return (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Numero icone="📍" cor="#2F9E62" rotulo="Municípios atendidos" valor={resumo.municipios}
                percentual={(resumo.municipios / TOTAL_MUNICIPIOS_CE) * 100} detalhe={`dos ${TOTAL_MUNICIPIOS_CE} municípios do Ceará`} />
              <Numero icone="🏫" cor="#F5B301" rotulo="Escolas atendidas" valor={resumo.escolas} detalhe={resumo.escolas_com_acoes != null ? `${resumo.escolas_com_acoes} já com ações na galeria` : "escolas participantes do projeto"} />
              <Numero icone="📄" cor="#9B6BD6" rotulo="Publicações" valor={resumo.publicacoes} detalhe="ações compartilhadas na galeria" />
              <Numero icone="👁️" cor="#38BDF8" rotulo="Visualizações" valor={resumo.visualizacoes} detalhe="vezes que as ações foram vistas" />
            </div>
          );
        })()}

        {/* ================= Filtros ================= */}
        <div className="flex flex-wrap items-center gap-2">
          <Filtro icone="📍" valor={municipioId} onChange={mudarMunicipio}>
            <option value="">Todos os municípios</option>
            {municipios.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
          </Filtro>
          <Filtro icone="📅" valor={periodo} onChange={setPeriodo}>
            <option value="">Todo o período</option>
            {periodos.map((p) => <option key={p} value={p}>{MESES[Number(p.slice(5, 7)) - 1]} de {p.slice(0, 4)}</option>)}
          </Filtro>
          {temFiltro && (
            <button onClick={limparFiltros} className="text-sm font-semibold text-brand-light hover:underline ml-1">Limpar filtros</button>
          )}
        </div>

        {/* ================= Mapa + município + últimas ações ================= */}
        {municipiosParticipantes.size > 0 && (
          <section className="grid xl:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] gap-5">
            <div className={`${CARTAO} grid md:grid-cols-[minmax(19rem,1.25fr)_minmax(0,1.9fr)] gap-4 items-stretch`}>
              <div className="flex flex-col">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#12A04A] text-white shadow-sm" aria-hidden="true">
                      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z" /><circle cx="12" cy="10" r="2.5" /></svg>
                    </span>
                    <h2 className="text-xl font-extrabold text-[#0A6B36] sm:text-2xl">Municípios participantes</h2>
                  </div>
                  {destaqueId != null && (
                    <button
                      type="button"
                      onClick={voltarAoCeara}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF1CC] px-3 py-1.5 text-xs font-bold text-[#7A5200] shadow-sm hover:brightness-95"
                    >
                      ✕ Limpar filtro{nomeMunicipio(destaqueId) ? `: ${nomeMunicipio(destaqueId)}` : ""}
                    </button>
                  )}
                </div>
                <div className="mt-4 flex flex-1 flex-col">
                <div className="grid grid-cols-3 divide-x divide-black/10 rounded-2xl border border-black/5 bg-white py-4 shadow-sm">
                  {([["Coordenadores", totaisMapa.coordenadores, "#FBEFD9", "#B7791F"], ["Professores", totaisMapa.professores, "#E4F3E8", "#1B8A4A"], ["Alunos", totaisMapa.alunos, "#E1F0FB", "#1D6FB8"]] as const).map(([rot, val, fundo, cor]) => (
                    <div key={rot} className="flex flex-col items-center px-1 text-center">
                      <span className="flex h-11 w-11 items-center justify-center rounded-full" style={{ background: fundo, color: cor }}><svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true"><circle cx="12" cy="8" r="3.2" /><circle cx="5.2" cy="9.6" r="2.4" /><circle cx="18.8" cy="9.6" r="2.4" /><path d="M12 12.6c-3.2 0-6 1.6-6 4.2V19h12v-2.2c0-2.6-2.8-4.2-6-4.2z" /><path d="M5.2 12.6C3 12.8 1 14 1 16v2h3.6v-1.6c0-1.4.6-2.6 1.6-3.5-.3-.2-.7-.3-1-.3zM18.8 12.6c-.4 0-.7.1-1 .3 1 .9 1.6 2.1 1.6 3.5V18H23v-2c0-2-2-3.2-4.2-3.4z" /></svg></span>
                      <p className="mt-2 text-xl font-bold leading-none tabular-nums sm:text-2xl">{(val ?? 0).toLocaleString("pt-BR")}</p>
                      <p className="mt-1.5 w-full whitespace-nowrap font-medium text-brand-dark/65" style={{ fontSize: "clamp(0.6875rem, 0.95vw, 0.875rem)" }}>{rot}</p>
                    </div>
                  ))}
                </div>
                {(() => {
                  const pm = destaqueId != null ? resumo?.por_municipio?.[String(destaqueId)] : resumo;
                  const inf = [3, 4, 5].map((n) => (pm as any)?.[`infantil_${n}`] as number | undefined);
                  if (inf.every((v) => v == null)) return null;
                  const max = Math.max(1, ...inf.map((v) => v ?? 0));
                  return (
                    <div className="mt-3 rounded-2xl border border-black/5 bg-white p-4 shadow-sm">
                      <p className="mb-3 flex items-center gap-2 text-sm font-bold text-brand-dark">
                        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#e3f3e8] text-[#1B6B3F]" aria-hidden="true">
                          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor"><path d="M12 3 1 9l11 6 9-4.9V17h2V9L12 3z" /><path d="M5 13.2V17c0 1.7 3.1 3 7 3s7-1.3 7-3v-3.8l-7 3.8-7-3.8z" /></svg>
                        </span>
                        <span className="shrink-0">Alunos por série</span>
                        <span className="h-px flex-1 bg-black/10" aria-hidden="true" />
                      </p>
                      <div className="space-y-2">
                        {[3, 4, 5].map((n, i) => (
                          <div key={n} className="text-sm">
                            <div className="flex items-center justify-between"><span className="text-brand-dark/75">Infantil {n}</span><strong>{(inf[i] ?? 0).toLocaleString("pt-BR")}</strong></div>
                            <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-black/10"><div className="h-full rounded-full" style={{ width: `${((inf[i] ?? 0) / max) * 100}%`, background: ["linear-gradient(90deg,#15803d,#22a653)", "linear-gradient(90deg,#16a34a,#34c06b)", "linear-gradient(90deg,#22b573,#3fd49a)"][i] }} /></div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
                <button
                  type="button"
                  onClick={() => setVerDetalhes(true)}
                  className="group mt-3 flex w-full items-center gap-3 rounded-2xl bg-gradient-to-r from-[#0A6B36] to-[#12A04A] px-4 py-3 text-left text-white shadow-md transition hover:-translate-y-0.5 hover:shadow-lg"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/20">
                    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true"><rect x="3" y="12" width="4.5" height="9" rx="1" /><rect x="9.75" y="4" width="4.5" height="17" rx="1" /><rect x="16.5" y="9" width="4.5" height="12" rx="1" /></svg>
                  </span>
                  <span className="min-w-0 flex-1 leading-tight">
                    <span className="block text-base font-extrabold">Ver detalhes</span>
                    <span className="block text-xs font-medium text-white/85">Escolas, professores e alunos de cada município</span>
                  </span>
                  <span aria-hidden className="text-xl font-bold transition group-hover:translate-x-1">→</span>
                </button>
                <div className="relative mt-3 h-28 w-full overflow-hidden rounded-2xl border border-black/5 bg-gradient-to-r from-white via-[#eaf6ea] to-[#cfe8cf] shadow-sm">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/educacao-que-transforma.png" alt="" aria-hidden="true" className="absolute bottom-0 right-0 h-auto w-[85%] [mask-image:linear-gradient(90deg,transparent,#000_55%)] [-webkit-mask-image:linear-gradient(90deg,transparent,#000_55%)]" />
                  <div className="relative z-10 flex h-full w-[58%] flex-col justify-center pl-4">
                    <p className="text-base font-extrabold italic leading-[1.1] text-[#1f6b3a]">Educação<br />que transforma!</p>
                    <svg viewBox="0 0 100 8" className="mt-1 h-2 w-24" aria-hidden="true"><path d="M2 6 C30 1 65 1 98 4" fill="none" stroke="#1f6b3a" strokeWidth="2.2" strokeLinecap="round" /></svg>
                  </div>
                </div>
                </div>
              </div>
              <MapaCearaGaleria
                municipiosParticipantes={municipiosParticipantes}
                focoId={zoomMapaId}
                destaqueId={destaqueId}
                resetSinal={resetMapa}
                onVerCearaInteiro={voltarAoCeara}
                escolas={escolasMapa}
                contagem={Object.fromEntries(municipios.map((m) => [m.id, m.publicacoes]))}
                onClicarMunicipio={(id) => { setDestaqueId(id); setZoomMapaId(id); }}
                cartaoMunicipio={cartaoMunicipio}
                className="min-h-[420px]"
              />
            </div>

            <div className="space-y-3">
            <div className={CARTAO}>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#12A04A] text-white shadow-sm" aria-hidden="true">
                    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
                  </span>
                  <h2 className="text-xl font-extrabold text-[#0A6B36] sm:text-2xl">{idPainel ? "Últimas ações no município" : "Últimas ações"}</h2>
                </div>
                {idPainel && (
                  <button onClick={() => { mudarMunicipio(String(idPainel)); irParaLista(); }} className="text-sm font-semibold text-brand-light hover:underline">Ver todas →</button>
                )}
              </div>
              <div className="space-y-2">
                {acoesDoPainel.slice(0, 3).map((doc, i) => (
                  <button key={doc.id} onClick={() => abrir(doc)} className="group flex w-full items-center gap-3 rounded-xl border border-black/5 bg-white p-2 text-left shadow-sm transition hover:border-brand-light/40 hover:shadow">
                    <Thumb doc={doc} className="h-14 w-20 shrink-0 rounded-lg" semSelo />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold leading-snug line-clamp-1">{tituloDe(doc)}</p>
                      {doc.escolas?.nome && <p className="text-xs text-brand-dark/70 line-clamp-1">{doc.escolas.nome}</p>}
                      <p className="text-xs text-brand-dark/60">{formatarData(doc.data_realizacao)}</p>
                    </div>
                    {i === 0 ? (
                      <span className="rounded-full bg-amber-200 px-2 py-0.5 text-[0.6875rem] font-bold text-amber-900">Mais recente</span>
                    ) : (
                      <span className="rounded-full bg-brand-light/10 px-2 py-0.5 text-[0.6875rem] font-semibold text-brand-light">{rotuloTipo(doc)}</span>
                    )}
                    <span className="text-lg text-brand-dark/40 group-hover:text-brand-light">›</span>
                  </button>
                ))}
                {!acoesDoPainel.length && <p className="py-4 text-sm text-brand-dark/70">Clique num município do mapa para ver as últimas ações dele.</p>}
              </div>
            </div>

            {escolasDestaque.length > 0 && (
              <div className={CARTAO}>
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#12A04A] text-white shadow-sm" aria-hidden="true">
                    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" /></svg>
                  </span>
                  <h2 className="text-lg font-extrabold text-[#0A6B36] sm:text-xl">Escolas em destaque</h2>
                </div>
                <p className="mb-2 mt-1 text-xs text-brand-dark/65">As escolas com mais ações publicadas na galeria.</p>
                <ol className="space-y-1.5">
                  {escolasDestaque.map((e, i) => (
                    <li key={e.nome}>
                      <button type="button" onClick={() => abrir(e.recente)} className="group w-full text-left">
                        <div className="flex items-center gap-3">
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-extrabold" style={{ background: i === 0 ? "#F5B301" : "#E6F2DD", color: i === 0 ? "#fff" : "#1B6B3F" }}>{i + 1}</span>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold leading-snug line-clamp-1 group-hover:text-brand-light">{e.nome}</p>
                            <p className="text-[11px] text-brand-dark/60 line-clamp-1">{e.municipio}{e.tipos.size > 1 ? ` · ${e.tipos.size} tipos de ação` : ""}</p>
                          </div>
                          <span className="shrink-0 text-right"><strong className="text-base">{e.total}</strong> <span className="text-[11px] text-brand-dark/60">{e.total === 1 ? "ação" : "ações"}</span></span>
                        </div>
                        <div className="ml-9 mt-0.5 h-1 overflow-hidden rounded-full bg-black/5">
                          <div className="h-full rounded-full" style={{ width: `${(e.total / escolasDestaque[0].total) * 100}%`, background: "#2F9E62" }} />
                        </div>
                      </button>
                    </li>
                  ))}
                </ol>
              </div>
            )}
            </div>
          </section>
        )}

        {/* ================= Galeria de Experiências (faixa verde, cartões com foto e coluna de destaques) ================= */}
        {cartoesAcoes.length > 0 && (
          <section aria-labelledby="titulo-vitrine" className="space-y-4">
            <div className="min-w-0 overflow-hidden rounded-2xl border border-black/5 bg-white shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 text-white sm:px-6" style={{ background: "linear-gradient(100deg, #0f4a35 0%, #1c6e4a 60%, #2f9e62 100%)" }}>
                <div className="flex items-center gap-3">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/15" aria-hidden="true"><ImageIcon className="h-7 w-7" /></span>
                  <div>
                    <h2 id="titulo-vitrine" className="text-xl font-extrabold leading-tight sm:text-2xl">Galeria de Experiências</h2>
                    <p className="text-sm text-white/90">Conheça as ações que estão transformando a educação em nossas escolas.</p>
                  </div>
                </div>
                <span className="rounded-xl bg-white/95 px-3 py-1.5"><LogoValores className="w-32 sm:w-40" /></span>
              </div>

              <div className="space-y-4 p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Como ver a galeria">
              {([
                ["todas", "Todas as ações", "▦"],
                ["foto", "Fotos", "📷"],
                ["video", "Vídeos", "▶"],
              ] as const).map(([chave, rotulo, icone]) => {
                const ativa = chave === "todas" ? !midia && !visao : chave === "foto" || chave === "video" ? midia === chave : visao === chave;
                return (
                  <button
                    key={chave}
                    type="button"
                    role="tab"
                    aria-selected={ativa}
                    onClick={() => {
                      if (chave === "todas") { setMidia(""); setVisao(""); setEscola(""); if (municipioId) mudarMunicipio(""); }
                      else if (chave === "foto" || chave === "video") { setMidia(midia === chave ? "" : chave); setVisao(""); }
                      else setVisao(visao === chave ? "" : chave);
                    }}
                    className={`inline-flex items-center gap-2 rounded-full border px-5 py-2.5 text-sm font-semibold transition-colors ${ativa ? "border-brand bg-brand text-white shadow-sm" : "border-black/10 bg-white text-brand-dark hover:bg-black/[0.03]"}`}
                  >
                    <span aria-hidden="true">{icone}</span> {rotulo}
                  </button>
                );
              })}
              <label className="ml-auto inline-flex items-center gap-2 rounded-full border border-black/10 bg-white px-4 py-2 text-sm font-semibold">
                <span aria-hidden="true">📅</span>
                <select value={ordem} onChange={(e) => setOrdem(e.target.value as Ordem)} className="bg-transparent focus:outline-none" aria-label="Ordem">
                  <option value="recentes">Mais recentes</option>
                  <option value="antigas">Mais antigas</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtrar por ação pedagógica">
              <button
                type="button"
                aria-pressed={acaoPed === ""}
                onClick={() => { setAcaoPed(""); setEscola(""); }}
                className={`rounded-full border px-6 py-2.5 text-sm font-semibold transition-colors ${acaoPed === "" ? "border-brand bg-brand text-white" : "border-black/10 bg-white text-brand-dark hover:bg-black/[0.03]"}`}
              >
                Todas
              </button>
              {cartoesAcoes.map(({ nome }) => {
                const marcada = acaoPed === nome;
                const cor = corDaAcao(nome);
                return (
                  <button
                    key={nome}
                    type="button"
                    aria-pressed={marcada}
                    onClick={() => { setAcaoPed(marcada ? "" : nome); setEscola(""); }}
                    className={`inline-flex items-center gap-2 rounded-full border px-4 py-2.5 text-sm font-semibold transition-colors ${marcada ? "border-brand bg-brand text-white" : "border-black/10 bg-white text-brand-dark hover:bg-black/[0.03]"}`}
                  >
                    <span style={{ color: marcada ? "#FFFFFF" : cor.escuro }}><SimboloAcao nome={nome} className="h-5 w-5" /></span>
                    {nome}
                  </button>
                );
              })}
            </div>


                {lista.length === 0 ? (
                  <p className="rounded-xl bg-[#f3f7f2] p-6 text-center text-brand-dark/80">Nenhuma ação encontrada com esses filtros.</p>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                    {(verTodasAsAcoes ? lista : lista.slice(0, 8)).map((doc) => {
                      const nomeAcao = doc.acoes_pedagogicas?.nome;
                      const cor = nomeAcao ? corDaAcao(nomeAcao) : null;
                      return (
                        <button key={doc.id} type="button" onClick={() => abrir(doc)} className="group flex flex-col overflow-hidden rounded-2xl border border-black/5 bg-white text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                          <span className="relative block">
                            <Thumb doc={doc} semSelo className="aspect-[2/1] w-full" />
                            {nomeAcao && cor && (
                              <span className="absolute left-2 top-2 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold shadow" style={{ background: cor.fundo, color: cor.texto }}>
                                <SimboloAcao nome={nomeAcao} className="h-4 w-4" /> {nomeAcao}
                              </span>
                            )}
                          </span>
                          <span className="flex items-center gap-2 p-3">
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm font-bold leading-snug line-clamp-2">{tituloDe(doc)}</span>
                              <span className="mt-1 block text-xs text-brand-dark/75"><span className="block truncate">📍 {nomeMunicipio(doc.municipio_id) || "Ceará"} - CE</span><span className="block">📅 {formatarData(doc.data_realizacao)}</span></span>
                            </span>
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-brand/40 text-brand transition group-hover:bg-brand group-hover:text-white" aria-hidden="true">→</span>
                          </span>
                        </button>
                      );
                    })}
                    {(() => {
                      const n = verTodasAsAcoes ? lista.length : Math.min(lista.length, 8);
                      const s4 = (4 - (n % 4)) % 4, s3 = (3 - (n % 3)) % 3, s2 = (2 - (n % 2)) % 2;
                      const c4 = ["", "2xl:col-span-1", "2xl:col-span-2", "2xl:col-span-3"][s4];
                      const c3 = ["", "lg:max-2xl:col-span-1", "lg:max-2xl:col-span-2"][s3];
                      const c2 = ["", "max-lg:sm:col-span-1"][s2];
                      if (!s4 && !s3 && !s2) return null;
                      return (
                        <div className={`relative flex min-h-[10rem] flex-col justify-center overflow-hidden rounded-2xl border border-black/5 p-6 shadow-sm ${c4} ${c3} ${c2} ${s4 ? "" : "2xl:hidden"} ${s3 ? "" : "lg:max-2xl:hidden"} ${s2 ? "" : "max-lg:sm:hidden"} max-sm:hidden`} style={{ background: "linear-gradient(100deg, #e4f1e6 0%, #eaf4ea 55%, #f6faf5 100%)" }}>
                          <p className="text-sm font-bold uppercase tracking-wide text-[#145a41]">Projeto Valores nas escolas</p>
                          <h3 className="mt-2 text-2xl font-extrabold leading-tight text-[#145a41]">Formar o caráter é formar o futuro.</h3>
                          <p className="mt-2 text-sm leading-relaxed text-[#2a5a46]">Veja como as escolas do Ceará vivem os valores humanos todos os dias.</p>
                          <a href="/galeria/sobre" className="mt-4 inline-block self-start rounded-full bg-[#145a41] px-5 py-2 text-sm font-bold text-white hover:bg-[#0f4a35]">Conheça o projeto →</a>
                        </div>
                      );
                    })()}
                  </div>
                )}
                {lista.length > 8 && (
                  <div className="flex justify-center">
                    <button type="button" onClick={() => setVerTodasAsAcoes((v) => !v)} aria-expanded={verTodasAsAcoes} className="rounded-full border border-brand-light/40 bg-white px-6 py-2 text-sm font-semibold text-brand-light shadow-sm hover:bg-brand-light/5">
                      {verTodasAsAcoes ? "Mostrar menos ↑" : `Ver todas as ações (${lista.length}) ↓`}
                    </button>
                  </div>
                )}
              </div>
            </div>

          </section>
        )}

        {/* ================= O que mais se pratica + linha do tempo ================= */}
        {documentos && lista.length > 0 && (
          <section className="grid gap-4 lg:grid-cols-2 xl:grid-cols-[3fr_2fr]">
            <div className="rounded-2xl border border-black/5 bg-white p-5 shadow-sm sm:p-6">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#12A04A] text-white shadow-sm" aria-hidden="true">
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" /></svg>
                </span>
                <h2 className="text-xl font-extrabold text-[#0A6B36] sm:text-2xl">O que mais se pratica</h2>
              </div>
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {rankingAcoes.map(([nome, n]) => {
                  const totalRanking = rankingAcoes.reduce((soma, [, q]) => soma + q, 0);
                  const pct = totalRanking ? Math.round((n / totalRanking) * 100) : 0;
                  return (
                    <button
                      key={nome}
                      type="button"
                      onClick={() => { setAcaoPed(nome); irParaLista(); }}
                      style={{ borderLeftColor: corDaAcao(nome).fundo }}
                      className="w-full rounded-xl border border-l-[5px] border-y-black/5 border-r-black/5 bg-white p-3 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
                    >
                      <span className="flex items-center gap-3">
                        <IconeAcao nome={nome} />
                        <span className="h-6 w-px shrink-0 bg-black/10" aria-hidden="true" />
                        <span className="text-sm font-semibold leading-snug text-brand-dark">{nome}</span>
                      </span>
                      <span className="mt-2 flex items-center gap-3">
                        <span className="min-w-[1.5rem] text-3xl font-extrabold leading-none text-brand-dark">{n.toLocaleString("pt-BR")}</span>
                        <span className="h-5 w-px shrink-0 bg-black/10" aria-hidden="true" />
                        <span className="text-xs font-bold text-brand-dark/60">{pct}% dos envios</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="rounded-2xl border border-black/5 bg-white p-5 shadow-sm sm:p-6">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#12A04A] text-white shadow-sm" aria-hidden="true">
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>
                </span>
                <h2 className="text-xl font-extrabold text-[#0A6B36] sm:text-2xl">Linha do tempo</h2>
              </div>
              <ol className="mt-4">
                {linhaTempo.map(({ chave, docs }) => {
                  const nomes = Array.from(new Set(docs.map((d) => d.acoes_pedagogicas?.nome).filter(Boolean) as string[]));
                  return (
                    <li key={chave} className="flex gap-4">
                      <span className="flex flex-col items-center"><span className="mt-1 h-4 w-4 shrink-0 rounded-full" style={{ background: docs.length ? "#2F9E62" : "#c9d6cc" }} /><span className="w-[3px] flex-1 bg-[#dfe8e1]" /></span>
                      <span className="pb-5">
                        <strong className="block">{MESES[Number(chave.slice(5, 7)) - 1]} de {chave.slice(0, 4)}</strong>
                        <span className="text-sm text-brand-dark/75">{docs.length ? `${docs.length} ${docs.length === 1 ? "registro" : "registros"} · ${nomes.join(", ")}` : "Sem novos registros"}</span>
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
          </section>
        )}

        {/* ================= Todas as ações ================= */}
        {documentos && (
          <section ref={listaRef} className="scroll-mt-20">
            <div className="flex items-center justify-between gap-3 mb-3">
<div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#12A04A] text-white shadow-sm" aria-hidden="true">
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></svg>
              </span>
              <h2 className="text-xl font-extrabold text-[#0A6B36] sm:text-2xl">{escola ? `Ações da escola ${escola}` : "Todas as ações"}</h2>
              </div>
              <select value={ordem} onChange={(e) => setOrdem(e.target.value as Ordem)} className="bg-transparent text-sm font-semibold focus:outline-none">
                <option value="recentes">Mais recentes</option>
                <option value="antigas">Mais antigas</option>
              </select>
            </div>
            {lista.length === 0 && (
              <div className="rounded-xl bg-white border border-black/5 px-5 py-4 text-sm text-brand-dark/80">
                {escola ? "Esta escola ainda não tem ações publicadas na galeria." : "Nenhuma ação encontrada com esses filtros."}
                {temFiltro && <button onClick={limparFiltros} className="ml-2 font-semibold text-brand-light hover:underline">Ver todas as ações</button>}
              </div>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-7 gap-3">
              {lista.map((doc, i) => (
                <button key={doc.id} onClick={() => abrir(doc)} className={`${recolhida ? classeUmaFileira(i) : "flex"} group flex-col overflow-hidden rounded-xl border border-black/5 bg-white text-left shadow-sm hover:shadow-md hover:-translate-y-0.5 transition`}>
                  <Thumb doc={doc} className="h-28" />
                  <div className="flex flex-1 flex-col p-2.5">
                    <Local doc={doc} municipio={nomeMunicipio(doc.municipio_id)} pequeno />
                    <p className="mt-1 text-sm font-bold leading-snug line-clamp-2">{tituloDe(doc)}</p>
                    <p className="mt-1 text-xs text-brand-dark/60">📅 {formatarData(doc.data_realizacao)}</p>
                    <div className="mt-auto pt-2 flex items-center gap-3 text-xs text-brand-dark/80">
                      <Contadores doc={doc} curtido={curtidos.has(doc.id)} />
                    </div>
                  </div>
                </button>
              ))}
            </div>
            {/* Botão: some nas telas em que todas as ações já cabem na primeira fileira */}
            {!temFiltro && lista.length > 2 && (
              <div className="mt-4 flex justify-center">
                <button
                  type="button"
                  onClick={() => { if (verTodasAsAcoes) irParaLista(); setVerTodasAsAcoes((v) => !v); }}
                  aria-expanded={verTodasAsAcoes}
                  className={`${verTodasAsAcoes ? "" : classeBotaoUmaFileira(lista.length)} rounded-none border border-brand-light/40 bg-white px-6 py-2 text-sm font-semibold text-brand-light shadow-sm hover:bg-brand-light/5`}
                >
                  {verTodasAsAcoes ? "Mostrar menos ↑" : `Ver todas as ações (${lista.length}) ↓`}
                </button>
              </div>
            )}
          </section>
        )}
      </main>

      {/* ================= Ação aberta ================= */}
      {verDetalhes && (() => {
        const termoD = normalizar(buscaDetalhes.trim());
        // lista todos os municípios com adesão (os mesmos dos totais do topo), não só os que já publicaram na galeria
        const comPublicacao = new Set(municipios.map((m) => String(m.id)));
        const base = new Map<string, { id: number; nome: string }>();
        municipios.forEach((m) => base.set(String(m.id), { id: m.id, nome: m.nome }));
        Object.entries(resumo?.por_municipio ?? {}).forEach(([id, v]) => { if (!base.has(id) && v.nome) base.set(id, { id: Number(id), nome: v.nome }); });
        const linhas = [...base.entries()].filter(([, m]) => !termoD || normalizar(m.nome).includes(termoD)).sort((x, y) => x[1].nome.localeCompare(y[1].nome, "pt-BR")).map(([chave, m]) => {
          const t = resumo?.por_municipio?.[chave];
          return { m, publicou: comPublicacao.has(chave), escolas: t?.escolas ?? escolasMapa.filter((e) => e.municipio_id === m.id).length, professores: t?.professores ?? 0, alunos: t?.alunos ?? 0 };
        });
        const totalEscolas = linhas.reduce((a, l) => a + l.escolas, 0);
        const fmt = (n: number) => n.toLocaleString("pt-BR");
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setVerDetalhes(false)}>
            <div className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center gap-3 bg-gradient-to-r from-[#0A6B36] to-[#0F7F42] px-5 py-4 text-white sm:px-6">
                <svg viewBox="0 0 24 24" fill="currentColor" className="h-8 w-8 shrink-0" aria-hidden="true"><path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" /></svg>
                <h3 className="flex-1 text-xl font-extrabold sm:text-2xl">Municípios participantes</h3>
                <button type="button" onClick={() => setVerDetalhes(false)} className="rounded-full px-3 py-1 text-3xl leading-none text-white/90 hover:bg-white/15" aria-label="Fechar">×</button>
              </div>
              {base.size > 8 && (
                <div className="border-b border-black/5 bg-white px-4 py-3 sm:px-5">
                  <input
                    type="search"
                    value={buscaDetalhes}
                    onChange={(e) => setBuscaDetalhes(e.target.value)}
                    placeholder={`Buscar entre os ${base.size} municípios...`}
                    aria-label="Buscar município"
                    className="w-full rounded-xl border border-black/10 bg-[#F8FBF9] px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#12A04A]/30"
                  />
                </div>
              )}
              <ul className="min-h-0 max-h-[41rem] flex-1 divide-y divide-black/5 overflow-y-auto px-3 sm:px-4">
                {linhas.length === 0 && <li className="py-8 text-center text-sm text-brand-dark/70">Nenhum município encontrado.</li>}
                {linhas.map(({ m, publicou, escolas, professores, alunos }) => (
                  <li key={m.id}>
                    <button type="button" onClick={() => { if (publicou) { setDestaqueId(m.id); setZoomMapaId(m.id); } setVerDetalhes(false); }}
                      className="flex w-full flex-wrap items-center gap-x-3 gap-y-2 rounded-xl px-1 py-2 text-left transition hover:bg-[#F1F8F3] sm:flex-nowrap sm:px-2">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#DDF3E4] text-[#0A7A3E]">
                        <svg viewBox="0 0 24 24" fill="currentColor" className="h-5 w-5" aria-hidden="true"><path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" /></svg>
                      </span>
                      <span className="min-w-0 flex-1 basis-32 text-base font-bold text-[#0F2A1C]"><span className="block truncate">{m.nome}</span></span>
                      <span className="ml-14 flex flex-wrap items-center gap-x-4 gap-y-1 sm:ml-0 sm:flex-nowrap">
                        <span className="inline-flex items-center gap-1 whitespace-nowrap text-sm font-semibold text-[#17497D]"><BuildingIcon className="h-4 w-4" />{fmt(escolas)} {escolas === 1 ? "escola" : "escolas"}</span>
                        <span className="inline-flex items-center gap-1 whitespace-nowrap text-sm font-semibold text-[#14612E]"><BookOpenIcon className="h-4 w-4" />{fmt(professores)} prof. <span className="opacity-50">•</span> <UserIcon className="h-4 w-4" />{fmt(alunos)} alunos</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <div className="flex items-center gap-3 bg-[#F1F8F3] px-5 py-3 sm:px-6">
                <svg viewBox="0 0 24 24" fill="none" stroke="#0A7A3E" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="h-7 w-7 shrink-0" aria-hidden="true"><circle cx="9" cy="8" r="3" /><circle cx="17" cy="9" r="2.4" /><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5" /><path d="M15.5 14.8c.5-.2 1-.3 1.5-.3 2.5 0 4.5 1.7 4.5 4.5" /></svg>
                <p className="flex-1 text-base font-extrabold text-[#0A6B36]">Total: {linhas.length}{termoD ? ` de ${base.size}` : ""} {linhas.length === 1 ? "município" : "municípios"} <span className="font-semibold text-brand-dark/70">· {fmt(totalEscolas)} escolas</span></p>
                <button type="button" onClick={() => setVerDetalhes(false)} className="rounded-full border-2 border-[#0A6B36] bg-white px-5 py-1.5 text-sm font-bold text-[#0A6B36] hover:bg-[#E3F4EA]">Fechar</button>
              </div>
            </div>
          </div>
        );
      })()}
      {aberto && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-3 sm:p-6" onClick={() => setAberto(null)}>
          <div className="w-full max-w-4xl max-h-[95vh] overflow-y-auto bg-white rounded-2xl shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="bg-black">
              <PreviewLink
                link={linkDo(aberto)}
                className="w-full h-[55vh] !rounded-none !border-0"
                fallback={
                  <a href={normalizarLink(linkDo(aberto)) ?? undefined} target="_blank" rel="noreferrer" className="flex h-48 items-center justify-center text-white underline">
                    Abrir em nova aba
                  </a>
                }
              />
            </div>
            <div className="p-5 sm:p-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <span className="rounded-full bg-brand-light/10 px-2.5 py-0.5 text-xs font-semibold text-brand-light">{rotuloTipo(aberto)}</span>
                  {aberto.acoes_pedagogicas?.nome && (
                    <span className="ml-2 rounded-full bg-black/5 px-2.5 py-0.5 text-xs font-semibold text-brand-dark/85">{aberto.acoes_pedagogicas.nome}{aberto.subtipo ? ` · ${aberto.subtipo}` : ""}</span>
                  )}
                  <h3 className="mt-2 text-xl font-bold">{tituloDe(aberto)}</h3>
                  <p className="text-sm text-brand-dark/80 mt-1">
                    <strong>{nomeMunicipio(aberto.municipio_id)} (CE)</strong>
                    {aberto.escolas?.nome && <> · {aberto.escolas.nome}</>}
                    {" · "}📅 {formatarData(aberto.data_realizacao)}
                  </p>
                </div>
                <button onClick={() => setAberto(null)} className="text-2xl leading-none text-brand-dark/60 hover:text-brand-dark" aria-label="Fechar">×</button>
              </div>
              {aberto.descricao && (
                <div className="mt-5 rounded-xl bg-[#f4f8f3] p-4 sm:p-5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-brand-light mb-2">Sobre a ação</p>
                  <p className="text-[0.9375rem] leading-relaxed text-brand-dark/90 whitespace-pre-line">{aberto.descricao}</p>
                </div>
              )}
              <div className="mt-5 flex flex-wrap items-center gap-4">
                <button
                  onClick={() => curtir(aberto)}
                  disabled={curtidos.has(aberto.id)}
                  className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold border ${curtidos.has(aberto.id) ? "border-rose-200 bg-rose-50 text-rose-600" : "border-black/10 hover:bg-rose-50 hover:text-rose-600"}`}
                >
                  {curtidos.has(aberto.id) ? "❤️ Curtido" : "🤍 Curtir"} · {aberto.curtidas}
                </button>
                <span className="text-sm text-brand-dark/75">👁️ {formatarNumero(aberto.visualizacoes)} visualizações</span>
                <span className="inline-flex flex-wrap items-center gap-2">
                  <button onClick={() => compartilhar(aberto, "whatsapp")} className="inline-flex items-center gap-1.5 rounded-full bg-[#25D366] px-4 py-2 text-sm font-semibold text-white hover:brightness-95">WhatsApp</button>
                  <button onClick={() => compartilhar(aberto, "copiar")} className="inline-flex items-center gap-1.5 rounded-full border border-black/10 px-4 py-2 text-sm font-semibold hover:bg-black/5">{copiado === aberto.id ? "✓ Link copiado" : "🔗 Copiar link"}</button>
                </span>
                <a href={normalizarLink(linkDo(aberto)) ?? undefined} target="_blank" rel="noreferrer" className="ml-auto text-sm font-medium text-brand-light hover:underline">
                  Abrir em nova aba ↗
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ================================================================
// Peças pequenas
// ================================================================
// Colunas da grade "Todas as ações" em cada largura de tela: 2 (celular), 3 (sm), 4 (md), 5 (lg), 7 (2xl)
const COLUNAS = [2, 3, 4, 5, 7];
// classes escritas por extenso para o Tailwind enxergar
const MOSTRA_A_PARTIR_DE = ["flex", "sm:flex", "md:flex", "lg:flex", "2xl:flex"];
const ESCONDE_A_PARTIR_DE = ["hidden", "sm:hidden", "md:hidden", "lg:hidden", "2xl:hidden"];

// Item i aparece só se couber na primeira fileira daquela largura de tela
function classeUmaFileira(i: number) {
  const primeiro = COLUNAS.findIndex((c) => c > i);
  if (primeiro === 0) return "flex";
  return primeiro === -1 ? "hidden" : `hidden ${MOSTRA_A_PARTIR_DE[primeiro]}`;
}

// O botão "Ver todas" some quando todos os itens já cabem na primeira fileira
function classeBotaoUmaFileira(total: number) {
  const primeiro = COLUNAS.findIndex((c) => c >= total);
  if (primeiro === -1) return "";
  return ESCONDE_A_PARTIR_DE[primeiro];
}

const CARTAO = "rounded-2xl bg-white border border-black/5 shadow-sm p-4 sm:p-5";

function Filtro({ icone, valor, onChange, children, desativado, dica }: { icone: string; valor: string; onChange: (v: string) => void; children: React.ReactNode; desativado?: boolean; dica?: string }) {
  return (
    <label title={dica} className={`relative inline-flex items-center rounded-lg border bg-white shadow-sm ${desativado ? "opacity-55" : ""} ${valor ? "border-brand-light/50 ring-1 ring-brand-light/20" : "border-black/10"}`}>
      <span className="pointer-events-none absolute left-3 text-sm" aria-hidden>{icone}</span>
      <select value={valor} disabled={desativado} onChange={(e) => onChange(e.target.value)} className="appearance-none bg-transparent pl-10 pr-9 py-2.5 text-base font-medium focus:outline-none min-w-[16rem] max-w-[22rem] disabled:cursor-not-allowed">
        {children}
      </select>
      <span className="pointer-events-none absolute right-3 text-xs text-brand-dark/60" aria-hidden>▾</span>
    </label>
  );
}

// Botão "Conheça o projeto": verde escuro, lâmpada num círculo à esquerda, seta à direita e faíscas em volta
function BotaoConheca() {
  return (
    <span className="relative mt-3 inline-block px-3 py-1">
      <span aria-hidden="true" className="pointer-events-none absolute inset-0">
        <span className="absolute -right-1 top-0 h-3 w-0.5 rotate-[35deg] rounded bg-[#145a41]/60" />
        <span className="absolute right-3 -top-1 h-3 w-0.5 rotate-[-20deg] rounded bg-[#145a41]/60" />
        <span className="absolute -left-1 bottom-0 h-3 w-0.5 rotate-[-35deg] rounded bg-[#145a41]/60" />
        <span className="absolute left-3 -bottom-1 h-3 w-0.5 rotate-[20deg] rounded bg-[#145a41]/60" />
      </span>
      <a
        href="/galeria/sobre"
        className="relative inline-flex items-center gap-3 rounded-full bg-[#145a41] py-2.5 pl-5 pr-5 text-base font-bold text-white shadow-md shadow-[#145a41]/30 transition hover:-translate-y-0.5 hover:bg-[#0f4a35]"
      >
        <BookOpenIcon className="h-6 w-6" />
        Conheça o projeto
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M9 6l6 6-6 6" />
        </svg>
      </a>
    </span>
  );
}

// Etiqueta de cada valor humano, com ícone e a cor do valor
function PilulaValor({ nome }: { nome: string }) {
  const estilos: Record<string, { fundo: string; borda: string; cor: string; desenho: React.ReactNode }> = {
    "Paz": { fundo: "#EFE7FA", borda: "#D9C8F2", cor: "#6D4AA0", desenho: <><circle cx="12" cy="12" r="9" /><path d="M12 3v18M12 12l-6.4 6.4M12 12l6.4 6.4" /></> },
    "Amor": { fundo: "#FDE9EA", borda: "#F7C6CA", cor: "#C21F2B", desenho: <path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2 4 4 0 0 1 7 2c0 5.5-7 10-7 10z" /> },
    "Verdade": { fundo: "#E4F4DF", borda: "#C3E3B9", cor: "#1F7A3A", desenho: <><circle cx="12" cy="12" r="9" /><path d="m8 12.5 2.8 2.8L16.5 9.5" /></> },
    "Ação correta": { fundo: "#FFF4C7", borda: "#F4E08A", cor: "#8A6A00", desenho: <><circle cx="12" cy="12" r="9" /><path d="m12 7.5 1.4 3 3.2.4-2.4 2.2.7 3.2-2.9-1.7-2.9 1.7.7-3.2-2.4-2.2 3.2-.4z" /></> },
    "Não violência": { fundo: "#E3EEFB", borda: "#BFD7F4", cor: "#1B4F9C", desenho: <><path d="M12 3 4.5 6v6c0 4.6 3.2 7.6 7.5 9 4.3-1.4 7.5-4.4 7.5-9V6z" /><path d="m9 12 2.2 2.2L15.5 10" /></> },
  };
  const e = estilos[nome] ?? estilos["Paz"];
  return (
    <li className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-bold" style={{ background: e.fundo, borderColor: e.borda, color: e.cor }}>
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{e.desenho}</svg>
      {nome}
    </li>
  );
}

function Numero({ icone, rotulo, valor, percentual, detalhe, cor }: { icone: string; rotulo: string; valor: number; percentual?: number; detalhe?: string; cor: string }) {
  const fmt = (v: number) => (v > 0 && v < 0.1 ? "<0,1" : v.toLocaleString("pt-BR", { maximumFractionDigits: v < 10 ? 1 : 0 }));
  return (
    <div className="relative overflow-hidden rounded-2xl border border-black/5 bg-white p-4 shadow-sm">
      <span className="absolute inset-y-0 left-0 w-1.5" style={{ background: cor }} aria-hidden />
      <div className="flex items-center gap-3 pl-1">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-2xl" style={{ background: `${cor}22` }} aria-hidden>{icone}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-brand-dark/75">{rotulo}</p>
          <p className="flex flex-wrap items-baseline gap-x-2 leading-tight">
            <span className="text-3xl font-extrabold text-brand-dark">{valor.toLocaleString("pt-BR")}</span>
            {percentual !== undefined && <span className="text-base font-bold" style={{ color: cor }}>{fmt(percentual)}%</span>}
          </p>
        </div>
      </div>
      {percentual !== undefined && (
        <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-black/10 pl-0" role="progressbar" aria-valuenow={Math.round(percentual)} aria-valuemin={0} aria-valuemax={100} aria-label={`${rotulo}: ${fmt(percentual)}%`}>
          <div className="h-full rounded-full" style={{ width: `${Math.max(percentual, percentual > 0 ? 2 : 0)}%`, background: cor }} />
        </div>
      )}
      {detalhe && <p className="mt-2 pl-1 text-xs text-brand-dark/70">{detalhe}</p>}
    </div>
  );
}

function TotalMapa({ cor, rotulo, valor }: { cor: string; rotulo: string; valor?: number }) {
  return (
    <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-2.5">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full" style={{ background: `${cor}26` }} aria-hidden>
        <span className="h-2.5 w-2.5 rounded-full" style={{ background: cor }} />
      </span>
      <dt className="text-xs font-medium text-brand-dark">{rotulo}</dt>
      <dd className="min-w-[2rem] text-xs font-semibold tabular-nums text-brand-dark/80">
        ({valor == null ? "—" : valor.toLocaleString("pt-BR")})
      </dd>
    </div>
  );
}

function Dado({ icone, rotulo, valor }: { icone: string; rotulo: string; valor: string | number }) {
  return (
    <div className="flex items-start gap-2.5">
      <span aria-hidden>{icone}</span>
      <div>
        <dt className="text-xs text-brand-dark/65">{rotulo}</dt>
        <dd className="font-bold">{valor}</dd>
      </div>
    </div>
  );
}

function Local({ doc, municipio, className = "", pequeno }: { doc: DocumentoGaleria; municipio: string; className?: string; pequeno?: boolean }) {
  return (
    <div className={`${pequeno ? "text-[0.6875rem]" : "text-xs"} text-brand-dark/75 ${className}`}>
      <p className="line-clamp-1">📍 {municipio ? `${municipio} (CE)` : "Ceará"}</p>
      {doc.escolas?.nome && <p className="line-clamp-1">🏫 {doc.escolas.nome}</p>}
      {doc.acoes_pedagogicas?.nome && <p className="line-clamp-1">🎒 {doc.acoes_pedagogicas.nome}</p>}
    </div>
  );
}

function Contadores({ doc, curtido }: { doc: DocumentoGaleria; curtido: boolean }) {
  return (
    <>
      <span className={`inline-flex items-center gap-1 ${curtido ? "text-rose-600" : ""}`}>{curtido ? "❤️" : "🤍"} {formatarNumero(doc.curtidas)}</span>
      <span className="inline-flex items-center gap-1">👁️ {formatarNumero(doc.visualizacoes)}</span>
    </>
  );
}

// Até 5 registros em mosaico (2 quadrados, 1 largo, 2 quadrados), como na vitrine de referência
function Mosaico({ docs, onAbrir }: { docs: DocumentoGaleria[]; onAbrir: (doc: DocumentoGaleria) => void }) {
  const n = docs.length;
  const larga = (i: number) => n === 1 || (i === 2 && (n === 3 || n === 5));
  return (
    <div className="grid h-full auto-rows-fr grid-cols-2 gap-1.5">
      {docs.map((doc, i) => (
        <button
          key={doc.id}
          type="button"
          onClick={() => onAbrir(doc)}
          aria-label={`Abrir ${tituloDe(doc)}`}
          className={`block h-full overflow-hidden rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-light ${larga(i) ? "col-span-2" : ""}`}
        >
          <Thumb doc={doc} semSelo className={`h-full w-full ${larga(i) ? "aspect-[2/1]" : "aspect-square"}`} />
        </button>
      ))}
    </div>
  );
}

function Thumb({ doc, className, grande, semSelo }: { doc: DocumentoGaleria; className: string; grande?: boolean; semSelo?: boolean }) {
  const candidatos = urlsMiniatura(doc);
  const [tentativa, setTentativa] = useState(0);
  const url = candidatos[tentativa];
  const video = ehVideo(doc);
  return (
    <span className={`relative block overflow-hidden bg-gradient-to-br from-brand-light/20 to-brand-light/5 ${className}`}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setTentativa((t) => t + 1)} className="absolute inset-0 w-full h-full object-cover" />
      ) : (
        <span className="absolute inset-0 flex items-center justify-center text-3xl">{video ? "🎬" : "🖼️"}</span>
      )}
      {video && url && (
        <span className="absolute inset-0 flex items-center justify-center">
          <span className={`${grande ? "w-12 h-12 text-xl" : semSelo ? "w-6 h-6 text-[0.625rem]" : "w-9 h-9 text-sm"} rounded-full bg-black/55 text-white flex items-center justify-center`}>▶</span>
        </span>
      )}
      {!semSelo && (
        <span className={`absolute ${grande ? "bottom-2 left-2" : "bottom-1.5 right-1.5"} rounded-full bg-brand/90 px-2 py-0.5 text-[0.625rem] font-semibold text-white`}>
          {video ? "▶ " : ""}{rotuloTipo(doc)}
        </span>
      )}
    </span>
  );
}

// ================================================================
function ehVideo(doc: DocumentoGaleria) {
  return /v[ií]deo/i.test(doc.tipos_documento?.nome ?? "");
}
function rotuloTipo(doc: DocumentoGaleria) {
  const nome = doc.tipos_documento?.nome ?? "Outros";
  if (/v[ií]deo/i.test(nome)) return "Vídeo";
  if (/imag|foto/i.test(nome)) return "Imagem";
  return nome;
}
function chaveData(d: DocumentoGaleria) {
  return `${d.data_realizacao ?? ""}|${d.publicado_galeria_em ?? ""}`;
}
function linkDo(doc: DocumentoGaleria) {
  return doc.drive_file_link || (doc.drive_file_id ? `https://drive.google.com/file/d/${doc.drive_file_id}/view` : doc.link_externo) || null;
}
function tituloDe(doc: DocumentoGaleria) {
  return doc.acao_evento || doc.acoes_pedagogicas?.nome || doc.descricao?.split("\n")[0]?.slice(0, 80) || doc.tipos_documento?.nome || "Publicação";
}
function normalizar(texto?: string | null) {
  return (texto ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}
function formatarData(data?: string | null) {
  if (!data) return "";
  const [ano, mes, dia] = data.slice(0, 10).split("-");
  return `${dia}/${mes}/${ano}`;
}
function formatarNumero(n: number) {
  if ((n ?? 0) >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(".", ",")} mil`;
  return String(n ?? 0);
}
