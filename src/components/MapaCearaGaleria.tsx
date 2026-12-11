"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EscolaParticipanteGaleria } from "@/lib/api";

type MunicipioMapa = { id: number; nome: string; d: string; cx: number; cy: number };
type DadosMapa = {
  largura: number;
  altura: number;
  projecao: { lon0: number; lat1: number; kx: number; escala: number; margem: number };
  municipios: MunicipioMapa[];
};
type Vista = { k: number; tx: number; ty: number };

type Props = {
  municipiosParticipantes: Set<number>;
  /** município selecionado: fica destacado em dourado */
  destaqueId?: number | null;
  /** município escolhido: o mapa dá zoom nele. Quando volta a ser null, o mapa volta ao Ceará inteiro */
  focoId?: number | null;
  /** muda de valor quando a página pede para voltar à visão geral */
  resetSinal?: number;
  escolas: EscolaParticipanteGaleria[];
  /** número de ações de cada município (aparece dentro do marcador) */
  contagem?: Record<number, number>;
  onClicarMunicipio: (id: number) => void;
  /** cartão mostrado sobre o mapa ao passar o mouse num município participante */
  cartaoMunicipio?: (id: number, nome: string) => React.ReactNode;
  /** o visitante pediu para ver o Ceará inteiro (botão ⟲): a página limpa o município escolhido */
  onVerCearaInteiro?: () => void;
  /** não é mais usado (o mapa não mostra pins), mantido para não quebrar quem chama */
  onClicarEscola?: (escola: EscolaParticipanteGaleria) => void;
  className?: string;
};

export const COR_PARTICIPANTE = "#12803F"; // município participante
export const COR_PARTICIPANTE_FORTE = "#157A41"; // ao passar o mouse
export const COR_SELECIONADO = "#F5B301"; // município escolhido
const COR_NEUTRA = "#EAF3E4"; // município que ainda não participa (verde-claro)
const COR_DIVISA = "#5FA777"; // divisa dos participantes
const COR_DIVISA_NEUTRA = "#B7CDB4";
const COR_CONTORNO = "#1F5A38"; // linha escura em volta de todo o Ceará

const ZOOM_MAX = 14;
const VISTA_INICIAL: Vista = { k: 1, tx: 0, ty: 0 };

export default function MapaCearaGaleria({
  municipiosParticipantes,
  focoId = null,
  destaqueId = null,
  resetSinal = 0,
  escolas,
  contagem,
  onClicarMunicipio,
  cartaoMunicipio,
  onVerCearaInteiro,
  className = "h-[300px]",
}: Props) {
  const [mapa, setMapa] = useState<DadosMapa | null>(null);
  const [dica, setDica] = useState<{ texto: string; id: number; x: number; y: number } | null>(null);
  const [vista, setVista] = useState<Vista>(VISTA_INICIAL);
  const [animando, setAnimando] = useState(false);
  const [ampliado, setAmpliado] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const caixaRef = useRef<HTMLDivElement>(null);
  const caminhos = useRef<Map<number, SVGPathElement>>(new Map());
  const ponteiros = useRef<Map<number, { x: number; y: number }>>(new Map());
  const arrasto = useRef<{ moveu: boolean; distPinca: number | null }>({ moveu: false, distPinca: null });
  const vistaRef = useRef(vista);
  vistaRef.current = vista;

  useEffect(() => {
    fetch("/mapa-ceara.json").then((r) => r.json()).then(setMapa).catch(() => null);
  }, []);

  // ---------- utilidades de zoom ----------
  const limitar = useCallback(
    (v: Vista): Vista => {
      if (!mapa) return v;
      const k = Math.min(ZOOM_MAX, Math.max(1, v.k));
      const tx = Math.min(0, Math.max(mapa.largura - mapa.largura * k, v.tx));
      const ty = Math.min(0, Math.max(mapa.altura - mapa.altura * k, v.ty));
      return { k, tx, ty };
    },
    [mapa]
  );

  /** converte um ponto da tela para as coordenadas do SVG (sem zoom) */
  const paraSvg = useCallback((clientX: number, clientY: number) => {
    const svg = svgRef.current;
    const m = svg?.getScreenCTM();
    if (!svg || !m) return { x: 0, y: 0 };
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const r = pt.matrixTransform(m.inverse());
    return { x: r.x, y: r.y };
  }, []);

  const aplicar = useCallback(
    (v: Vista, suave = false) => {
      setAnimando(suave);
      setVista(limitar(v));
    },
    [limitar]
  );

  const zoomEm = useCallback(
    (cx: number, cy: number, fator: number, suave = false) => {
      const atual = vistaRef.current;
      const k = Math.min(ZOOM_MAX, Math.max(1, atual.k * fator));
      const r = k / atual.k;
      aplicar({ k, tx: cx - (cx - atual.tx) * r, ty: cy - (cy - atual.ty) * r }, suave);
    },
    [aplicar]
  );

  function zoomBotao(fator: number) {
    if (!mapa) return;
    zoomEm(mapa.largura / 2, mapa.altura / 2, fator, true);
  }

  const irParaMunicipio = useCallback(
    (id: number) => {
      const el = caminhos.current.get(id);
      if (!mapa || !el) return;
      const b = el.getBBox();
      const k = Math.min(10, Math.max(2.2, Math.min(mapa.largura / (b.width * 1.8), mapa.altura / (b.height * 1.8))));
      const cx = b.x + b.width / 2;
      const cy = b.y + b.height / 2;
      aplicar({ k, tx: mapa.largura / 2 - cx * k, ty: mapa.altura / 2 - cy * k }, true);
    },
    [mapa, aplicar]
  );

  const verCearaInteiro = useCallback(() => aplicar(VISTA_INICIAL, true), [aplicar]);

  // município escolhido fora do mapa (filtro, lista...) → zoom nele; sem escolha → visão geral
  useEffect(() => {
    if (!mapa) return;
    if (focoId == null) verCearaInteiro();
    else irParaMunicipio(focoId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focoId, mapa]);

  useEffect(() => {
    if (mapa && resetSinal) verCearaInteiro();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetSinal]);

  // ESC fecha a tela cheia
  useEffect(() => {
    if (!ampliado) return;
    const fechar = (e: KeyboardEvent) => e.key === "Escape" && setAmpliado(false);
    window.addEventListener("keydown", fechar);
    return () => window.removeEventListener("keydown", fechar);
  }, [ampliado]);

  // scroll do mouse = zoom (precisa ser listener não passivo para impedir a página de rolar)
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    function roda(e: WheelEvent) {
      e.preventDefault();
      const { x, y } = paraSvg(e.clientX, e.clientY);
      zoomEm(x, y, e.deltaY < 0 ? 1.25 : 1 / 1.25);
    }
    svg.addEventListener("wheel", roda, { passive: false });
    return () => svg.removeEventListener("wheel", roda);
  }, [mapa, paraSvg, zoomEm]);

  // ---------- arrastar (mouse/dedo) e pinça ----------
  function aoPressionar(e: React.PointerEvent) {
    ponteiros.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    arrasto.current = { moveu: false, distPinca: null };
  }
  function aoMover(e: React.PointerEvent) {
    const anterior = ponteiros.current.get(e.pointerId);
    if (!anterior) return;
    const atual = { x: e.clientX, y: e.clientY };
    ponteiros.current.set(e.pointerId, atual);
    const pts = Array.from(ponteiros.current.values());

    if (pts.length >= 2) {
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const meio = paraSvg((pts[0].x + pts[1].x) / 2, (pts[0].y + pts[1].y) / 2);
      if (arrasto.current.distPinca) zoomEm(meio.x, meio.y, dist / arrasto.current.distPinca);
      arrasto.current = { moveu: true, distPinca: dist };
      setDica(null);
      return;
    }

    const dx = atual.x - anterior.x;
    const dy = atual.y - anterior.y;
    if (!arrasto.current.moveu && Math.hypot(dx, dy) < 3) return;
    if (vistaRef.current.k <= 1) return; // sem zoom não há o que arrastar
    arrasto.current.moveu = true;
    setDica(null);
    // converte o deslocamento da tela para unidades do SVG
    const a = paraSvg(anterior.x, anterior.y);
    const b = paraSvg(atual.x, atual.y);
    const v = vistaRef.current;
    aplicar({ k: v.k, tx: v.tx + (b.x - a.x), ty: v.ty + (b.y - a.y) });
  }
  function aoSoltar(e: React.PointerEvent) {
    ponteiros.current.delete(e.pointerId);
    arrasto.current.distPinca = null;
  }
  /** cliques logo depois de arrastar não contam como clique */
  function clique(fn: () => void) {
    return () => {
      if (arrasto.current.moveu) return;
      fn();
    };
  }

  // ---------- dados ----------
  const escolasPorMunicipio = useMemo(() => {
    const m = new Map<number, number>();
    escolas.forEach((e) => e.municipio_id && m.set(e.municipio_id, (m.get(e.municipio_id) ?? 0) + 1));
    return m;
  }, [escolas]);

  function textoDica(id: number, nome: string) {
    const n = escolasPorMunicipio.get(id) ?? 0;
    return n > 0 ? `${nome} · ${n} ${n === 1 ? "escola" : "escolas"}` : nome;
  }
  function posicao(e: React.MouseEvent) {
    const caixa = caixaRef.current?.getBoundingClientRect();
    return { x: e.clientX - (caixa?.left ?? 0), y: e.clientY - (caixa?.top ?? 0) };
  }

  const nivelNome = useMemo(() => {
    if (!mapa) return new Map<number, number>();
    const lista = mapa.municipios.filter((m) => municipiosParticipantes.has(m.id)).sort((a, b) => a.cx - b.cx);
    const colocados: { x: number; nivel: number }[] = [];
    const res = new Map<number, number>();
    for (const m of lista) {
      let nivel = 0;
      while (colocados.some((c) => c.nivel === nivel && Math.abs(c.x - m.cx) < 85) && nivel < 3) nivel++;
      colocados.push({ x: m.cx, nivel });
      res.set(m.id, nivel);
    }
    return res;
  }, [mapa, municipiosParticipantes]);

  const { k, tx, ty } = vista;
  const mostrarNomes = k >= 2.2;

  const botao =
    "flex h-8 w-8 items-center justify-center rounded-lg border border-black/10 bg-white/95 text-base font-bold text-brand-dark shadow-sm hover:bg-brand-light/10 disabled:opacity-40 disabled:hover:bg-white";

  return (
    <div
      ref={caixaRef}
      className={ampliado ? "fixed inset-3 z-50 overflow-hidden rounded-2xl bg-[#FAFBFA] shadow-2xl ring-1 ring-black/10 sm:inset-6" : `relative h-full overflow-hidden rounded-2xl bg-[#FAFBFA] ${className}`}
    >
      {!mapa && <div className={`${className} flex items-center justify-center text-sm text-brand-dark/60`}>Carregando mapa...</div>}
      {mapa && (
        <svg
          ref={svgRef}
          viewBox={`-40 -60 ${mapa.largura + 80} ${mapa.altura + 60}`}
          preserveAspectRatio="xMidYMin meet"
          className={`absolute inset-x-0 bottom-0 top-16 h-[calc(100%-4rem)] w-full select-none overflow-visible ${k > 1 ? "cursor-grab active:cursor-grabbing" : ""}`}
          style={{ touchAction: k > 1 ? "none" : "pan-y" }}
          onPointerDown={aoPressionar}
          onPointerMove={aoMover}
          onPointerUp={aoSoltar}
          onPointerCancel={aoSoltar}
          onPointerLeave={aoSoltar}
          onMouseLeave={() => setDica(null)}
          role="img"
          aria-label="Mapa do Ceará com os municípios participantes em verde. Use a roda do mouse ou os botões para aproximar."
        >
          <defs>
            <linearGradient id="mar-grad" gradientUnits="userSpaceOnUse" x1="0" y1="-200" x2="0" y2="300">
              <stop offset="0" stopColor="#BDD9EC" />
              <stop offset="1" stopColor="#DCEAF4" />
            </linearGradient>
            <filter id="sombra-mapa" x="-15%" y="-15%" width="130%" height="135%">
              <feDropShadow dx="0" dy="5" stdDeviation="6" floodColor="#0B3D1E" floodOpacity="0.35" />
            </filter>
          </defs>
          <g
            style={{
              transform: `translate(${tx}px, ${ty}px) scale(${k})`,
              transformOrigin: "0 0",
              transition: animando ? "transform 0.45s ease" : "none",
            }}
            onTransitionEnd={() => setAnimando(false)}
          >
            {/* borda do Ceará: os municípios são desenhados duas vezes; esta camada fica por baixo e só a metade de fora da linha aparece */}
            <g pointerEvents="none">
              {mapa.municipios.map((m) => (
                <path key={`contorno-${m.id}`} d={m.d} fill="#9AA7A0" stroke="#4F6B5C" strokeWidth={3} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
              ))}
            </g>

            {mapa.municipios.map((m) => {
              const participou = municipiosParticipantes.has(m.id);
              const selecionado = destaqueId === m.id;
              return (
                <path
                  key={m.id}
                  ref={(el) => {
                    if (el) caminhos.current.set(m.id, el);
                  }}
                  d={m.d}
                  fill={selecionado ? "#F7D98A" : "#D9DDDC"}
                  stroke="#FFFFFF"
                  strokeWidth={0.7}
                  vectorEffect="non-scaling-stroke"
                  strokeLinejoin="round"
                  className={participou ? "cursor-pointer transition-colors duration-150 hover:fill-[#C9D2CF]" : ""}
                  style={selecionado ? { fill: "#F7D98A" } : undefined}
                  onMouseMove={(e) => participou && !arrasto.current.moveu && setDica({ texto: m.nome, id: m.id, ...posicao(e) })}
                  onMouseLeave={() => setDica(null)}
                  onClick={clique(() => {
                    if (!participou) return;
                    onClicarMunicipio(m.id);
                    irParaMunicipio(m.id);
                  })}
                />
              );
            })}

            {/* Marcadores redondos nos municípios participantes (número = ações), com o nome embaixo */}
            {mapa.municipios.filter((m) => municipiosParticipantes.has(m.id)).map((m) => {
              const sel = destaqueId === m.id;
              return (
                <g
                  key={`pin-${m.id}`}
                  transform={`translate(${m.cx} ${m.cy}) scale(${1 / k})`}
                  className="cursor-pointer"
                  onMouseMove={(e) => !arrasto.current.moveu && setDica({ texto: m.nome, id: m.id, ...posicao(e) })}
                  onMouseLeave={() => setDica(null)}
                  onClick={clique(() => { onClicarMunicipio(m.id); irParaMunicipio(m.id); })}
                >
                  {/* pin: a ponta fica em cima do município; nome logo abaixo */}
                  <ellipse cy="1" rx="7" ry="2.4" fill="rgba(0,0,0,.18)" />
                  <path d="M0 0 C-5 -8 -11 -13 -11 -20 A11 11 0 1 1 11 -20 C11 -13 5 -8 0 0 Z" fill={sel ? "#F5B301" : "#12803F"} stroke="#fff" strokeWidth="2.2" strokeLinejoin="round" style={{ filter: "drop-shadow(0 2px 2px rgba(0,0,0,.4))" }} />
                  <circle cy="-20" r="4.2" fill="#fff" />
                  <text y={-36 - 15 * (nivelNome.get(m.id) ?? 0)} textAnchor="middle" fontSize="12.5" fontWeight="800" fill="#123A26" stroke="#fff" strokeWidth="3.5" strokeLinejoin="round" paintOrder="stroke">{m.nome}</text>
                </g>
              );
            })}

            {/* Nomes dos municípios: só aparecem com zoom, para ficarem legíveis */}
            {mostrarNomes && (
              <g pointerEvents="none" fontWeight={700} textAnchor="middle" fill="#123A26" stroke="#fff" strokeLinejoin="round" paintOrder="stroke"
                 fontSize={Math.max(2.6, 11 / k)} strokeWidth={Math.max(0.6, 3 / k)}>
                {mapa.municipios.filter((m) => !municipiosParticipantes.has(m.id)).map((m) => (
                  <text key={m.id} x={m.cx} y={m.cy} dominantBaseline="middle">
                    {m.nome}
                  </text>
                ))}
              </g>
            )}
          </g>
          {(() => {
            const kmPorPx = 111.19 / mapa.projecao.escala;
            const opcoes = [200, 100, 50, 20, 10, 5, 2, 1];
            const km = opcoes.find((o) => (o / kmPorPx) * k <= 140) ?? 1;
            const larg = (km / kmPorPx) * k;
            const x0 = 16, y0 = mapa.altura - 22;
            return (
              <g pointerEvents="none" fontSize={9} fontWeight={600} fill="#4B5A52">
                <text x={x0} y={y0 - 34} fontSize={10}>N</text>
                <path d={`M${x0 + 3} ${y0 - 31} l-4 10 l4 -3 l4 3 z`} fill="#2B3A33" />
                <rect x={x0} y={y0} width={larg / 2} height={4} fill="#1F3B2E" />
                <rect x={x0 + larg / 2} y={y0} width={larg / 2} height={4} fill="#fff" stroke="#1F3B2E" strokeWidth={0.8} />
                <text x={x0} y={y0 + 14}>0</text>
                <text x={x0 + larg} y={y0 + 14} textAnchor="middle">{km} km</text>
              </g>
            );
          })()}
        </svg>
      )}

      {mapa && (
        <div className="pointer-events-none absolute left-3 top-3 z-[5] flex items-center gap-3 rounded-2xl bg-[#FAFBFA]/90 py-1 pr-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#12A04A] text-white shadow-sm" aria-hidden="true">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z" /><path d="M9 4v14M15 6v14" /></svg>
          </span>
          <div className="leading-tight">
            <p className="text-lg font-extrabold text-[#0A6B36] sm:text-xl">Mapa do Ceará</p>
            <p className="text-xs text-brand-dark/65">Passe o mouse num pin para ver os números do município</p>
          </div>
        </div>
      )}
      {mapa && (
        <>
          <div className="absolute right-2 top-2 flex flex-col gap-1.5">
            <button type="button" className={botao} onClick={() => zoomBotao(1.8)} disabled={k >= ZOOM_MAX} aria-label="Aproximar" title="Aproximar">+</button>
            <button type="button" className={botao} onClick={() => zoomBotao(1 / 1.8)} disabled={k <= 1} aria-label="Afastar" title="Afastar">−</button>
            <button type="button" className={botao} onClick={() => (onVerCearaInteiro ? onVerCearaInteiro() : verCearaInteiro())} disabled={k <= 1 && destaqueId == null} aria-label="Ver o Ceará inteiro" title="Ver o Ceará inteiro">⟲</button>
            <button type="button" className={botao} onClick={() => setAmpliado((v) => !v)} aria-label={ampliado ? "Sair da tela cheia" : "Ampliar o mapa"} title={ampliado ? "Sair da tela cheia (Esc)" : "Ampliar o mapa"}>
              {ampliado ? "✕" : "⤢"}
            </button>
          </div>
                  </>
      )}
      {dica && cartaoMunicipio && (
        <div
          className="pointer-events-none absolute z-10 w-[240px] max-w-[calc(100%-1rem)]"
          style={{
            left: dica.x + 16,
            top: dica.y + 16,
            // perto da borda direita/inferior, o balão abre para o outro lado
            transform: `translate(${dica.x > (svgRef.current?.clientWidth ?? 600) - 270 ? "calc(-100% - 32px)" : "0"}, ${dica.y > (svgRef.current?.clientHeight ?? 400) - 190 ? "calc(-100% - 32px)" : "0"})`,
          }}
        >
          {cartaoMunicipio(dica.id, dica.texto)}
        </div>
      )}
    </div>
  );
}
