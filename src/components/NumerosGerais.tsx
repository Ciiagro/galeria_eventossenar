"use client";

import { useEffect, useState } from "react";
import { apiGet } from "@/lib/api";
import { UserIcon, ClipboardListIcon, MapPinIcon } from "@/components/icons";

// Faixa do topo do painel: quem faz parte do sistema. Escolas, professores, alunos e adesões aparecem logo abaixo.
export function NumerosGerais() {
  const [n, setN] = useState<{ coord: number; rel: number; vis: number; dCoord: number; dRel: number; dVis: number } | null>(null);
  useEffect(() => {
    apiGet("/api/admin/municipios-numeros")
      .then((r) => setN({ coord: r?.coordenadores ?? 0, rel: r?.apoiadores_relatorios ?? 0, vis: r?.apoiadores_visitas ?? 0, dCoord: r?.coordenadores_desativados ?? 0, dRel: r?.apoiadores_relatorios_desativados ?? 0, dVis: r?.apoiadores_visitas_desativados ?? 0 }))
      .catch(() => null);
  }, []);
  const fmt = (x: number | null | undefined) => (x == null ? "—" : x.toLocaleString("pt-BR"));

  const desativ = (q?: number) => (q ? ` · ${q} desativado${q > 1 ? "s" : ""}` : "");
  const itens = [
    { v: fmt(n?.coord), t: "Coordenadores atuantes", d: `com adesão validada nesta edição${desativ(n?.dCoord)}`, c: "#0A7A3E", fundo: "#E3F4EA", Icone: UserIcon },
    { v: fmt(n?.rel), t: "Apoiadores de Relatórios", d: `analisam os documentos enviados${desativ(n?.dRel)}`, c: "#6B3FA0", fundo: "#EFE6F7", Icone: ClipboardListIcon },
    { v: fmt(n?.vis), t: "Apoiadores de Visitas", d: `acompanham as visitas às escolas${desativ(n?.dVis)}`, c: "#0F4C85", fundo: "#E1EEF9", Icone: MapPinIcon },
  ];

  return (
    <section className="mb-4 grid grid-cols-1 divide-black/5 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/5 sm:grid-cols-3 sm:divide-x">
      {itens.map((k) => (
        <div key={k.t} className="flex items-center gap-4 px-5 py-3.5">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full" style={{ background: k.fundo, color: k.c }}>
            <k.Icone className="h-6 w-6" />
          </span>
          <div>
            <p className="text-xs font-semibold text-brand-dark/70">{k.t}</p>
            <p className="text-3xl font-extrabold leading-tight" style={{ color: k.c }}>{k.v}</p>
            <p className="text-xs text-brand-dark/65">{k.d}</p>
          </div>
        </div>
      ))}
    </section>
  );
}
