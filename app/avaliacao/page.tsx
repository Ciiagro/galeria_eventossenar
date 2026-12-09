"use client";

import { useEffect, useState } from "react";
import { TituloPagina } from "@/components/TituloPagina";
import { usePerfil } from "@/lib/usePerfil";
import { ClipboardListIcon } from "@/components/icons";
import { apiGet, apiPost } from "@/lib/api";
import { BLOCOS, TODAS_PERGUNTAS, type Pergunta } from "@/lib/avaliacaoPerguntas";

type EscolaAval = { id: string; nome: string; respondida: boolean; rascunho: boolean };
type Respostas = Record<string, any>;

const BOTAO = "rounded-lg px-5 py-2.5 text-sm font-bold transition disabled:opacity-60";

function respondida(p: Pergunta, r: Respostas) {
  const v = r[p.id];
  if (p.tipo === "grade") return p.itens.every((i) => v?.[i.id]);
  if (p.tipo === "texto") return typeof v === "string" && v.trim().length > 0;
  return v !== undefined && v !== null && v !== "";
}

// Avaliação do Projeto Valores: o coordenador responde uma vez para cada escola (depois das 4 formações).
export default function AvaliacaoPage() {
  const { perfil, carregando } = usePerfil();
  const [dados, setDados] = useState<{ liberada: boolean; escolas: EscolaAval[] } | null>(null);
  const [erro, setErro] = useState("");
  const [escola, setEscola] = useState<EscolaAval | null>(null);
  const [etapa, setEtapa] = useState(0);
  const [respostas, setRespostas] = useState<Respostas>({});
  const [salvando, setSalvando] = useState(false);
  const [tentouAvancar, setTentouAvancar] = useState(false);
  const [mensagem, setMensagem] = useState("");
  const [escolhida, setEscolhida] = useState("");

  function carregar() {
    return apiGet("/api/avaliacao").then(setDados).catch((e) => setErro(e?.message || "Não foi possível carregar."));
  }
  useEffect(() => { if (!carregando && perfil?.role === "municipio") carregar(); }, [carregando, perfil?.role]);

  async function abrirEscola(e: EscolaAval) {
    setErro(""); setMensagem(""); setTentouAvancar(false); setEtapa(0);
    try {
      const r = await apiGet(`/api/avaliacao?escola_id=${encodeURIComponent(e.id)}`);
      setRespostas(r.respostas ?? {});
    } catch { setRespostas({}); }
    setEscola(e);
  }

  async function salvar(concluir: boolean) {
    if (!escola) return false;
    setSalvando(true); setErro("");
    try {
      await apiPost("/api/avaliacao", { escola_id: escola.id, respostas, concluida: concluir });
      return true;
    } catch (e) {
      setErro((e as Error)?.message || "Não foi possível salvar.");
      return false;
    } finally { setSalvando(false); }
  }

  const bloco = BLOCOS[etapa];
  const obrigatoriasDoBloco = bloco?.perguntas ?? [];
  const faltamNoBloco = obrigatoriasDoBloco.filter((p) => !respondida(p, respostas));
  const numero = (id: string) => TODAS_PERGUNTAS.findIndex((p) => p.id === id) + 2; // a pergunta 1 é a escolha da escola

  async function avancar() {
    setTentouAvancar(true);
    if (faltamNoBloco.length) return;
    if (!(await salvar(false))) return;
    setTentouAvancar(false); setEtapa(etapa + 1); window.scrollTo({ top: 0 });
  }
  async function enviar() {
    setTentouAvancar(true);
    if (faltamNoBloco.length) return;
    if (!(await salvar(true))) return;
    setMensagem(`Avaliação de ${escola?.nome} enviada. Obrigado!`);
    setEscola(null); await carregar(); window.scrollTo({ top: 0 });
  }

  return (
    <div className="max-w-[112.5rem] p-4 sm:p-8">
      <div className="rounded-2xl border border-black/5 bg-white p-4 shadow-sm sm:p-5">
        <TituloPagina descricao="Conte como o Projeto Valores está funcionando na escola. Responda uma vez para cada escola do seu município.">Avaliação do projeto</TituloPagina>

        {carregando || (!dados && !erro) ? null : perfil?.role !== "municipio" ? (
          <p className="mt-4 text-sm text-brand-dark/75">Esta página é só para coordenadores.</p>
        ) : !dados?.liberada ? (
          <p className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800">A avaliação abre quando as 4 formações estiverem concluídas.</p>
        ) : !escola ? (
          <div className="mt-5 space-y-3">
            {(() => {
              const total = dados?.escolas.length ?? 0;
              const feitas = dados?.escolas.filter((x) => x.respondida).length ?? 0;
              const sel = dados?.escolas.find((x) => x.id === escolhida);
              return (
                <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
                  <div className="rounded-2xl bg-gradient-to-br from-[#e3f3e8] to-[#f4faf6] p-5 ring-1 ring-[#1f6b3a]/10">
                    <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#1f6b3a] text-white shadow-sm"><ClipboardListIcon className="h-6 w-6" /></span>
                    <h2 className="mt-3 text-lg font-extrabold text-brand-dark">Sua opinião ajuda o projeto a crescer</h2>
                    <p className="mt-1 text-sm leading-relaxed text-brand-dark/75">Responda sobre como o Projeto Valores está funcionando na escola. As respostas vão para a equipe do SENAR Ceará.</p>
                    <ul className="mt-4 space-y-2 text-sm text-brand-dark/85">
                      <li className="flex items-center gap-2"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-xs font-bold text-[#1f6b3a] shadow-sm">3</span>etapas curtas</li>
                      <li className="flex items-center gap-2"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-xs font-bold text-[#1f6b3a] shadow-sm">1</span>avaliação para cada escola</li>
                      <li className="flex items-center gap-2"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-xs font-bold text-[#1f6b3a] shadow-sm">✓</span>você pode parar e continuar depois</li>
                    </ul>
                  </div>

                  <div className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm">
                    {mensagem && <p className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">{mensagem}</p>}
                    {erro && <p className="mb-3 text-sm text-red-700">{erro}</p>}
                    {total > 0 && (
                      <div className="mb-5">
                        <div className="flex items-center justify-between text-xs font-semibold text-brand-dark/70"><span>Escolas avaliadas</span><span>{feitas} de {total}</span></div>
                        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-black/10"><div className="h-full rounded-full" style={{ width: `${(feitas / total) * 100}%`, background: "linear-gradient(90deg,#15803d,#34c06b)" }} /></div>
                      </div>
                    )}
                    <label htmlFor="escola-aval" className="font-bold text-brand-dark">1. A qual escola você está vinculado(a)? <span className="text-red-600">*</span></label>
                    <p className="mt-1 text-sm text-brand-dark/70">Escolha a escola que vai avaliar agora.</p>
                    <select
                      id="escola-aval"
                      value={escolhida}
                      onChange={(e) => setEscolhida(e.target.value)}
                      className="mt-3 w-full rounded-xl border border-black/15 bg-white px-4 py-3 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-brand-light/30"
                    >
                      <option value="">Selecione a escola</option>
                      {(dados?.escolas ?? []).map((e) => (
                        <option key={e.id} value={e.id}>{e.nome}{e.respondida ? " — respondida" : e.rascunho ? " — em andamento" : ""}</option>
                      ))}
                    </select>
                    {total === 0 && <p className="mt-2 text-sm text-brand-dark/70">Não encontrei escolas na sua ficha de adesão.</p>}
                    {sel && (
                      <p className={`mt-3 inline-flex rounded-full px-3 py-1 text-xs font-bold ${sel.respondida ? "bg-[#E3F4EA] text-[#17613B]" : sel.rascunho ? "bg-[#FFF3CC] text-[#6E4B00]" : "bg-black/5 text-brand-dark/60"}`}>
                        {sel.respondida ? "Já respondida" : sel.rascunho ? "Em andamento" : "Ainda não respondida"}
                      </p>
                    )}
                    <div className="mt-5">
                      <button type="button" disabled={!escolhida} onClick={() => sel && abrirEscola(sel)} className={`${BOTAO} bg-brand text-white shadow-sm hover:bg-brand-dark`}>
                        {sel?.respondida ? "Ver / corrigir respostas" : sel?.rascunho ? "Continuar avaliação →" : "Começar avaliação →"}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold text-brand-dark">🏫 {escola.nome}</p>
              <button type="button" onClick={() => setEscola(null)} className="text-sm font-semibold text-brand-light hover:underline">← Trocar de escola</button>
            </div>
            <div className="flex gap-1.5" aria-label="Etapas">
              {BLOCOS.map((b, i) => <span key={b.id} className={`h-1.5 flex-1 rounded-full ${i <= etapa ? "bg-brand" : "bg-black/10"}`} />)}
            </div>
            <div>
              <h2 className="text-lg font-bold text-brand-dark">{bloco.titulo}</h2>
              {bloco.apresentacao && <p className="mt-1 max-w-4xl text-sm leading-relaxed text-brand-dark/75">{bloco.apresentacao}</p>}
            </div>

            {bloco.perguntas.map((p) => {
              const falta = tentouAvancar && !respondida(p, respostas);
              return (
                <fieldset key={p.id} className={`rounded-xl border p-4 ${falta ? "border-red-300 bg-red-50/40" : "border-black/10"}`}>
                  <legend className="px-1 font-bold text-brand-dark">{numero(p.id)}. {p.texto} <span className="text-red-600">*</span></legend>
                  {p.tipo === "unica" && (
                    <div className="mt-2 space-y-1.5">
                      {p.opcoes.map((o) => (
                        <label key={o.valor} className="flex cursor-pointer items-start gap-3 rounded-lg px-2 py-1.5 hover:bg-black/[0.03]">
                          <input type="radio" name={p.id} checked={respostas[p.id] === o.valor} onChange={() => setRespostas({ ...respostas, [p.id]: o.valor })} className="mt-1 h-4 w-4 accent-[#1f6b3a]" />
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
                                <button key={o.valor} type="button" onClick={() => setRespostas({ ...respostas, [p.id]: { ...(respostas[p.id] ?? {}), [it.id]: o.valor } })}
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
                    <textarea value={respostas[p.id] ?? ""} onChange={(e) => setRespostas({ ...respostas, [p.id]: e.target.value })} rows={4} placeholder="Escreva sua resposta"
                      className="mt-2 w-full rounded-lg border border-black/10 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-light/30" />
                  )}
                  {p.tipo === "nota" && (
                    <div className="mt-2">
                      <div className="flex flex-wrap gap-2">
                        {Array.from({ length: p.ate - p.de + 1 }, (_, i) => String(p.de + i)).map((n) => (
                          <button key={n} type="button" onClick={() => setRespostas({ ...respostas, [p.id]: n })}
                            className={`h-10 w-10 rounded-lg border text-sm font-semibold transition ${respostas[p.id] === n ? "border-[#1f6b3a] bg-[#1f6b3a] text-white" : "border-black/10 bg-white hover:bg-black/[0.03]"}`}>{n}</button>
                        ))}
                      </div>
                      <p className="mt-1.5 flex justify-between text-xs text-brand-dark/60"><span>{p.pontaMin}</span><span>{p.pontaMax}</span></p>
                    </div>
                  )}
                  {falta && <p className="mt-2 text-xs font-semibold text-red-700">Responda esta pergunta para continuar.</p>}
                </fieldset>
              );
            })}

            {erro && <p className="text-sm text-red-700">{erro}</p>}
            <div className="flex justify-between gap-3">
              <button type="button" disabled={etapa === 0 || salvando} onClick={() => { setEtapa(etapa - 1); setTentouAvancar(false); window.scrollTo({ top: 0 }); }} className={`${BOTAO} border border-black/10 bg-white text-brand-dark hover:bg-black/[0.03]`}>Voltar</button>
              {etapa < BLOCOS.length - 1
                ? <button type="button" disabled={salvando} onClick={avancar} className={`${BOTAO} bg-brand text-white hover:bg-brand-dark`}>{salvando ? "Salvando..." : "Avançar"}</button>
                : <button type="button" disabled={salvando} onClick={enviar} className={`${BOTAO} bg-brand text-white hover:bg-brand-dark`}>{salvando ? "Enviando..." : "Enviar avaliação"}</button>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
