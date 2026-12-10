"use client";

import { AwardIcon, MapPinIcon, ImageIcon, BuildingIcon } from "@/components/icons";

type Mun = { id: number | string; nome: string; total_documentos?: number };
type Escola = { id: string; nome: string; municipio_nome: string | null; documentos: number };
type Acao = { id: string; nome: string; total: number };

// "Destaques": quem mais enviou, para reconhecer o trabalho e dar motivação. Respeita os filtros do painel.
export function Destaques({ municipios, escolas, acoes }: { municipios: Mun[]; escolas: Escola[]; acoes: Acao[] }) {
  const mun = [...municipios].filter((m) => (m.total_documentos ?? 0) > 0).sort((a, b) => (b.total_documentos ?? 0) - (a.total_documentos ?? 0))[0];
  const esc = [...escolas].filter((e) => e.documentos > 0).sort((a, b) => b.documentos - a.documentos)[0];
  const aca = [...acoes].filter((a) => a.total > 0).sort((a, b) => b.total - a.total)[0];
  const itens = [
    mun && { Icone: MapPinIcon, rotulo: "Município que mais enviou", nome: mun.nome, detalhe: `${mun.total_documentos} ${mun.total_documentos === 1 ? "envio" : "envios"}`, cor: "#0A7A3E", fundo: "#E3F4EA" },
    esc && { Icone: BuildingIcon, rotulo: "Escola mais ativa", nome: esc.nome, detalhe: `${esc.municipio_nome ?? ""}${esc.municipio_nome ? " · " : ""}${esc.documentos} ${esc.documentos === 1 ? "envio" : "envios"}`, cor: "#0F4C85", fundo: "#E1EEF9" },
    aca && { Icone: ImageIcon, rotulo: "Ação mais enviada", nome: aca.nome, detalhe: `${aca.total} ${aca.total === 1 ? "envio" : "envios"}`, cor: "#C8387F", fundo: "#FBE9F1" },
  ].filter(Boolean) as { Icone: typeof MapPinIcon; rotulo: string; nome: string; detalhe: string; cor: string; fundo: string }[];
  if (itens.length === 0) return null;
  return (
    <section className="mb-4 rounded-3xl bg-[#E3F0FA] p-3 ring-1 ring-black/5">
      <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
        <h2 className="mb-3 flex items-center gap-3 text-lg font-extrabold text-[#0A6B36]">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#D99A00] text-white shadow-sm"><AwardIcon className="h-5 w-5" /></span>
          Destaques
        </h2>
        <ul className="grid gap-3 md:grid-cols-3">
          {itens.map((d) => (
            <li key={d.rotulo} className="flex items-center gap-4 rounded-2xl px-4 py-3" style={{ background: d.fundo }}>
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white shadow-sm" style={{ color: d.cor }}><d.Icone className="h-6 w-6" /></span>
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-wide" style={{ color: d.cor }}>{d.rotulo}</p>
                <p className="truncate text-base font-extrabold text-brand-dark">{d.nome}</p>
                <p className="truncate text-xs font-medium text-brand-dark/75">{d.detalhe}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
