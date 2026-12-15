"use client";

import { useEffect, useState } from "react";
import { TituloPagina } from "@/components/TituloPagina";
import { usePerfil } from "@/lib/usePerfil";
import { apiGet } from "@/lib/api";
import { BookOpenIcon, CheckIcon, LockIcon, UserIcon } from "@/components/icons";
import { CertificadoView, CSS_IMPRESSAO_CERTIFICADO } from "@/components/CertificadoView";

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

type Formacao = { nome: string; relatorio: boolean; lista: boolean };
type Certificado = {
  sem_edicao?: boolean; liberado?: boolean; formacoes_ok?: boolean; portfolio_ok?: boolean; concluidas?: number; total?: number; formacoes?: Formacao[];
  carga_horaria?: number; codigo?: string; nome?: string; municipio?: string | null; edicao?: string | null; data_conclusao?: string | null;
};

// Página do coordenador: acompanha as 4 formações e, quando todas estão concluídas, libera o certificado (32 horas).
export default function CertificadoPage() {
  const { perfil, carregando } = usePerfil();
  const [dados, setDados] = useState<Certificado | null>(null);
  const [erro, setErro] = useState("");
  const [verCertificado, setVerCertificado] = useState(false);

  useEffect(() => {
    if (carregando || perfil?.role !== "municipio") return;
    apiGet("/api/certificado").then(setDados).catch((e) => setErro(e?.message || "Não foi possível carregar."));
  }, [carregando, perfil?.role]);

  const liberado = Boolean(dados?.liberado);

  return (
    <div className="max-w-[112.5rem] p-4 sm:p-8">
      <style>{CSS_IMPRESSAO_CERTIFICADO}</style>
      <div className="rounded-2xl border border-black/5 bg-white p-4 shadow-sm sm:p-5">
        <TituloPagina descricao="Concluindo as 4 formações do projeto, o seu certificado é liberado aqui.">Certificado</TituloPagina>

        {carregando || (!dados && !erro) ? null : perfil?.role !== "municipio" ? (
          <p className="mt-4 text-sm text-brand-dark/75">Esta página é só para coordenadores.</p>
        ) : erro ? (
          <p className="mt-4 text-sm text-red-700">{erro}</p>
        ) : dados?.sem_edicao ? (
          <p className="mt-4 text-sm text-brand-dark/75">Não há edição em andamento.</p>
        ) : (
          <div className="mt-5 space-y-5">
            <div className={`flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-semibold ${liberado || dados?.formacoes_ok ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>
              {liberado || dados?.formacoes_ok ? <CheckIcon className="h-5 w-5" /> : <LockIcon className="h-5 w-5" />}
              {liberado
                ? "Parabéns! Seu certificado foi liberado pelo administrador."
                : dados?.formacoes_ok
                  ? (dados?.portfolio_ok ? "Portfólio validado! Aguarde: o administrador vai liberar o seu certificado." : "Você concluiu as 4 formações! Falta o portfólio ser validado para liberar o certificado.")
                  : `Certificado bloqueado: ${dados?.concluidas ?? 0} de ${dados?.total ?? 4} formações concluídas.`}
            </div>

            <div className="grid gap-4 rounded-2xl bg-gradient-to-r from-[#eaf6ee] to-[#f6fbf8] p-3 ring-1 ring-emerald-100 lg:grid-cols-[14rem_minmax(0,1fr)] lg:p-4">
              <div className="flex items-center gap-3 border-emerald-200 p-2 lg:border-r">
                <Medalha className="h-16 w-14 shrink-0" />
                <div>
                  <p className="text-3xl font-extrabold leading-none text-brand-dark">{Math.round(((dados?.concluidas ?? 0) / (dados?.total || 4)) * 100)}%</p>
                  <p className="mt-1 text-xs text-brand-dark/65">{dados?.concluidas ?? 0} de {dados?.total ?? 4} formações concluídas</p>
                </div>
              </div>
              <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {(dados?.formacoes ?? []).map((f, i) => {
                  const ok = f.relatorio && f.lista;
                  const Icone = ICONES_FORMACAO[i % ICONES_FORMACAO.length];
                  return (
                    <li key={f.nome} className={`flex items-start gap-3 rounded-2xl border p-3 shadow-sm ${ok ? "border-emerald-100 bg-white" : "border-black/10 bg-white/60"}`}>
                      <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${ok ? "bg-[#e3f3e8] text-[#1B6B3F]" : "bg-black/5 text-brand-dark/40"}`}><Icone className="h-6 w-6" /></span>
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center justify-between gap-2 font-bold text-brand-dark">{f.nome}{ok && <CheckIcon className="h-6 w-6 shrink-0 rounded-full bg-emerald-500 p-1 text-white" />}</p>
                        <p className={`text-sm font-bold ${ok ? "text-emerald-600" : "text-brand-dark/55"}`}>{ok ? "Concluída" : "Pendente"}</p>
                        <ul className="mt-1 space-y-0.5 text-xs text-brand-dark/70">
                          <li className="flex items-center gap-1.5"><span className={`flex h-3.5 w-3.5 items-center justify-center rounded-sm text-[0.6rem] font-bold leading-none ${f.relatorio ? "bg-emerald-500 text-white" : "bg-black/10 text-transparent"}`}>✓</span>Relatório de formação</li>
                          <li className="flex items-center gap-1.5"><span className={`flex h-3.5 w-3.5 items-center justify-center rounded-sm text-[0.6rem] font-bold leading-none ${f.lista ? "bg-emerald-500 text-white" : "bg-black/10 text-transparent"}`}>✓</span>Lista de presença</li>
                        </ul>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
            {!liberado && <p className="text-xs text-brand-dark/60">Cada formação conta como concluída quando o relatório e a lista de presença foram enviados. Envie em Relatórios/Ações.</p>}

            {liberado && (
              <>
                <div className="flex flex-wrap justify-end gap-3">
                  <button type="button" onClick={() => setVerCertificado(true)} className="rounded-lg border border-brand/30 bg-white px-5 py-2.5 text-sm font-bold text-brand hover:bg-brand/5">
                    Ver certificado
                  </button>
                  <button type="button" onClick={() => { setVerCertificado(true); setTimeout(() => window.print(), 400); }} className="rounded-lg bg-brand px-5 py-2.5 text-sm font-bold text-white hover:bg-brand-dark">
                    Baixar certificado (PDF)
                  </button>
                </div>
                {verCertificado && (
                  <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-black/60 p-4" onClick={() => setVerCertificado(false)}>
                    <div className="w-full" style={{ maxWidth: "min(72rem, calc((100vh - 6.5rem) * 297 / 210))" }} onClick={(e) => e.stopPropagation()}>
                      <CertificadoView dados={dados ?? {}} />
                    </div>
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
    </div>
  );
}
