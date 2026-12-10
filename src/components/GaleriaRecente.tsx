"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiGet, DocumentoGaleria } from "@/lib/api";
import { urlsMiniatura } from "@/lib/miniatura";
import { ImageIcon } from "@/components/icons";

type Foto = DocumentoGaleria & { escolas?: { nome?: string } | null; acoes_pedagogicas?: { nome?: string } | null };

function Imagem({ doc }: { doc: Foto }) {
  const urls = urlsMiniatura(doc);
  const [i, setI] = useState(0);
  if (i >= urls.length) return <div className="flex h-full w-full items-center justify-center bg-black/[0.04] text-brand-dark/40"><ImageIcon className="h-8 w-8" /></div>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={urls[i]} alt="" loading="lazy" onError={() => setI((v) => v + 1)} className="h-full w-full object-cover transition duration-300 group-hover:scale-105" />;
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
        comImagem.sort((a, b) => String(b.publicado_galeria_em ?? b.data_realizacao).localeCompare(String(a.publicado_galeria_em ?? a.data_realizacao)));
        setFotos(comImagem.slice(0, 6));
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
            Acontecendo nas escolas
          </h2>
          <Link href="/galeria" className="text-sm font-bold text-[#0A6B36] hover:underline">Ver galeria →</Link>
        </div>
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {fotos.map((d) => (
            <li key={d.id}>
              <Link href={`/galeria/${d.id}`} className="group block overflow-hidden rounded-xl border border-black/5 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                <div className="aspect-[4/3] overflow-hidden bg-black/[0.04]"><Imagem doc={d} /></div>
                <div className="px-3 py-2">
                  <p className="truncate text-xs font-extrabold text-brand-dark">{d.escolas?.nome ?? "Escola"}</p>
                  <p className="truncate text-[11px] font-medium text-brand-dark/70">{nomeMunicipio(d.municipio_id)}{d.acoes_pedagogicas?.nome ? ` · ${d.acoes_pedagogicas.nome}` : ""}</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
