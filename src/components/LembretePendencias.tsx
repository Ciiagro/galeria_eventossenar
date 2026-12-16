"use client";

import { useState } from "react";
import { apiGet, apiPost } from "@/lib/api";

type Item = { municipio_id: number | string; municipio: string; pendencias: string[]; destinatarios: { nome: string; email: string }[] };
type Dados = { ativo: boolean; itens: Item[]; exemplo: { assunto: string; texto: string } | null };

// Botão "Lembrete por e-mail" da tela Entregas: mostra quem está atrasado e, se o envio estiver ativado, manda o e-mail.
export function LembretePendencias() {
  const [aberto, setAberto] = useState(false);
  const [dados, setDados] = useState<Dados | null>(null);
  const [msg, setMsg] = useState("");
  const [enviando, setEnviando] = useState(false);

  async function abrir() {
    setAberto(true); setDados(null); setMsg("");
    try { setDados(await apiGet("/api/admin/lembretes")); } catch (e: any) { setMsg(e?.message || "Não foi possível carregar."); }
  }

  const comEmail = (dados?.itens ?? []).filter((i) => i.destinatarios.length > 0);
  const pessoas = comEmail.reduce((n, i) => n + i.destinatarios.length, 0);

  async function enviar() {
    if (!window.confirm(`Enviar o lembrete para ${pessoas} coordenador(es)?`)) return;
    setEnviando(true);
    let enviados = 0, erros = 0;
    try {
      // de 5 em 5 municípios, para o servidor não estourar o tempo
      for (let i = 0; i < comEmail.length; i += 5) {
        const r = await apiPost("/api/admin/lembretes", { municipio_ids: comEmail.slice(i, i + 5).map((x) => x.municipio_id) });
        enviados += r.enviados; erros += r.erros;
        setMsg(`Enviados: ${enviados}${erros ? ` · com erro: ${erros}` : ""}`);
      }
    } catch (e: any) {
      setMsg(`${e?.message || "Falha no envio."} (enviados até aqui: ${enviados})`);
    }
    setEnviando(false);
  }

  return (
    <>
      <button type="button" onClick={abrir} className="rounded-lg bg-brand px-4 py-2.5 text-sm font-bold text-white hover:bg-brand-dark">Lembrete por e-mail</button>
      {aberto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-brand-dark/40 p-4" onClick={() => !enviando && setAberto(false)}>
          <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-bold text-brand-dark">Lembrete por e-mail</h2>
            {!dados && !msg && <p className="mt-3 text-sm text-brand-dark/70">Carregando...</p>}
            {dados && (
              <>
                {!dados.ativo && <p className="mt-2 rounded-lg bg-[#FFF4D6] px-3 py-2 text-sm text-[#7A5A00]">O envio está desligado. Nenhum e-mail será enviado.</p>}
                {dados.itens.length === 0 ? (
                  <p className="mt-3 text-sm text-brand-dark/75">Ninguém está com entrega atrasada.</p>
                ) : (
                  <ul className="mt-3 max-h-56 divide-y divide-black/5 overflow-y-auto rounded-xl border border-black/10">
                    {dados.itens.map((i) => (
                      <li key={String(i.municipio_id)} className="px-3 py-2 text-sm">
                        <b className="text-brand-dark">{i.municipio}</b>
                        <span className="block text-xs text-brand-dark/70">{i.pendencias.join(", ")}</span>
                        <span className="block text-xs text-brand-dark/55">{i.destinatarios.length ? i.destinatarios.map((d) => d.email).join(", ") : "Sem e-mail de coordenador"}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {dados.exemplo && (
                  <details className="mt-3 text-sm">
                    <summary className="cursor-pointer font-semibold text-brand-dark">Ver o texto do e-mail</summary>
                    <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-black/[0.04] p-3 font-sans text-xs text-brand-dark">{`Assunto: ${dados.exemplo.assunto}\n\n${dados.exemplo.texto}`}</pre>
                  </details>
                )}
              </>
            )}
            {msg && <p className="mt-3 text-sm text-brand-dark">{msg}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" disabled={enviando} onClick={() => setAberto(false)} className="rounded-lg border border-black/10 px-4 py-2 text-sm font-semibold text-brand-dark hover:bg-black/5">Fechar</button>
              <button type="button" disabled={!dados?.ativo || pessoas === 0 || enviando} onClick={enviar} className="rounded-lg bg-brand px-4 py-2 text-sm font-bold text-white disabled:opacity-40">{enviando ? "Enviando..." : "Enviar"}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
