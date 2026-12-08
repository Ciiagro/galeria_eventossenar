"use client";

import { useEffect, useState } from "react";
import { TituloPagina } from "@/components/TituloPagina";
import { usePerfil } from "@/lib/usePerfil";
import { apiGet } from "@/lib/api";
import { CheckIcon, LockIcon } from "@/components/icons";
import { CertificadoView, CSS_IMPRESSAO_CERTIFICADO } from "@/components/CertificadoView";

type Formacao = { nome: string; relatorio: boolean; lista: boolean };
type Certificado = {
  sem_edicao?: boolean; liberado?: boolean; formacoes_ok?: boolean; concluidas?: number; total?: number; formacoes?: Formacao[];
  carga_horaria?: number; nome?: string; municipio?: string | null; edicao?: string | null; data_conclusao?: string | null;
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

            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {(dados?.formacoes ?? []).map((f) => {
                const ok = f.relatorio && f.lista;
                return (
                  <li key={f.nome} className={`rounded-xl border p-4 ${ok ? "border-emerald-200 bg-emerald-50/60" : "border-black/10 bg-black/[0.02]"}`}>
                    <p className="font-bold text-brand-dark">{f.nome}</p>
                    <p className={`mt-1 text-xs font-semibold ${ok ? "text-emerald-700" : "text-brand-dark/60"}`}>{ok ? "Concluída" : "Pendente"}</p>
                    <ul className="mt-2 space-y-1 text-xs text-brand-dark/75">
                      <li>{f.relatorio ? "✅" : "⬜"} Relatório de formação</li>
                      <li>{f.lista ? "✅" : "⬜"} Lista de presença</li>
                    </ul>
                  </li>
                );
              })}
            </ul>
            {!liberado && <p className="text-xs text-brand-dark/60">Cada formação conta como concluída quando o relatório e a lista de presença estão enviados e aprovados. Envie em Relatórios/Ações.</p>}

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
