"use client";

import { useEffect, useState } from "react";
import { API_BASE } from "@/lib/api";

type Resultado = { valido: boolean; nome?: string; municipio?: string; edicao?: string; carga_horaria?: number };

// Página pública aberta pelo QR Code do certificado.
export default function ConferirPage() {
  const [r, setR] = useState<Resultado | null>(null);
  const [erro, setErro] = useState(false);

  useEffect(() => {
    const c = new URLSearchParams(window.location.search).get("c") ?? "";
    fetch(`${API_BASE}/api/publico/conferir?c=${encodeURIComponent(c)}`, { cache: "no-store" })
      .then((x) => (x.ok ? x.json() : Promise.reject()))
      .then(setR)
      .catch(() => setErro(true));
  }, []);

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F4FAF6] p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 text-center shadow-lg">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo-valores.png" alt="Projeto Valores" className="mx-auto h-16 w-auto" />
        {erro ? (
          <p className="mt-5 text-brand-dark">Não foi possível conferir agora. Tente novamente em instantes.</p>
        ) : !r ? (
          <p className="mt-5 text-brand-dark/70">Conferindo...</p>
        ) : r.valido ? (
          <>
            <h1 className="mt-4 text-2xl font-extrabold text-[#17613B]">✅ Certificado verdadeiro</h1>
            <p className="mt-3 text-lg font-bold text-brand-dark">{r.nome}</p>
            <p className="text-sm text-brand-dark/75">Projeto Valores · {r.carga_horaria} horas</p>
            <p className="text-sm text-brand-dark/75">{r.municipio}{r.edicao ? ` · ${r.edicao}` : ""}</p>
          </>
        ) : (
          <>
            <h1 className="mt-4 text-2xl font-extrabold text-[#9B1C1C]">Certificado não confirmado</h1>
            <p className="mt-2 text-sm text-brand-dark/75">Não encontramos um certificado válido para este código. Fale com a coordenação do Projeto Valores.</p>
          </>
        )}
      </div>
    </main>
  );
}
