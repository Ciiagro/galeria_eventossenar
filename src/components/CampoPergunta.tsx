"use client";

// Campo de uma pergunta da avaliação (coordenador e famílias usam o mesmo).
import type { Pergunta } from "@/lib/avaliacaoPerguntas";

export type Respostas = Record<string, any>;

export function respondida(p: Pergunta, r: Respostas) {
  const v = r[p.id];
  if (p.tipo === "grade") return p.itens.every((i) => v?.[i.id]);
  if (p.tipo === "multipla") return Array.isArray(v) && v.length > 0;
  if (p.tipo === "texto") return typeof v === "string" && v.trim().length > 0;
  return v !== undefined && v !== null && v !== "";
}

export function CampoPergunta({ p, numero, respostas, onChange, falta, somenteLeitura = false }: { p: Pergunta; numero: number; respostas: Respostas; onChange: (r: Respostas) => void; falta: boolean; somenteLeitura?: boolean }) {
  return (
    <fieldset disabled={somenteLeitura} className={`min-w-0 rounded-xl border p-3 sm:p-4 ${somenteLeitura ? "pointer-events-none bg-black/[0.02]" : ""} ${falta ? "border-red-300 bg-red-50/40" : "border-black/10"}`}>
      <legend className="float-left w-full px-1 pb-2 text-[15px] font-bold leading-snug text-brand-dark sm:text-base">{numero}. {p.texto} {!somenteLeitura && <span className="text-red-600">*</span>}</legend>
      {p.tipo === "unica" && (
        <div className="clear-both mt-2 space-y-1.5">
          {p.opcoes.map((o) => (
            <label key={o.valor} className="flex cursor-pointer items-start gap-3 rounded-lg px-2 py-2.5 hover:bg-black/[0.03] sm:py-1.5">
              <input type="radio" name={p.id} checked={respostas[p.id] === o.valor} onChange={() => onChange({ ...respostas, [p.id]: o.valor })} className="mt-0.5 h-5 w-5 shrink-0 accent-[#1f6b3a] sm:mt-1 sm:h-4 sm:w-4" />
              <span className="text-sm">{o.rotulo}</span>
            </label>
          ))}
        </div>
      )}
      {p.tipo === "multipla" && (
        <div className="clear-both mt-2 space-y-1.5">
          <p className="text-xs text-brand-dark/60">Marque todas as opções aplicáveis.</p>
          {p.opcoes.map((o) => {
            const marcadas: string[] = respostas[p.id] ?? [];
            const alternar = () => {
              const novas = marcadas.includes(o.valor) ? marcadas.filter((x) => x !== o.valor)
                : o.valor === p.exclusiva ? [o.valor] : [...marcadas.filter((x) => x !== p.exclusiva), o.valor];
              onChange({ ...respostas, [p.id]: novas });
            };
            return (
              <label key={o.valor} className="flex cursor-pointer items-start gap-3 rounded-lg px-2 py-2.5 hover:bg-black/[0.03] sm:py-1.5">
                <input type="checkbox" checked={marcadas.includes(o.valor)} onChange={alternar} className="mt-0.5 h-5 w-5 shrink-0 accent-[#1f6b3a] sm:mt-1 sm:h-4 sm:w-4" />
                <span className="text-sm">{o.rotulo}</span>
              </label>
            );
          })}
        </div>
      )}
      {p.tipo === "grade" && (
        <div className="clear-both mt-3 space-y-4">
          {p.itens.map((it) => (
            <div key={it.id}>
              <p className="text-sm font-semibold text-brand-dark">• {it.rotulo}</p>
              <div className="mt-1.5 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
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
        <div className="clear-both mt-2">
          <div className="grid grid-cols-6 gap-2 sm:flex sm:flex-wrap">
            {Array.from({ length: p.ate - p.de + 1 }, (_, i) => String(p.de + i)).map((n) => (
              <button key={n} type="button" onClick={() => onChange({ ...respostas, [p.id]: n })}
                className={`h-11 w-full rounded-lg border sm:h-10 sm:w-10 text-sm font-semibold transition ${respostas[p.id] === n ? "border-[#1f6b3a] bg-[#1f6b3a] text-white" : "border-black/10 bg-white hover:bg-black/[0.03]"}`}>{n}</button>
            ))}
          </div>
          <p className="mt-1.5 flex justify-between text-xs text-brand-dark/60"><span>{p.pontaMin}</span><span>{p.pontaMax}</span></p>
        </div>
      )}
      {falta && <p className="mt-2 text-xs font-semibold text-red-700">Responda esta pergunta para continuar.</p>}
    </fieldset>
  );
}
