"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CertificadoView, VersoCertificado } from "@/components/CertificadoView";
import { API_BASE } from "@/lib/api";
import { mascaraCpf } from "@/lib/mascaras";

type Registro = {
  nome: string; cpf: string; escola: string; municipio: string;
  conferencia?: string; liberadas: number[]; datas: Record<string, string | null>; certificado: boolean; datas_todas: Record<string, string | null>;
};
type Doc = { r: Registro; formacao: number }; // formacao 0 = certificado

const dataBr = (d: string | null | undefined) => (d ? d.split("-").reverse().join("/") : "");
// período do certificado: da primeira à última formação
const periodoDe = (r: Registro) => {
  const d = [1, 2, 3, 4].map((n) => r.datas_todas[String(n)]).filter((x): x is string => Boolean(x)).sort();
  return d.length ? `${dataBr(d[0])} a ${dataBr(d[d.length - 1])}` : undefined;
};
const BOTAO = "rounded-lg bg-[#0B8F6A] px-4 py-2 text-sm font-bold text-white disabled:opacity-60";

// Desenho: livro aberto com três pessoinhas e raios de sol (formação concluída)
const Desenho = () => (
  <svg viewBox="0 0 160 140" className="h-28 w-auto shrink-0 sm:h-36" aria-hidden="true">
    <ellipse cx="80" cy="78" rx="72" ry="58" fill="#E3F4EA" />
    <g stroke="#F2B705" strokeWidth="4" strokeLinecap="round"><path d="M80 8v14" /><path d="M56 16l7 12" /><path d="M104 16l-7 12" /></g>
    <path d="M14 100c22-8 46-8 66 4 20-12 44-12 66-4v22c-22-8-46-8-66 4-20-12-44-12-66-4z" fill="#2F9E62" />
    <path d="M22 96c20-6 40-6 58 4 18-10 38-10 58-4v18c-20-6-40-6-58 4-18-10-38-10-58-4z" fill="#FFFFFF" stroke="#1E7A43" strokeWidth="2.5" strokeLinejoin="round" />
    <path d="M80 100v18" stroke="#1E7A43" strokeWidth="2.5" />
    <g fill="#1E7A43"><circle cx="80" cy="46" r="9" /><path d="M62 90c0-16 8-28 18-28s18 12 18 28z" /></g>
    <g fill="#F2B705"><circle cx="42" cy="62" r="7" /><path d="M28 94c0-13 6-22 14-22s14 9 14 22z" /><circle cx="118" cy="62" r="7" /><path d="M104 94c0-13 6-22 14-22s14 9 14 22z" /></g>
  </svg>
);

const IMPRESSAO = `
.folha-declaracao { display: none; }
@media print {
  @page { size: A4 landscape; margin: 0; }
  body > *:not(.folha-declaracao) { display: none !important; }
  html, body { background: #fff !important; }
  .folha-declaracao { display: flex; flex-direction: column; align-items: center; justify-content: space-between; box-sizing: border-box; height: 209mm; padding: 22mm 28mm; color: #14352a; text-align: center; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .folha-declaracao { border: 4mm solid #1a6128; position: relative; }
  .folha-declaracao::before { content: ""; position: absolute; inset: 0; border: 1.5mm solid #a8bfa2; pointer-events: none; }
  .folha-declaracao .logos { display: flex; gap: 20mm; align-items: center; }
  .folha-declaracao .logos img { height: 24mm; width: auto; }
  .folha-declaracao h1 { margin: 0; font-size: 26px; text-transform: uppercase; letter-spacing: 1px; }
  .folha-declaracao p { margin: 0; font-size: 16px; line-height: 1.8; }
  .folha-declaracao .assinatura { border-top: 1px solid #14352a; padding-top: 2mm; min-width: 90mm; font-size: 13px; }
  .folha-declaracao.folha-cert { display: block; border: 0; padding: 0; break-after: page; }
  .folha-declaracao.folha-cert:last-of-type { break-after: auto; }
  .folha-declaracao.folha-cert::before { display: none; }
  .folha-cert > div { max-width: none !important; width: 297mm !important; height: 209mm !important; aspect-ratio: auto !important; box-shadow: none !important; }
}
`;

// Página pública (sem login): o professor digita o CPF e emite as declarações e o certificado já liberados.
export default function DeclaracaoPublicaPage() {
  const [cpf, setCpf] = useState("");
  const [isca, setIsca] = useState("");
  const [registros, setRegistros] = useState<Registro[] | null>(null);
  const [erro, setErro] = useState("");
  const [buscando, setBuscando] = useState(false);
  const [doc, setDoc] = useState<Doc | null>(null);

  useEffect(() => {
    if (!doc) return;
    const fim = () => setDoc(null);
    window.addEventListener("afterprint", fim);
    const t = setTimeout(() => window.print(), 500);
    return () => { clearTimeout(t); window.removeEventListener("afterprint", fim); };
  }, [doc]);

  async function consultar(e: React.FormEvent) {
    e.preventDefault();
    setErro(""); setRegistros(null); setBuscando(true);
    try {
      const res = await fetch(API_BASE + "/api/publico/declaracoes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cpf, site: isca }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? `Erro ${res.status}`);
      setRegistros(json.registros ?? []);
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Não foi possível consultar.");
    } finally {
      setBuscando(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-gradient-to-b from-white via-[#F4FAF6] to-[#E3F2E8]">
      <style>{IMPRESSAO}</style>

      {/* topo: logos à esquerda e onda verde à direita */}
      <header className="relative overflow-hidden bg-white shadow-[0_2px_12px_rgba(15,74,53,0.08)]">
        <svg aria-hidden="true" viewBox="0 0 400 100" preserveAspectRatio="none" className="absolute right-0 top-0 h-full w-1/2 max-w-[34rem]">
          <path d="M0 100 C 120 90 200 70 260 40 C 310 14 360 6 400 0 L400 100Z" fill="#A9DDB8" />
          <path d="M120 100 C 220 92 290 70 340 44 C 370 28 390 14 400 8 L400 100Z" fill="#4CBF73" />
        </svg>
        <div className="relative mx-auto flex max-w-5xl items-center justify-center gap-5 px-4 py-4 sm:px-8">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-valores.png" alt="Projeto Valores" className="h-14 w-auto sm:h-16" />
          <span aria-hidden="true" className="h-12 w-px bg-[#1E7A43]/60" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-sistema-header.png" alt="Sistema FAEC SENAR Ceará — Sindicato Rural" width={800} height={294} className="h-12 w-auto sm:h-14" />
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-4 py-8 sm:py-10">
        <div className="flex flex-col items-center gap-4 rounded-2xl bg-white p-5 shadow-[0_6px_24px_rgba(15,74,53,0.10)] sm:flex-row sm:items-center sm:gap-6">
          <Desenho />
          <div className="min-w-0 flex-1 sm:border-l-2 sm:border-[#CFE6DC] sm:pl-6">
            <h1 className="text-xl font-extrabold text-[#0F3D2B] sm:text-2xl">Declaração e certificado — Projeto Valores</h1>
            <p className="mt-1 text-sm text-brand-dark/80">Digite o seu CPF para emitir a declaração de cada formação e o certificado.</p>
            <form onSubmit={consultar} className="mt-4 flex flex-wrap gap-3">
              <div className="relative min-w-[12rem] flex-1">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="#1E7A43" strokeWidth="1.8" strokeLinecap="round" className="absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" /></svg>
                <input className="w-full rounded-xl border border-[#BFE0CC] bg-white py-3 pl-11 pr-3 text-base focus:border-[#0FA678] focus:outline-none focus:ring-4 focus:ring-[#0FA678]/15" placeholder="000.000.000-00" inputMode="numeric" autoComplete="off" value={cpf} onChange={(e) => setCpf(mascaraCpf(e.target.value))} />
              </div>
              <input tabIndex={-1} aria-hidden="true" autoComplete="off" value={isca} onChange={(e) => setIsca(e.target.value)} style={{ position: "absolute", left: "-9999px", width: 1, height: 1, opacity: 0 }} />
              <button type="submit" className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-b from-[#12A06A] to-[#0B7A52] px-6 py-3 text-base font-bold text-white shadow-md disabled:opacity-60" disabled={buscando || cpf.replace(/\D/g, "").length !== 11}>
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" className="h-5 w-5"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>
                {buscando ? "Consultando…" : "Consultar"}
              </button>
            </form>
          </div>
        </div>

        {erro && <p role="alert" className="mt-4 rounded-lg bg-[#FDE8E8] px-4 py-2 text-sm font-semibold text-[#9B1C1C]">{erro}</p>}
        {registros && registros.length === 0 && <p className="mt-4 rounded-xl bg-white/80 p-4 text-sm text-brand-dark/80">Não encontramos esse CPF na lista de professores. Confira os números ou fale com o coordenador do seu município.</p>}
        {registros?.map((r, i) => (
          <section key={i} className="mt-4 rounded-2xl bg-white p-4 shadow-[0_6px_24px_rgba(15,74,53,0.10)]">
            <p className="font-bold text-brand-dark">{r.nome}</p>
            <p className="text-sm text-brand-dark/70">{r.escola} · {r.municipio}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {[1, 2, 3, 4].map((n) => (
                <button key={n} type="button" className={BOTAO} disabled={!r.liberadas.includes(n)} onClick={() => setDoc({ r, formacao: n })}>Declaração {n}ª</button>
              ))}
              <button type="button" className={BOTAO} disabled={!r.certificado} onClick={() => setDoc({ r, formacao: 0 })}>Certificado</button>
            </div>
            {r.liberadas.length < 4 || !r.certificado ? <p className="mt-2 text-xs text-brand-dark/60">Os botões apagados ainda não foram liberados (presença não registrada ou ficha ainda não validada).</p> : null}
          </section>
        ))}
      </main>

      {/* rodapé: ondas verdes, frase e desenho do campo */}
      <footer className="relative mt-4 h-36 overflow-hidden sm:h-44">
        <svg aria-hidden="true" viewBox="0 0 1200 180" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
          <path d="M0 70 C 200 20 420 30 640 70 C 860 110 1040 100 1200 50 L1200 180 L0 180Z" fill="#A9DDB8" />
          <path d="M0 105 C 240 60 460 70 680 100 C 880 128 1040 120 1200 84 L1200 180 L0 180Z" fill="#4CBF73" />
          <path d="M0 135 C 260 100 480 108 700 128 C 900 146 1060 142 1200 120 L1200 180 L0 180Z" fill="#0E6B4E" />
        </svg>
        <p className="absolute bottom-5 left-6 max-w-[16rem] text-2xl font-semibold italic leading-tight text-white sm:left-12 sm:max-w-sm sm:text-3xl" style={{ fontFamily: "'Segoe Script', 'Brush Script MT', cursive" }}>
          Educação que transforma, fortalece o campo!
        </p>
        <svg aria-hidden="true" viewBox="0 0 220 70" fill="none" stroke="#BFE8CC" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="absolute bottom-4 right-6 hidden h-16 w-auto sm:block sm:right-12">
          <path d="M14 60V44M14 44c-8 0-10-8-10-12 8 0 10 6 10 12zM14 40c0-8 6-12 12-12 0 6-4 12-12 12z" />
          <circle cx="132" cy="52" r="10" /><circle cx="176" cy="56" r="6" /><path d="M118 44V26h22l8 14h18v16M140 26l-4-10h-8M100 62c30-8 60-8 118 0" />
        </svg>
      </footer>

      {doc && doc.formacao === 0 && createPortal(
        <>
          <div className="folha-declaracao folha-cert">
            <CertificadoView dados={{ nome: doc.r.nome, cpf: mascaraCpf(doc.r.cpf), municipio: doc.r.municipio, carga_horaria: 32, periodo: periodoDe(doc.r), conferencia: doc.r.conferencia }} />
          </div>
          <div className="folha-declaracao folha-cert"><VersoCertificado /></div>
        </>,
        document.body,
      )}
      {doc && doc.formacao !== 0 && createPortal(
        <div className="folha-declaracao">
          <div className="logos">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-valores-termo.png" alt="Projeto Valores" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-senar-termo.png" alt="Senar" />
          </div>
          <h1>Declaração de Participação</h1>
          <p>
            Declaramos que{" "}
            <b>{doc.r.nome}</b>, CPF {mascaraCpf(doc.r.cpf)}, da escola {doc.r.escola}, no município de {doc.r.municipio}, participou{" "}
            da <b>{doc.formacao}ª Formação</b> do Projeto Valores, realizada em {dataBr(doc.r.datas[String(doc.formacao)])}.
          </p>
          <div className="assinatura">Coordenação do Projeto Valores</div>
        </div>,
        document.body,
      )}
    </div>
  );
}
