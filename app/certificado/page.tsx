"use client";

import { useEffect, useState } from "react";
import { TituloPagina } from "@/components/TituloPagina";
import { usePerfil } from "@/lib/usePerfil";
import { apiGet } from "@/lib/api";
import { AwardIcon, BookOpenIcon, CheckIcon, LockIcon, UserIcon } from "@/components/icons";
import { CertificadoView, CSS_IMPRESSAO_CERTIFICADO } from "@/components/CertificadoView";

const Grafico = ({ className = "h-6 w-6" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true"><rect x="3" y="13" width="4" height="8" rx="1" /><rect x="10" y="8" width="4" height="13" rx="1" /><rect x="17" y="3" width="4" height="18" rx="1" /></svg>
);
const Video = ({ className = "h-6 w-6" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true"><path d="M3 6.5A2.5 2.5 0 015.5 4h8A2.5 2.5 0 0116 6.5v11a2.5 2.5 0 01-2.5 2.5h-8A2.5 2.5 0 013 17.5z" /><path d="M17 10l4-2.5v9L17 14z" /></svg>
);
const ICONES_FORMACAO = [BookOpenIcon, UserIcon, Grafico, Video];

type Formacao = { nome: string; relatorio: boolean; lista: boolean };
type Certificado = {
  sem_edicao?: boolean; liberado?: boolean; formacoes_ok?: boolean; concluidas?: number; total?: number; formacoes?: Formacao[];
  carga_horaria?: number; codigo?: string; nome?: string; municipio?: string | null; edicao?: string | null; data_conclusao?: string | null;
};

// Página do coordenador: acompanha as 4 formações e, quando todas estão concluídas, libera o certificado (32 horas).
export default function CertificadoPage() {
  const { perfil, carregando } = usePerfil();
  const [dados, setDados] = useState<Certificado | null>(null);
  const [erro, setErro] = useState("");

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
                  ? "Você concluiu as 4 formações! Aguarde: o administrador vai liberar o seu certificado."
                  : `Certificado bloqueado: ${dados?.concluidas ?? 0} de ${dados?.total ?? 4} formações concluídas.`}
            </div>

            <div className="grid gap-3 lg:grid-cols-[13rem_minmax(0,1fr)]">
              <div className="flex items-center gap-3 rounded-2xl border border-black/5 bg-white p-4 shadow-sm">
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[#e3f3e8] text-[#1B6B3F]"><AwardIcon className="h-8 w-8" /></span>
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
                    <li key={f.nome} className={`flex items-start gap-3 rounded-2xl border p-3 shadow-sm ${ok ? "border-emerald-200 bg-white" : "border-black/10 bg-black/[0.02]"}`}>
                      <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${ok ? "bg-[#e3f3e8] text-[#1B6B3F]" : "bg-black/5 text-brand-dark/40"}`}><Icone className="h-6 w-6" /></span>
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center justify-between gap-2 font-bold text-brand-dark">{f.nome}{ok && <CheckIcon className="h-5 w-5 shrink-0 rounded-full bg-emerald-500 p-0.5 text-white" />}</p>
                        <p className={`text-sm font-bold ${ok ? "text-emerald-600" : "text-brand-dark/55"}`}>{ok ? "Concluída" : "Pendente"}</p>
                        <ul className="mt-1 space-y-0.5 text-xs text-brand-dark/70">
                          <li>{f.relatorio ? "✅" : "⬜"} Relatório de formação</li>
                          <li>{f.lista ? "✅" : "⬜"} Lista de presença</li>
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
                <div className="flex justify-end">
                  <button type="button" onClick={() => window.print()} className="rounded-lg bg-brand px-5 py-2.5 text-sm font-bold text-white hover:bg-brand-dark">
                    Baixar certificado (PDF)
                  </button>
                </div>
                <CertificadoView dados={dados ?? {}} />
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
