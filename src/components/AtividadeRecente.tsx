"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiGet } from "@/lib/api";
import { CalendarIcon } from "@/components/icons";

type Item = { id: string; quando?: string | null; municipio: string; escola: string; o_que: string; pdf: boolean; status?: string | null };

function haQuanto(iso?: string | null) {
  if (!iso) return "";
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? "ontem" : `há ${d} dias`;
}

// Os últimos envios recebidos, em poucas linhas.
export function AtividadeRecente() {
  const [itens, setItens] = useState<Item[] | null>(null);
  useEffect(() => {
    let montado = true;
    apiGet("/api/admin/atividade-recente").then((r) => { if (montado) setItens(Array.isArray(r?.itens) ? r.itens : []); }).catch(() => { if (montado) setItens([]); });
    return () => { montado = false; };
  }, []);
  if (!itens || itens.length === 0) return null;
  return (
    <section className="mb-4 rounded-3xl bg-[#EEF1F4] p-3 ring-1 ring-black/5">
      <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
        <h2 className="mb-2 flex items-center gap-3 text-lg font-extrabold text-[#0A6B36]">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#5B6B7C] text-white shadow-sm"><CalendarIcon className="h-5 w-5" /></span>
          Atividade recente
        </h2>
        <ul className="divide-y divide-black/5">
          {itens.map((i) => (
            <li key={i.id}>
              <Link href={i.pdf ? "/admin/pendencias" : "/admin/acoes-pedagogicas"} className="flex items-baseline gap-3 rounded-lg px-1 py-2 text-sm transition hover:bg-black/[0.03]">
                <span className="min-w-0 flex-1 truncate">
                  <strong className="font-extrabold text-brand-dark">{i.municipio || "—"}</strong>
                  <span className="text-brand-dark/80"> enviou {i.o_que}{i.escola ? ` · ${i.escola}` : ""}</span>
                </span>
                <span className="shrink-0 text-xs font-medium text-brand-dark/60">{haQuanto(i.quando)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
