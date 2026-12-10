"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiGet, DocumentoGaleria } from "@/lib/api";
import { urlsMiniatura } from "@/lib/miniatura";
import { ImageIcon, CalendarIcon } from "@/components/icons";

type Foto = DocumentoGaleria & { escolas?: { nome?: string } | null; acoes_pedagogicas?: { nome?: string } | null; tipos_documento?: { nome?: string } | null };

const dataDaPostagem = (d: Foto) => d.publicado_galeria_em ?? d.data_realizacao;
const quando = (d: Foto) => { const t = new Date(dataDaPostagem(d) ?? "").getTime(); return Number.isNaN(t) ? 0 : t; };
const formatarData = (d: Foto) => { const t = quando(d); return t ? new Date(t).toLocaleDateString("pt-BR") : ""; };

const ehVideo = (d: Foto) => /youtu|vimeo|tiktok/i.test(d.link_externo ?? "") || /v[ií]deo/i.test(d.tipos_documento?.nome ?? "");

function Imagem({ doc }: { doc: Foto }) {
  const urls = urlsMiniatura(doc);
  const video = ehVideo(doc);
  const [i, setI] = useState(0);
  if (i >= urls.length) return <div className="flex h-full w-full items-center justify-center bg-black/[0.04] text-brand-dark/40"><ImageIcon className="h-8 w-8" /></div>;
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={urls[i]} alt="" loading="lazy" onError={() => setI((v) => v + 1)} className={`h-full w-full object-cover transition duration-300 group-hover:scale-105 ${video ? "scale-[1.35]" : ""}`} />
      {video && (
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/55 text-white shadow-md"><svg viewBox="0 0 24 24" fill="currentColor" className="ml-0.5 h-5 w-5" aria-hidden><path d="M8 5v14l11-7z" /></svg></span>
        </span>
      )}
    </>
  );
}

// Tira com as publicações mais recentes da galeria, para mostrar o trabalho acontecendo.
export function GaleriaRecente({ nomeMunicipio }: { nomeMunicipio: (id?: number | string) => string }) {
  const [fotos, setFotos] = useState<Foto[] | null>(null);
  useEffect(() => {
    let montado = true;
    apiGet("/api/galeria?ciclo_id=ativo")
      .then((r) => {
        if (!montado || !Array.isArray(r)) return;
        const comImagem = (r as Foto[]).filter((d) => urlsMiniatura(d).length > 0);
        comImagem.sort((a, b) => quando(b) - quando(a)); // da postagem mais recente para a mais antiga
        setFotos(comImagem.slice(0, 12));
      })
      .catch(() => { if (montado) setFotos([]); });
    return () => { montado = false; };
  }, []);

  if (!fotos || fotos.length === 0) return null;
  return (
    <section className="mb-4 rounded-3xl bg-[#FFF3D6] p-3 ring-1 ring-black/5">
      <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-3 text-lg font-extrabold text-[#0A6B36]">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#D99A00] text-white shadow-sm"><ImageIcon className="h-5 w-5" /></span>
            <span>
              Acontecendo nas escolas
              <span className="block text-xs font-medium text-brand-dark/65">Últimas ações validadas e publicadas na galeria, da mais recente para a mais antiga.</span>
            </span>
          </h2>
          <Link href="/galeria" className="text-sm font-bold text-[#0A6B36] hover:underline">Ver galeria →</Link>
        </div>
        <ul className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-2">
          {fotos.map((d) => (
            <li key={d.id} className="w-56 shrink-0 snap-start">
              <Link href={`/galeria/${d.id}`} className="group flex h-full flex-col overflow-hidden rounded-xl border border-black/5 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                <div className="relative aspect-[4/3] overflow-hidden bg-black/[0.04]"><Imagem doc={d} /></div>
                <div className="px-3 py-2">
                  <p className="truncate text-sm font-extrabold text-brand-dark">{nomeMunicipio(d.municipio_id) || "Município"}</p>
                  {d.escolas?.nome && <p className="line-clamp-2 text-[11px] font-semibold leading-snug text-brand-dark/80">{d.escolas.nome}</p>}
                  {d.acoes_pedagogicas?.nome && <p className="mt-0.5 truncate text-[11px] font-medium text-brand-dark/65">{d.acoes_pedagogicas.nome}</p>}
                  {formatarData(d) && <p className="mt-1 flex items-center gap-1 text-[11px] font-bold text-[#0A6B36]"><CalendarIcon className="h-3.5 w-3.5" />{formatarData(d)}</p>}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
