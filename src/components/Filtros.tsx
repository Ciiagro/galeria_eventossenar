"use client";

import type { ReactNode } from "react";
import { BellIcon, SearchIcon } from "@/components/icons";

// ================================================================
// Filtros padrão do sistema (modelo: tela de Documentos / Painel de Aprovação).
// Toda tela com lista usa estes componentes, nesta ordem:
//   1. <Abas> (com <SeletorOrdem> à direita, se houver ordenação)
//   2. <BarraFiltros> com <CampoBusca> + <select className={CLASSE_SELECT}> ...
// Para mudar o visual dos filtros em TODAS as telas, mude só este arquivo.
// ================================================================

export const CLASSE_SELECT =
  "w-full border border-black/10 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-light/30";

const CLASSE_BUSCA =
  "w-full border border-black/10 rounded-lg pl-9 pr-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-light/30";

export type ItemAba<T extends string> = { valor: T; rotulo: string; contagem?: number | string; sino?: boolean; destaque?: boolean; icone?: ReactNode; corContagem?: { fundo: string; cor: string } };

export function Abas<T extends string>({
  abas,
  valor,
  onChange,
  direita,
  className = "mt-6",
  estilo = "linha",
}: {
  estilo?: "linha" | "pilula";
  abas: ItemAba<T>[];
  valor: T | null;
  onChange: (valor: T) => void;
  direita?: ReactNode;
  className?: string;
}) {
  if (estilo === "pilula") {
    return (
      <div className={`${className} flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between`}>
        <nav className="flex min-w-0 flex-wrap gap-2">
          {abas.map((a) => (
            <button
              key={a.rotulo}
              type="button"
              onClick={() => onChange(a.valor)}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-sm font-bold shadow-sm transition hover:-translate-y-0.5"
              style={valor === a.valor
                ? { borderColor: "color-mix(in srgb, var(--tab-cor, #7C6FD6) 55%, white)", background: "var(--tab-fundo, #E8E6FA)", color: "#000" }
                : { borderColor: "rgba(0,0,0,0.1)", background: "#fff", color: "#3d4a43" }}
            >
              {a.icone}
              {a.sino && <BellIcon className="h-4 w-4 animate-pulse text-[#E8590C]" />}
              {a.rotulo}
              {a.contagem !== undefined && (
                <span className="rounded-full px-2 py-0.5 text-xs font-bold" style={valor === a.valor ? { background: "#fff", color: "#000" } : (a.corContagem ? { background: a.corContagem.fundo, color: a.corContagem.cor } : { background: "var(--tab-fundo, #E8E6FA)", color: "#000" })}>{a.contagem}</span>
              )}
            </button>
          ))}
        </nav>
        {direita}
      </div>
    );
  }
  return (
    <div className={`${className} flex flex-col-reverse sm:flex-row sm:items-end sm:justify-between gap-3 border-b border-black/10`}>
      <nav className="-mb-px flex min-w-0 flex-wrap gap-x-1">
        {abas.map((a) => (
          <button
            key={a.rotulo}
            type="button"
            onClick={() => onChange(a.valor)}
            className={`whitespace-nowrap rounded-t-lg px-3 py-2.5 text-sm font-semibold border-b-2 sm:px-4 transition-colors ${a.destaque ? "bg-[#C9E4D6]/60 " : ""}${
              valor === a.valor ? "border-brand-light text-brand-light" : "border-transparent text-brand-dark/75 hover:text-brand-dark"
            }`}
          >
            {a.sino && <BellIcon className="mr-1.5 inline h-4 w-4 -translate-y-px animate-pulse text-[#E8590C]" />}
            {a.rotulo}
            {a.contagem !== undefined ? ` (${a.contagem})` : ""}
          </button>
        ))}
      </nav>
      {direita}
    </div>
  );
}

export function SeletorOrdem({
  valor,
  onChange,
  opcoes,
}: {
  valor: string;
  onChange: (valor: string) => void;
  opcoes: [valor: string, rotulo: string][];
}) {
  return (
    <select
      value={valor}
      onChange={(e) => onChange(e.target.value)}
      className="mb-2 self-start sm:self-auto border border-black/10 rounded-lg px-3 py-2 text-sm bg-white"
      aria-label="Ordenar"
    >
      {opcoes.map(([v, r]) => <option key={v} value={v}>⇅ {r}</option>)}
    </select>
  );
}

export function CampoBusca({
  value,
  onChange,
  placeholder,
  ariaLabel,
}: {
  value: string;
  onChange: (valor: string) => void;
  placeholder: string;
  ariaLabel?: string;
}) {
  return (
    <div className="relative">
      <SearchIcon className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-brand-dark/60" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
        className={CLASSE_BUSCA}
      />
    </div>
  );
}

export function BarraFiltros({
  children,
  colunas = "grid-cols-1 sm:grid-cols-2 lg:grid-cols-[2fr_1fr]",
  mostrarLimpar,
  onLimpar,
  resumo,
  className = "mt-4",
}: {
  children: ReactNode;
  /** classes de grade; a busca deve ser o primeiro filho */
  colunas?: string;
  mostrarLimpar?: boolean;
  onLimpar?: () => void;
  /** texto discreto ao lado de "Limpar filtros" (ex.: "3 de 20") */
  resumo?: ReactNode;
  className?: string;
}) {
  return (
    <>
      <div className={`${className} grid ${colunas} gap-2`}>{children}</div>
      {((mostrarLimpar && onLimpar) || resumo) && (
        <div className="mt-2 flex items-center gap-3">
          {mostrarLimpar && onLimpar && (
            <button type="button" onClick={onLimpar} className="text-sm font-medium text-brand-light hover:underline">
              Limpar filtros
            </button>
          )}
          {resumo && <span className="text-sm text-brand-dark/75">{resumo}</span>}
        </div>
      )}
    </>
  );
}
