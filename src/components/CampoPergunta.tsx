"use client";

// Campo de uma pergunta da avaliação (coordenador e famílias usam o mesmo).
import type { Pergunta } from "@/lib/avaliacaoPerguntas";

export type Respostas = Record<string, any>;

export function respondida(p: Pergunta, r: Respostas) {
  const v = r[p.id];
  if (p.tipo === "grade") return p.itens.every((i) => v?.[i.id]);
  if (p.tipo === "texto") return typeof v === "string" && v.trim().length > 0;
  return v !== undefined && v !== null && v !== "";
}

export function CampoPergunta({ p, numero, respostas, onChange, falta, somenteLeitura = false }: { p: Pergunta; numero: number; respostas: Respostas; onChange: (r: Respostas) => void; falta: boolean; somenteLeitura?: boolean }) {
  return (
    <fieldset disabled={somenteLeitura} className={`rounded-xl border p-4 ${somenteLeitura ? "pointer-events-none bg-black/[0.02]" : ""} ${falta ? "border-red-300 bg-red-50/40" : "border-black/10"}`}>
      <legend className="px-1 font-bold text-brand-dark">{numero}. {p.texto} {!somenteLeitura && <span className="text-red-600">*</span>}</legend>
      {p.tipo === "unica" && (
        <div className="mt-2 space-y-1.5">
          {p.opcoes.map((o) => (
            <label key={o.valor} className="flex cursor-pointer items-start gap-3 rounded-lg px-2 py-1.5 hover:bg-black/[0.03]">
              <input type="radio" name={p.id} checked={respostas[p.id] === o.valor} onChange={() => onChange({ ...respostas, [p.id]: o.valor })} className="mt-1 h-4 w-4 accent-[#1f6b3a]" />
              <span className="text-sm">{o.rotulo}</span>
            </label>
          ))}
        </div>
      )}
      {p.tipo === "grade" && (
        <div className="mt-3 space-y-4">
          {p.itens.map((it) => (
            <div key={it.id}>
              <p className="text-sm font-semibold text-brand-dark">• {it.rotulo}</p>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {p.escala.map((o) => {
                  const ativo = respostas[p.id]?.[it.id] === o.valor;
                  return (
                    <button key={o.valor} type="button" onClick={() => onChange({ ...respostas, [p.id]: { ...(respostas[p.id] ?? {}), [it.id]: o.valor } })}
                      className={`rounded-lg border px-3 py-2 text-left text-xs transition ${ativo ? "border-[#1f6b3a] bg-[#e3f3e8] font-bold text-[#17613B]" : "border-black/10 bg-white hover:bg-black/[0.03]"}`}>
                      {o.valor}- {o.rotulo}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
      {p.tipo === "texto" && (
        <textarea value={respostas[p.id] ?? ""} onChange={(e) => onChange({ ...respostas, [p.id]: e.target.value })} rows={4} placeholder="Escreva sua resposta"
          className="mt-2 w-full rounded-lg border border-black/10 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-light/30" />
      )}
      {p.tipo === "nota" && (
        <div className="mt-2">
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: p.ate - p.de + 1 }, (_, i) => String(p.de + i)).map((n) => (
              <button key={n} type="button" onClick={() => onChange({ ...respostas, [p.id]: n })}
                className={`h-10 w-10 rounded-lg border text-sm font-semibold transition ${respostas[p.id] === n ? "border-[#1f6b3a] bg-[#1f6b3a] text-white" : "border-black/10 bg-white hover:bg-black/[0.03]"}`}>{n}</button>
            ))}
          </div>
          <p className="mt-1.5 flex justify-between text-xs text-brand-dark/60"><span>{p.pontaMin}</span><span>{p.pontaMax}</span></p>
        </div>
      )}
      {falta && <p className="mt-2 text-xs font-semibold text-red-700">Responda esta pergunta para continuar.</p>}
    </fieldset>
  );
}
