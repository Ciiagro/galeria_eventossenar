"use client";

import { useEffect, useMemo, useState } from "react";
import { API_BASE } from "@/lib/api";
import { BLOCOS_PROFESSORES, TODAS_PERGUNTAS_PROFESSORES } from "@/lib/avaliacaoProfessoresPerguntas";
import { CampoPergunta, respondida, type Respostas } from "@/components/CampoPergunta";

type Escola = { id: string; nome: string };
type Municipio = { id: number; nome: string; escolas: Escola[] };

const BOTAO = "rounded-lg px-5 py-3.5 sm:px-6 sm:py-3 text-sm font-bold transition disabled:opacity-60";

// Pesquisa de Satisfação dos professores: página pública (sem login), aberta por um link.
// O link pode trazer a escola (?escola=ID); sem isso o professor escolhe município e escola.
export default function ProfessoresPage() {
  const [municipios, setMunicipios] = useState<Municipio[] | null>(null);
  const [erro, setErro] = useState("");
  const [municipioId, setMunicipioId] = useState("");
  const [escolaId, setEscolaId] = useState("");
  const [etapa, setEtapa] = useState(-1); // -1 = escolher a escola; 0 em diante = blocos
  const [respostas, setRespostas] = useState<Respostas>({});
  const [tentou, setTentou] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const [jaRespondeu, setJaRespondeu] = useState(false); // este aparelho já enviou uma resposta
  const [edicao, setEdicao] = useState("");
  const [isca, setIsca] = useState(""); // campo escondido: só robô preenche

  useEffect(() => {
    fetch(API_BASE + "/api/publico/familias/escolas")
      .then((r) => r.json())
      .then((d) => {
        if (d.error) throw new Error(d.error);
        setMunicipios(d.municipios ?? []);
        // o bloqueio vale só para a edição atual: na próxima, o mesmo aparelho responde de novo
        setEdicao(String(d.edicao ?? ""));
        try { if (window.localStorage.getItem("professores_respondeu") === String(d.edicao ?? "")) setJaRespondeu(true); } catch { /* sem armazenamento: segue normal */ }
        const alvo = new URLSearchParams(window.location.search).get("escola");
        if (alvo) {
          const m = (d.municipios ?? []).find((x: Municipio) => x.escolas.some((e) => e.id === alvo));
          if (m) { setMunicipioId(String(m.id)); setEscolaId(alvo); }
        }
      })
      .catch(() => setErro("Não foi possível abrir o formulário agora. Tente novamente em instantes."));
  }, []);

  const municipio = useMemo(() => municipios?.find((m) => String(m.id) === municipioId), [municipios, municipioId]);
  const escola = municipio?.escolas.find((e) => e.id === escolaId);
  const bloco = BLOCOS_PROFESSORES[etapa];
  const numero = (id: string) => TODAS_PERGUNTAS_PROFESSORES.findIndex((p) => p.id === id) + 2; // a pergunta 1 é a escola
  const faltam = (bloco?.perguntas ?? []).filter((p) => !respondida(p, respostas));

  function avancar() {
    if (etapa === -1) { if (!escola) { setTentou(true); return; } setTentou(false); setEtapa(0); window.scrollTo({ top: 0 }); return; }
    setTentou(true);
    if (faltam.length) return;
    setTentou(false); setEtapa(etapa + 1); window.scrollTo({ top: 0 });
  }

  async function enviar() {
    setTentou(true);
    if (faltam.length || !escola) return;
    setEnviando(true); setErro("");
    try {
      const r = await fetch(API_BASE + "/api/publico/professores", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ escola_id: escola.id, respostas, site: isca }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Não foi possível enviar.");
      try { window.localStorage.setItem("professores_respondeu", edicao); } catch { /* ignora */ }
      setEnviado(true); window.scrollTo({ top: 0 });
    } catch (e) {
      setErro((e as Error).message || "Não foi possível enviar.");
    } finally { setEnviando(false); }
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#f4faf6] to-[#fff6e8]">
      <header className="bg-white shadow-sm">
        <div className="h-1 w-full" style={{ background: "linear-gradient(90deg, #0f4a35 0%, #2f9e62 55%, #a3e635 100%)" }} aria-hidden />
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-3 sm:py-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-sistema-header.png" alt="Sistema FAEC SENAR Ceará — Sindicato Rural" width={800} height={294} className="h-10 w-auto sm:h-14" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-valores-hd.png" alt="Projeto Valores" className="h-12 w-auto drop-shadow-sm sm:h-16" />
        </div>
      </header>

      <div className="relative overflow-hidden bg-gradient-to-br from-[#0f4a35] via-[#1f7a4d] to-[#2f9e62] text-white">
        <div className="pointer-events-none absolute inset-0 opacity-25" style={{ backgroundImage: "url(/fundo-confete.svg)", backgroundSize: "420px" }} aria-hidden />
        <div className="relative mx-auto max-w-3xl px-4 pb-14 pt-6 sm:pb-16 sm:pt-9">
          <p className="text-xs font-semibold uppercase tracking-widest text-white/80">Projeto Valores · Professores</p>
          <h1 className="mt-1 text-2xl font-bold leading-tight sm:text-3xl">Sua opinião faz o projeto crescer</h1>
          <p className="mt-2 max-w-xl text-sm text-white/90 sm:text-base">Conte como foi realizar as atividades com as crianças e o que observou na turma. Leva poucos minutos e não pedimos nome nem CPF.</p>
        </div>
      </div>

      <main className="mx-auto -mt-9 max-w-3xl px-3 pb-6 sm:-mt-10 sm:px-4 sm:pb-10">
        <div className="rounded-2xl border border-black/5 bg-white p-4 shadow-lg shadow-black/10 sm:p-8">
          {enviado ? (
            <div className="py-10 text-center">
              <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#e3f3e8] text-3xl text-[#1f6b3a]">✓</span>
              <h1 className="mt-4 text-2xl font-extrabold text-brand-dark">Obrigado pela sua participação!</h1>
              <p className="mx-auto mt-2 max-w-md text-sm text-brand-dark/75">Sua contribuição ajuda o SENAR Ceará a planejar as próximas edições do Projeto Valores.</p>
            </div>
          ) : jaRespondeu ? (
            <div className="py-10 text-center">
              <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#e3f3e8] text-3xl text-[#1f6b3a]">✓</span>
              <h1 className="mt-4 text-2xl font-extrabold text-brand-dark">Você já respondeu. Obrigado!</h1>
              <p className="mx-auto mt-2 max-w-md text-sm text-brand-dark/75">Cada professor responde uma vez. Se outro professor quiser participar, é só abrir este mesmo link em outro aparelho.</p>
            </div>
          ) : erro && !municipios ? (
            <p className="text-sm text-red-700">{erro}</p>
          ) : !municipios ? (
            <p className="text-sm text-brand-dark/60">Carregando…</p>
          ) : municipios.length === 0 ? (
            <p className="text-sm text-brand-dark/75">O formulário ainda não está disponível. Volte em breve.</p>
          ) : (
            <>
              <div className="flex gap-1.5" aria-label="Etapas">
                {[-1, ...BLOCOS_PROFESSORES.map((_, n) => n)].map((i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${i <= etapa ? "bg-[#1f6b3a]" : "bg-black/10"}`} />)}
              </div>

              {/* campo-isca escondido para barrar robôs */}
              <input value={isca} onChange={(e) => setIsca(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 opacity-0" name="site" />

              {etapa === -1 ? (
                <div className="mt-6 space-y-5">
                  <div>
                    <h2 className="text-lg font-bold text-brand-dark">{BLOCOS_PROFESSORES[0].titulo}</h2>
                    <p className="mt-1 text-sm leading-relaxed text-brand-dark/75">{BLOCOS_PROFESSORES[0].apresentacao}</p>
                  </div>
                  <fieldset className={`min-w-0 rounded-xl border p-3 sm:p-4 ${tentou && !escola ? "border-red-300 bg-red-50/40" : "border-black/10"}`}>
                    <legend className="float-left w-full px-1 pb-2 text-[15px] font-bold leading-snug text-brand-dark sm:text-base">1. A qual escola você está vinculado(a)? <span className="text-red-600">*</span></legend>
                    <p className="clear-both text-sm text-brand-dark/70">Considere a escola onde você trabalha.</p>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <select value={municipioId} onChange={(e) => { setMunicipioId(e.target.value); setEscolaId(""); }} className="w-full rounded-xl border border-black/15 bg-white px-3 py-3 text-base sm:px-4 sm:text-sm">
                        <option value="">Município</option>
                        {municipios.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
                      </select>
                      <select value={escolaId} onChange={(e) => setEscolaId(e.target.value)} disabled={!municipio} className="w-full rounded-xl border border-black/15 bg-white px-3 py-3 text-base sm:px-4 sm:text-sm disabled:bg-black/[0.03]">
                        <option value="">{municipio ? "Escola" : "Escolha o município primeiro"}</option>
                        {municipio?.escolas.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
                      </select>
                    </div>
                    {tentou && !escola && <p className="mt-2 text-xs font-semibold text-red-700">Escolha o município e a escola para continuar.</p>}
                  </fieldset>
                  <div className="flex sm:justify-end"><button type="button" onClick={avancar} className={`${BOTAO} w-full sm:w-auto bg-brand text-white hover:bg-brand-dark`}>Começar →</button></div>
                </div>
              ) : (
                <div className="mt-6 space-y-5">
                  <p className="text-sm font-semibold text-brand-dark/70">🏫 {escola?.nome} · {municipio?.nome}</p>
                  <div>
                    <h2 className="text-lg font-bold text-brand-dark">{bloco.titulo}</h2>
                    {bloco.apresentacao && etapa > 0 && <p className="mt-1 text-sm leading-relaxed text-brand-dark/75">{bloco.apresentacao}</p>}
                  </div>
                  {bloco.perguntas.map((p) => (
                    <CampoPergunta key={p.id} p={p} numero={numero(p.id)} respostas={respostas} onChange={setRespostas} falta={tentou && !respondida(p, respostas)} />
                  ))}
                  {erro && <p className="text-sm text-red-700">{erro}</p>}
                  <div className="flex gap-3 sm:justify-between">
                    <button type="button" disabled={enviando} onClick={() => { setEtapa(etapa - 1); setTentou(false); window.scrollTo({ top: 0 }); }} className={`${BOTAO} flex-1 border border-black/10 bg-white text-brand-dark hover:bg-black/[0.03] sm:flex-none`}>Voltar</button>
                    {etapa < BLOCOS_PROFESSORES.length - 1
                      ? <button type="button" onClick={avancar} className={`${BOTAO} flex-1 bg-brand text-white hover:bg-brand-dark sm:flex-none`}>Avançar</button>
                      : <button type="button" disabled={enviando} onClick={enviar} className={`${BOTAO} flex-1 bg-brand text-white hover:bg-brand-dark sm:flex-none`}>{enviando ? "Enviando..." : "Enviar"}</button>}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
        <p className="mt-4 text-center text-xs text-brand-dark/50">Não pedimos nome, CPF nem qualquer dado pessoal. <a href="/privacidade" target="_blank" rel="noopener noreferrer" className="font-semibold underline">Política de privacidade</a></p>
      </main>
    </div>
  );
}
