"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { EscolaParticipante, apiGet } from "@/lib/api";
import { MapPinIcon } from "@/components/icons";

type MunicipioMapa = { id: number; nome: string; d: string; cx: number; cy: number };
type DadosMapa = {
  largura: number;
  altura: number;
  projecao: { lon0: number; lat1: number; kx: number; escala: number; margem: number };
  municipios: MunicipioMapa[];
};

export type MunicipioResumoMapa = {
  id: number | string;
  nome: string;
  total_documentos?: number;
  escolas_total: number;
  escolas_participantes: number;
};

type Props = {
  municipios: MunicipioResumoMapa[];
  escolas: EscolaParticipante[];
  numeros?: Record<string, { professores: number; alunos: number; infantil_3?: number; infantil_4?: number; infantil_5?: number }> | null; // se vier pronto (Apoiador de Relatórios), não consulta a rota do administrador
  compacto?: boolean; // versão menor para caber ao lado de outro quadro (legenda por cima, mapa mais baixo)
};

const COR_SEM_PARTICIPACAO = "#D9DDDB";
const COR_PARTICIPANTE = "#7CC49A";
const COR_PIN = "#0A7A3E";
const COR_SITUACAO = { aprovada: "#0A7A3E", enviada: "#E0A100", rascunho: "#8A94A0" } as const;
const COR_ESCOLA_MIN = [134, 196, 145]; // verde médio
const COR_ESCOLA_MAX = [30, 70, 50]; // brand (#1E4632)

function corPorEscolas(qtd: number, maximo: number) {
  const t = maximo <= 1 ? 1 : Math.sqrt((qtd - 1) / (maximo - 1));
  const c = COR_ESCOLA_MIN.map((v, i) => Math.round(v + (COR_ESCOLA_MAX[i] - v) * t));
  return `rgb(${c.join(",")})`;
}

type Destaque =
  | { tipo: "municipio"; nome: string; escolas: number; escolasTotal: number; documentos: number }
  | { tipo: "escola"; nome: string; municipio: string; documentos: number; programas: string[] };

export default function MapaMunicipios({ municipios, escolas, compacto = false, numeros: numerosProp }: Props) {
  const router = useRouter();
  const [mapa, setMapa] = useState<DadosMapa | null>(null);
  const [erro, setErro] = useState(false);
  const [mostrarEscolas, setMostrarEscolas] = useState(true);
  const [destaque, setDestaque] = useState<Destaque | null>(null);
  // município escolhido com o clique: fica aberto com escolas, professores e alunos
  const [fixoId, setFixoId] = useState<number | null>(null);
  const [numeros, setNumeros] = useState<Record<string, { professores: number; alunos: number; infantil_3?: number; infantil_4?: number; infantil_5?: number }>>({});
  // situação da adesão por município (a mais avançada): aprovada > enviada (em análise) > rascunho
  const [situacao, setSituacao] = useState<Record<number, "aprovada" | "enviada" | "rascunho">>({});
  useEffect(() => {
    apiGet("/api/admin/adesoes")
      .then((r) => {
        const lista = (Array.isArray(r) ? r : r?.adesoes ?? []) as { municipio_id?: number | null; status?: string }[];
        const ordem: Record<string, number> = { rascunho: 1, enviada: 2, aprovada: 3 };
        const mapaSit: Record<number, "aprovada" | "enviada" | "rascunho"> = {};
        lista.forEach((a) => {
          if (a.municipio_id == null || !a.status || !ordem[a.status]) return;
          const atual = mapaSit[a.municipio_id];
          if (!atual || ordem[a.status] > ordem[atual]) mapaSit[a.municipio_id] = a.status as "aprovada" | "enviada" | "rascunho";
        });
        setSituacao(mapaSit);
      })
      .catch(() => null);
  }, []);
  useEffect(() => {
    if (numerosProp !== undefined) { if (numerosProp) setNumeros(numerosProp); return; }
    apiGet("/api/admin/municipios-numeros").then((r) => setNumeros(r?.por_municipio ?? {})).catch(() => null);
  }, [numerosProp]);

  useEffect(() => {
    fetch("/mapa-ceara.json")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setMapa)
      .catch(() => setErro(true));
  }, []);

  const dadosPorId = useMemo(() => {
    const m = new Map<number, MunicipioResumoMapa>();
    municipios.forEach((municipio) => m.set(Number(municipio.id), municipio));
    return m;
  }, [municipios]);

  const maxEscolas = useMemo(
    () => Math.max(1, ...municipios.map((m) => m.escolas_participantes || 0)),
    [municipios]
  );

  const escolasVisiveis = useMemo(
    () => escolas.filter((e) => dadosPorId.has(Number(e.municipio_id)) && e.latitude != null && e.longitude != null),
    [escolas, dadosPorId]
  );

  // situação final de cada município com pin: aderiu (tem escolas), em análise ou rascunho
  const situacaoDe = (id: number): "aprovada" | "enviada" | "rascunho" | null => {
    if ((dadosPorId.get(id)?.escolas_total ?? 0) > 0) return "aprovada";
    return situacao[id] === "enviada" || situacao[id] === "rascunho" ? situacao[id] : null;
  };
  const destaquesFixos = useMemo(() => {
    if (!mapa) return [];
    return mapa.municipios.filter((g) => {
      if ((dadosPorId.get(g.id)?.escolas_total ?? 0) > 0) return true;
      return situacao[g.id] === "enviada" || situacao[g.id] === "rascunho";
    });
  }, [mapa, dadosPorId, situacao]);
  // posição dos nomes: se dois nomes se encostam, o segundo sobe um degrau
  const rotulos = useMemo(() => {
    const fs = 17;
    const colocados: { x0: number; x1: number; y: number }[] = [];
    return [...destaquesFixos].sort((a, b) => a.cx - b.cx).map((g) => {
      const w = g.nome.length * fs * 0.6;
      const x0 = g.cx - w / 2;
      const x1 = g.cx + w / 2;
      let y = g.cy - 56;
      while (colocados.some((c) => x0 < c.x1 + 2 && x1 > c.x0 - 2 && Math.abs(y - c.y) < fs + 1)) y -= fs + 2;
      colocados.push({ x0, x1, y });
      return { g, y, fs };
    });
  }, [destaquesFixos]);
  const contagem = { aprovada: 0, enviada: 0, rascunho: 0 };
  destaquesFixos.forEach((g) => { const st = situacaoDe(g.id); if (st) contagem[st] += 1; });

  function projetar(lat: number, lon: number) {
    const p = mapa!.projecao;
    return {
      x: p.margem + (lon - p.lon0) * p.kx * p.escala,
      y: p.margem + (p.lat1 - lat) * p.escala,
    };
  }

  const totalMunicipiosMapa = mapa?.municipios.length ?? 0;
  const participantes = municipios.filter((m) => (m.escolas_participantes ?? 0) > 0).length;
  const coberturaPct = totalMunicipiosMapa ? Math.round((participantes / totalMunicipiosMapa) * 1000) / 10 : 0;

  const nomePorId = useMemo(() => {
    const m = new Map<number, string>();
    mapa?.municipios.forEach((g) => m.set(g.id, g.nome));
    return m;
  }, [mapa]);

  // escala gráfica: 100 km em pixels do viewBox
  const px100km = mapa ? (100 / 111.32) * mapa.projecao.escala : 0;

  return (
    <div className="flex flex-col rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
      <div className="mb-3 flex items-center gap-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#12A04A] text-white shadow-sm">
          <MapPinIcon className="h-5 w-5" />
        </span>
        <div>
          <h2 className="text-lg font-extrabold text-[#0A6B36]">Adesão dos municípios ao Programa</h2>
          <p className="text-xs text-brand-dark/65">Clique em um pin verde para ver escolas, professores e alunos.</p>
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-3">
        <div className={`order-1 relative min-w-0 flex-1 ${compacto ? "min-h-[220px]" : "min-h-[260px] md:pl-52"}`}>
        <div className={`relative z-10 mb-2 flex w-fit ${compacto ? "flex-row flex-wrap gap-x-4 gap-y-1" : "flex-col gap-1.5 md:absolute md:left-2 md:top-[38%] md:mb-0"} rounded-xl border border-black/5 bg-white/90 px-3 py-2 text-xs text-brand-dark/90 shadow-sm`}>
          <span className="flex items-center gap-1.5">
            <svg viewBox="-10 -30 20 31" className="h-4 w-3" aria-hidden><path d="M0,0 C-5,-8 -10,-12 -10,-19 a10,10 0 1 1 20,0 c0,7 -5,11 -10,19 z" fill={COR_SITUACAO.aprovada} /><circle cx={0} cy={-19} r={4} fill="#fff" /></svg>
            Aderiu ao Programa <b>({contagem.aprovada})</b>
          </span>
          <span className="flex items-center gap-1.5">
            <svg viewBox="-10 -30 20 31" className="h-4 w-3" aria-hidden><path d="M0,0 C-5,-8 -10,-12 -10,-19 a10,10 0 1 1 20,0 c0,7 -5,11 -10,19 z" fill={COR_SITUACAO.enviada} /><circle cx={0} cy={-19} r={4} fill="#fff" /></svg>
            Em análise <b>({contagem.enviada})</b>
          </span>
          <span className="flex items-center gap-1.5">
            <svg viewBox="-10 -30 20 31" className="h-4 w-3" aria-hidden><path d="M0,0 C-5,-8 -10,-12 -10,-19 a10,10 0 1 1 20,0 c0,7 -5,11 -10,19 z" fill={COR_SITUACAO.rascunho} /><circle cx={0} cy={-19} r={4} fill="#fff" /></svg>
            Em andamento <b>({contagem.rascunho})</b>
          </span>
        </div>

        {erro && <p className="text-sm text-status-pendente">Não foi possível carregar o mapa.</p>}
        {!mapa && !erro && <p className="text-sm text-brand-dark/75">Carregando mapa...</p>}

        {mapa && (
          <svg
            viewBox={`-20 -80 ${mapa.largura + 40} ${mapa.altura + 80}`}
            className={`mx-auto h-full w-full ${compacto ? "max-h-[340px]" : "max-h-[460px]"}`}
            role="img"
            aria-label="Mapa do Ceará com as escolas participantes por município"
            onMouseLeave={() => setDestaque(null)}
          >
            <g>
              {mapa.municipios.map((g) => {
                const dados = dadosPorId.get(g.id);
                const escolasPart = dados?.escolas_participantes ?? 0;
                const docs = dados?.total_documentos ?? 0;
                const cor = COR_SEM_PARTICIPACAO; // só o pin marca quem participa
                const clicavel = (dados?.escolas_total ?? 0) > 0;
                return (
                  <path
                    key={g.id}
                    d={g.d}
                    fill={cor}
                    stroke="#ffffff"
                    strokeWidth={0.7}
                    strokeLinejoin="round"
                    className={`transition-opacity hover:opacity-80 ${clicavel ? "cursor-pointer" : ""}`}
                    onMouseEnter={() =>
                      setDestaque({
                        tipo: "municipio",
                        nome: g.nome,
                        escolas: escolasPart,
                        escolasTotal: dados?.escolas_total ?? 0,
                        documentos: docs,
                      })
                    }
                    onClick={() => clicavel && setFixoId(g.id)}
                  />
                );
              })}
            </g>

            <g>
              {destaquesFixos.map((g) => {
                const d = dadosPorId.get(g.id);
                return (
                  <g
                    key={g.id}
                    transform={`translate(${g.cx}, ${g.cy}) scale(1.6)`}
                    className="cursor-pointer"
                    onMouseEnter={() => setDestaque({ tipo: "municipio", nome: g.nome, escolas: d?.escolas_participantes ?? 0, escolasTotal: d?.escolas_total ?? 0, documentos: d?.total_documentos ?? 0 })}
                    onClick={() => setFixoId(g.id)}
                  >
                    <ellipse cx={0} cy={1} rx={5} ry={2} fill="#000" opacity={0.2} />
                    <path d="M0,0 C-5,-8 -10,-12 -10,-19 a10,10 0 1 1 20,0 c0,7 -5,11 -10,19 z" fill={COR_SITUACAO[situacaoDe(g.id) ?? "aprovada"]} stroke="#ffffff" strokeWidth={1.6} />
                    <circle cx={0} cy={-19} r={4} fill="#ffffff" />
                  </g>
                );
              })}
            </g>

            <g pointerEvents="none">
              {rotulos.map(({ g, y, fs }) => (
                <text
                  key={g.id}
                  x={g.cx}
                  y={y}
                  textAnchor="middle"
                  fontSize={fs}
                  fontWeight={700}
                  fill="#122E20"
                  stroke="#ffffff"
                  strokeWidth={3}
                  paintOrder="stroke"
                >
                  {g.nome}
                </text>
              ))}
            </g>

            {/* norte e escala */}
            <g transform={`translate(24, ${mapa.altura - 70})`} fill="#122E20" fontSize={11}>
              <text x={0} y={0} textAnchor="middle" fontWeight={600}>N</text>
              <path d="M0,4 L-6,20 L0,16 L6,20 Z" />
              <g transform="translate(-6, 42)">
                <rect x={0} y={0} width={px100km / 2} height={5} fill="#122E20" />
                <rect x={px100km / 2} y={0} width={px100km / 2} height={5} fill="#ffffff" stroke="#122E20" strokeWidth={1} />
                <text x={0} y={18} textAnchor="middle">0</text>
                <text x={px100km / 2} y={18} textAnchor="middle">50</text>
                <text x={px100km} y={18} textAnchor="middle">100 km</text>
              </g>
            </g>
          </svg>
        )}

        {(() => {
          const id = fixoId ?? (destaque?.tipo === "municipio" ? mapa?.municipios.find((g) => g.nome === destaque.nome)?.id ?? null : null);
          if (id == null) return null;
          const g = mapa?.municipios.find((x) => x.id === id);
          const d = dadosPorId.get(id);
          if (!g || !d || (d.escolas_total ?? 0) <= 0) return null;
          const n = numeros[String(id)];
          const fixo = fixoId === id;
          return (
            <div className={`relative mx-auto mt-3 w-[380px] max-w-full md:absolute md:right-2 md:top-2 md:mt-0 md:max-w-[calc(100%-1rem)] rounded-2xl border border-[#BFE3CB] bg-white/95 p-3 text-xs shadow-lg lg:right-[3%] lg:top-6 ${fixo ? "" : "pointer-events-none"}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-brand-dark/60"><MapPinIcon className="h-3.5 w-3.5 text-[#12A04A]" />Município selecionado</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <p className="text-lg font-extrabold leading-tight text-[#0A6B36]">{g.nome}</p>
                    <span className="rounded-full bg-[#DDF3E4] px-2 py-0.5 text-[11px] font-bold text-[#0A6B36]">Participante ✓</span>
                  </div>
                </div>
                {fixo && <button type="button" onClick={() => setFixoId(null)} aria-label="Fechar" className="-mr-1 -mt-1 rounded p-1 text-brand-dark/60 hover:bg-black/5">✕</button>}
              </div>
              <div className="mt-2 grid grid-cols-3 gap-1.5">
                {([["Escolas", String(d.escolas_total).padStart(2, "0"), <span key="e"><svg viewBox="0 0 24 24" className="h-5 w-5 text-[#12A04A]" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M3 21h18M5 21V10l7-5 7 5v11M9 21v-5h6v5" /></svg></span>], ["Professores", n ? n.professores.toLocaleString("pt-BR") : "—", <span key="p"><svg viewBox="0 0 24 24" className="h-5 w-5 text-[#12A04A]" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="3" y="4" width="18" height="12" rx="1.5" /><path d="M8 20h8M12 16v4" /></svg></span>], ["Alunos", n ? n.alunos.toLocaleString("pt-BR") : "—", <span key="a"><svg viewBox="0 0 24 24" className="h-5 w-5 text-[#12A04A]" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden><circle cx="9" cy="8" r="3" /><circle cx="17" cy="9" r="2.4" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M15 14.5c3 0 6 1.7 6 5" /></svg></span>]] as const).map(([rot, val, ico]) => (
                  <div key={rot} className="rounded-xl bg-[#F1FAF4] px-2 py-1.5 text-center">
                    <span className="flex justify-center">{ico}</span>
                    <p className="mt-0.5 text-lg font-extrabold leading-none text-[#0A6B36]">{val}</p>
                    <p className="mt-0.5 text-[11px] text-brand-dark/70">{rot}</p>
                  </div>
                ))}
              </div>
              <div className="mt-2 rounded-xl border border-[#E1EFE5] px-3 py-2">
                <p className="mb-1 flex items-center gap-1.5 text-[11px] font-extrabold text-brand-dark"><svg viewBox="0 0 24 24" className="h-5 w-5 text-[#12A04A]" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M2 10l10-5 10 5-10 5z" /><path d="M6 12v5c0 1.5 3 3 6 3s6-1.5 6-3v-5" /></svg>Distribuição dos alunos</p>
                {([["Infantil 3", n?.infantil_3], ["Infantil 4", n?.infantil_4], ["Infantil 5", n?.infantil_5]] as const).map(([nome, v]) => (
                  <div key={nome} className="flex items-center justify-between border-t border-[#E9F2EC] py-0.5 first:border-t-0">
                    <span className="text-[11px] text-brand-dark/80">{nome}</span>
                    <span className="text-xs font-extrabold text-brand-dark">{v != null ? v.toLocaleString("pt-BR") : "—"}</span>
                  </div>
                ))}
              </div>
              {fixo && <Link href={`/municipios/${id}`} className="mt-2 block rounded-xl bg-[#0A7A3E] py-1.5 text-center text-xs font-bold text-white hover:brightness-110">Abrir município →</Link>}
            </div>
          );
        })()}
        </div>
      </div>
    </div>
  );
}

function Legenda({ cor, texto }: { cor: string; texto: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: cor }} />
      {texto}
    </span>
  );
}
