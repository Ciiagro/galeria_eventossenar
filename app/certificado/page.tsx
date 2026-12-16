"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { TituloPagina } from "@/components/TituloPagina";
import { usePerfil } from "@/lib/usePerfil";
import { apiGet } from "@/lib/api";
import { BookOpenIcon, CheckIcon, LockIcon, UserIcon } from "@/components/icons";
import { CertificadoView, VersoCertificado, ImpressaoCertificado, CSS_IMPRESSAO_CERTIFICADO } from "@/components/CertificadoView";

// medalha verde com troféu dourado (selo de progresso)
const Medalha = ({ className = "h-16 w-16" }: { className?: string }) => (
  <svg viewBox="0 0 64 72" className={className} aria-hidden="true">
    <path d="M18 44 L10 68 L22 62 L28 70 L32 48Z" fill="#1E7A43" />
    <path d="M46 44 L54 68 L42 62 L36 70 L32 48Z" fill="#2F9E62" />
    <circle cx="32" cy="30" r="27" fill="#1E7A43" />
    <circle cx="32" cy="30" r="22" fill="#52B374" stroke="#E8F7EE" strokeWidth="2" />
    <path d="M24 17h16v9a8 8 0 0 1-16 0z" fill="#F2C94C" />
    <path d="M24 19h-4a3 3 0 0 0 0 6h4M40 19h4a3 3 0 0 1 0 6h-4" fill="none" stroke="#F2C94C" strokeWidth="2" />
    <rect x="29.5" y="33" width="5" height="5" fill="#F2C94C" />
    <rect x="25" y="38" width="14" height="3.5" rx="1" fill="#D9A92B" />
  </svg>
);

const Grafico = ({ className = "h-6 w-6" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true"><rect x="3" y="13" width="4" height="8" rx="1" /><rect x="10" y="8" width="4" height="13" rx="1" /><rect x="17" y="3" width="4" height="18" rx="1" /></svg>
);
const Video = ({ className = "h-6 w-6" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true"><path d="M3 6.5A2.5 2.5 0 015.5 4h8A2.5 2.5 0 0116 6.5v11a2.5 2.5 0 01-2.5 2.5h-8A2.5 2.5 0 013 17.5z" /><path d="M17 10l4-2.5v9L17 14z" /></svg>
);
const ICONES_FORMACAO = [BookOpenIcon, UserIcon, Grafico, Video];

type Formacao = { nome: string; relatorio: boolean; lista: boolean; validada?: boolean };
type Certificado = {
  sem_edicao?: boolean; liberado?: boolean; formacoes_ok?: boolean; portfolio_ok?: boolean; concluidas?: number; total?: number; formacoes?: Formacao[];
  carga_horaria?: number; codigo?: string; periodo?: string | null; nome?: string; municipio?: string | null; edicao?: string | null; data_conclusao?: string | null;
};

const CSS_DECL = `
.folha-decl-coord { display: none; }
@media print {
  .folha-decl-coord, .folha-decl-coord * { visibility: visible; }
  .folha-decl-coord { position: fixed; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: space-between; box-sizing: border-box; padding: 22mm 28mm; background: #fff; color: #14352a; text-align: center; }
  .folha-decl-coord { border: 4mm solid #1a6128; }
  .folha-decl-coord::before { content: ""; position: absolute; inset: 0; border: 1.5mm solid #a8bfa2; pointer-events: none; }
  .folha-decl-coord .logos { display: flex; gap: 20mm; align-items: center; }
  .folha-decl-coord .logos img { height: 24mm; width: auto; }
  .folha-decl-coord h1 { margin: 0; font-size: 26px; text-transform: uppercase; letter-spacing: 1px; }
  .folha-decl-coord p { margin: 0; font-size: 16px; line-height: 1.8; }
  .folha-decl-coord .assinatura { border-top: 1px solid #14352a; padding-top: 2mm; min-width: 90mm; font-size: 13px; }
  body:has(> .folha-decl-coord) > *:not(.folha-decl-coord) { display: none !important; }
}
`;
const dataBr = (d: string | null | undefined) => (d ? d.split("-").reverse().join("/") : "");

// Página do coordenador: acompanha as 4 formações e, quando todas estão concluídas, libera o certificado (32 horas).
export default function CertificadoPage() {
  const { perfil, carregando } = usePerfil();
  const [dados, setDados] = useState<Certificado | null>(null);
  const [erro, setErro] = useState("");
  const [verCertificado, setVerCertificado] = useState(false);
  // declaração do coordenador por formação: libera quando a lista assinada da formação foi validada pelo apoio
  const [freq, setFreq] = useState<{ validadas?: number[]; formacoes?: { formacao: number; data: string | null }[] } | null>(null);
  const [declaracao, setDeclaracao] = useState<number | null>(null);

  useEffect(() => {
    if (carregando || perfil?.role !== "municipio" || !perfil.municipio_id) return;
    apiGet("/api/frequencia").then(setFreq).catch(() => setFreq(null));
  }, [carregando, perfil?.role, perfil?.municipio_id]);

  useEffect(() => {
    if (declaracao === null) return;
    const fim = () => setDeclaracao(null);
    window.addEventListener("afterprint", fim);
    const t = setTimeout(() => window.print(), 500);
    return () => { clearTimeout(t); window.removeEventListener("afterprint", fim); };
  }, [declaracao]);

  useEffect(() => {
    if (carregando || perfil?.role !== "municipio") return;
    apiGet("/api/certificado").then(setDados).catch((e) => setErro(e?.message || "Não foi possível carregar."));
  }, [carregando, perfil?.role]);

  const liberado = Boolean(dados?.liberado);

  return (
    <div className="max-w-[112.5rem] p-4 sm:p-8">
      <style>{CSS_IMPRESSAO_CERTIFICADO}</style>
      <style>{CSS_DECL}</style>
      <div className="rounded-2xl border border-black/5 bg-white p-4 shadow-sm sm:p-5">
        <TituloPagina descricao="Concluindo as 4 formações do projeto, o seu certificado é liberado aqui.">Certificado</TituloPagina>

        {carregando || (!dados && !erro) ? null : perfil?.role !== "municipio" ? (
          <p className="mt-4 text-sm text-brand-dark/75">Esta página é só para coordenadores.</p>
        ) : erro ? (
          <p className="mt-4 text-sm text-red-700">{erro}</p>
        ) : dados?.sem_edicao ? (
          <p className="mt-4 text-sm text-brand-dark/75">Não há edição em andamento.</p>
        ) : (
          <div className="mt-5 space-y-5 text-center">
            <div className={`flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-semibold ${liberado || dados?.formacoes_ok ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>
              {liberado || dados?.formacoes_ok ? <CheckIcon className="h-5 w-5" /> : <LockIcon className="h-5 w-5" />}
              {liberado
                ? "Parabéns! Seu certificado foi liberado pelo administrador."
                : dados?.formacoes_ok
                  ? (dados?.portfolio_ok ? "Portfólio validado! Aguarde: o administrador vai liberar o seu certificado." : "Você concluiu as 4 formações! Falta o portfólio ser validado para liberar o certificado.")
                  : `Certificado bloqueado: ${dados?.concluidas ?? 0} de ${dados?.total ?? 4} formações concluídas.`}
            </div>

            <div className="grid gap-6 rounded-2xl bg-gradient-to-b from-[#e8f6ee] to-[#f7fcf9] p-4 ring-1 ring-emerald-100 lg:grid-cols-[15rem_minmax(0,1fr)] lg:p-6">
              <div className="flex flex-col items-center justify-center gap-2 text-center">
                <div className="relative h-36 w-36">
                  <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden="true">
                    <circle cx="60" cy="60" r="52" fill="#fff" stroke="#D9DEE3" strokeWidth="9" />
                    <circle cx="60" cy="60" r="52" fill="none" stroke="#1FA463" strokeWidth="9" strokeLinecap="round" strokeDasharray={`${(2 * Math.PI * 52 * (dados?.concluidas ?? 0)) / (dados?.total || 4)} ${2 * Math.PI * 52}`} />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <svg viewBox="0 0 40 36" className="h-9 w-9" aria-hidden="true">
                      <path d="M10 4h20v11a10 10 0 0 1-20 0z" fill="#F2C94C" />
                      <path d="M10 7H5a4 4 0 0 0 0 8h5M30 7h5a4 4 0 0 1 0 8h-5" fill="none" stroke="#F2C94C" strokeWidth="2.5" />
                      <rect x="17" y="24" width="6" height="6" fill="#F2C94C" />
                      <rect x="11" y="30" width="18" height="4" rx="1.5" fill="#D9A92B" />
                    </svg>
                    <span className="text-3xl font-extrabold leading-none text-brand-dark">{Math.round(((dados?.concluidas ?? 0) / (dados?.total || 4)) * 100)}%</span>
                  </div>
                </div>
                <p className="text-sm text-brand-dark/75">{dados?.concluidas ?? 0} de {dados?.total ?? 4} formações concluídas</p>
                <div className="h-2.5 w-40 overflow-hidden rounded-full bg-black/10"><div className="h-full rounded-full bg-[#1FA463]" style={{ width: `${((dados?.concluidas ?? 0) / (dados?.total || 4)) * 100}%` }} /></div>
                <p className="mt-1 text-base font-bold italic text-[#1E7A43]">Continue evoluindo!</p>
              </div>
              <ul className="grid gap-x-4 gap-y-6 pt-4 sm:grid-cols-2 xl:grid-cols-4">
                {(dados?.formacoes ?? []).map((f, i) => {
                  const ok = f.relatorio && f.lista;
                  const Icone = ICONES_FORMACAO[i % ICONES_FORMACAO.length];
                  const pode = ok && Boolean(f.validada || freq?.validadas?.includes(i + 1));
                  return (
                    <li key={f.nome} className={`relative flex flex-col items-center rounded-2xl border-2 bg-white px-3 pb-3 pt-7 text-center shadow-sm ${ok ? "border-[#1FA463]" : "border-black/10"}`}>
                      <span className={`absolute -top-4 left-1/2 flex h-8 w-8 -translate-x-1/2 items-center justify-center rounded-full text-xs font-extrabold text-white ring-4 ring-[#eef8f2] ${ok ? "bg-[#0B8F6A]" : "bg-slate-500"}`}>{i + 1}º</span>
                      {ok && <CheckIcon className="absolute -right-2 -top-3 h-7 w-7 rounded-full bg-[#1FA463] p-1.5 text-white" />}
                      <span className={`flex h-16 w-16 items-center justify-center rounded-full ${ok ? "bg-[#e3f3e8] text-[#1B6B3F]" : "bg-black/5 text-brand-dark/45"}`}><Icone className="h-8 w-8" /></span>
                      <p className="mt-2 text-lg font-extrabold leading-tight text-brand-dark">Formação</p>
                      <p className={`text-lg font-extrabold leading-tight ${ok ? "text-[#0B8F6A]" : "text-brand-dark/55"}`}>{ok ? "Concluída" : "Pendente"}</p>
                      <ul className="mt-3 w-full space-y-1 border-t border-black/10 pt-3 text-center text-xs text-brand-dark/75">
                        <li className="flex items-center justify-center gap-2"><span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] text-[0.65rem] font-bold leading-none ${f.relatorio ? "bg-[#0B8F6A] text-white" : "bg-black/10 text-transparent"}`}>✓</span>Relatório de formação</li>
                        <li className="flex items-center justify-center gap-2"><span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] text-[0.65rem] font-bold leading-none ${f.lista ? "bg-[#0B8F6A] text-white" : "bg-black/10 text-transparent"}`}>✓</span>Lista de presença</li>
                      </ul>
                      <button type="button" disabled={!pode} onClick={() => setDeclaracao(i + 1)}
                        title={!ok ? "Envie o relatório e a lista de presença" : pode ? "Emitir declaração" : "Aguardando validação da lista de presença"}
                        className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-[#0B8F6A] px-3 py-2.5 text-sm font-bold leading-tight text-white disabled:bg-black/10 disabled:text-brand-dark/50">
                        <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 3h7l5 5v13H7z" /><path d="M12 11v6m0 0l-2.5-2.5M12 17l2.5-2.5" /></svg>
                        <span>Emitir<br />declaração</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
            <div className="mx-auto grid max-w-3xl gap-4 sm:grid-cols-2">
              <div className={`flex flex-col items-center rounded-2xl border-2 bg-white px-4 py-5 text-center shadow-sm ${dados?.portfolio_ok ? "border-[#1FA463]" : "border-black/10"}`}>
                <span className={`flex h-14 w-14 items-center justify-center rounded-full ${dados?.portfolio_ok ? "bg-[#e3f3e8] text-[#1B6B3F]" : "bg-black/5 text-brand-dark/45"}`}><BookOpenIcon className="h-7 w-7" /></span>
                <p className="mt-2 text-lg font-extrabold text-brand-dark">Portfólio</p>
                <p className={`text-sm font-bold ${dados?.portfolio_ok ? "text-[#0B8F6A]" : "text-brand-dark/55"}`}>{dados?.portfolio_ok ? "Validado" : "Aguardando validação"}</p>
                <p className="mt-1 text-xs text-brand-dark/65">Enviado em Relatórios e validado pelo apoio.</p>
              </div>
              <div className={`flex flex-col items-center rounded-2xl border-2 bg-white px-4 py-5 text-center shadow-sm ${liberado ? "border-[#1FA463]" : "border-black/10"}`}>
                <span className={`flex h-14 w-14 items-center justify-center rounded-full ${liberado ? "bg-[#fdf3d0]" : "bg-black/5"}`}><Medalha className="h-10 w-9" /></span>
                <p className="mt-2 text-lg font-extrabold text-brand-dark">Certificado</p>
                <p className={`text-sm font-bold ${liberado ? "text-[#0B8F6A]" : "text-brand-dark/55"}`}>{liberado ? "Liberado" : dados?.formacoes_ok && dados?.portfolio_ok ? "Aguardando liberação" : "Bloqueado"}</p>
                <div className="mt-3 flex w-full gap-2">
                  <button type="button" disabled={!liberado} onClick={() => setVerCertificado(true)} className="flex-1 rounded-xl border border-[#0B8F6A] bg-white px-3 py-2 text-sm font-bold text-[#0B8F6A] disabled:border-black/10 disabled:text-brand-dark/45">Ver</button>
                  <button type="button" disabled={!liberado} onClick={() => { setVerCertificado(true); setTimeout(() => window.print(), 400); }} className="flex-1 rounded-xl bg-[#0B8F6A] px-3 py-2 text-sm font-bold text-white disabled:bg-black/10 disabled:text-brand-dark/50">Emitir (PDF)</button>
                </div>
              </div>
            </div>
            {!liberado && <p className="text-xs text-brand-dark/60">Cada formação conta como concluída quando o relatório e a lista de presença foram enviados. Envie em Relatórios/Ações.</p>}

            {liberado && (
              <>
                {verCertificado && (
                  <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-black/60 p-4" onClick={() => setVerCertificado(false)}>
                    <div className="min-h-0 w-full space-y-3 overflow-auto" style={{ maxWidth: "min(72rem, calc((100vh - 6.5rem) * 297 / 210))" }} onClick={(e) => e.stopPropagation()}>
                      <CertificadoView dados={dados ?? {}} />
                      <VersoCertificado />
                    </div>
                    <ImpressaoCertificado dados={dados ?? {}} />
                    <div className="flex gap-3" onClick={(e) => e.stopPropagation()}>
                      <button type="button" onClick={() => window.print()} className="rounded-lg bg-brand px-5 py-2.5 text-sm font-bold text-white hover:bg-brand-dark">Baixar / imprimir (PDF)</button>
                      <button type="button" onClick={() => setVerCertificado(false)} className="rounded-lg bg-white px-5 py-2.5 text-sm font-bold text-brand-dark hover:bg-slate-100">Fechar</button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
      {declaracao !== null && createPortal(
        <div className="folha-decl-coord">
          <div className="logos">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-valores-termo.png" alt="Projeto Valores" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-senar-termo.png" alt="Senar" />
          </div>
          <h1>Declaração de Participação</h1>
          <p>
            Declaramos que <b>{perfil?.nome || "Coordenador(a)"}</b>, coordenador(a) do Projeto Valores no município de {perfil?.municipio_nome}, realizou a <b>{declaracao}ª Formação</b> do Projeto Valores com os professores, em {dataBr(freq?.formacoes?.find((f) => f.formacao === declaracao)?.data)}.
          </p>
          <div className="assinatura">Coordenação do Projeto Valores</div>
        </div>,
        document.body,
      )}
    </div>
  );
}
