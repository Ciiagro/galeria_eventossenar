"use client";

// Se uma página quebrar, mostra o motivo em vez de uma tela em branco.
export default function Erro({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto max-w-xl p-8 text-center">
      <p className="text-lg font-bold text-brand-dark">Algo deu errado nesta página.</p>
      <p className="mt-2 break-words rounded-lg bg-black/[0.04] p-3 text-left text-xs text-brand-dark/80">{error?.message || "Erro desconhecido"}</p>
      <button type="button" onClick={reset} className="mt-4 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark">Tentar de novo</button>
    </div>
  );
}
