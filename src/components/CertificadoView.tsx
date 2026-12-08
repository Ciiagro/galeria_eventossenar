"use client";

export type DadosCertificado = { nome?: string; municipio?: string | null; edicao?: string | null; carga_horaria?: number; data_conclusao?: string | null };

export function dataExtenso(iso?: string | null) {
  const d = iso ? new Date(`${iso}T12:00:00`) : new Date();
  return d.toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" });
}

// CSS de impressão: ao imprimir só o certificado aparece, em A4 paisagem (use "Salvar como PDF").
export const CSS_IMPRESSAO_CERTIFICADO = `@media print{@page{size:A4 landscape;margin:0}body *{visibility:hidden}#certificado-impressao,#certificado-impressao *{visibility:visible}#certificado-impressao{position:fixed;inset:0;width:100vw;height:100vh;border-radius:0!important;box-shadow:none!important}}`;

export function CertificadoView({ dados }: { dados: DadosCertificado }) {
  return (
        <div id="certificado-impressao" className="relative mx-auto aspect-[297/210] w-full max-w-5xl overflow-hidden rounded-xl border-[6px] border-double border-brand bg-white p-6 text-center shadow-md sm:p-10">
          <div className="flex h-full flex-col items-center justify-between">
            <div className="flex w-full items-center justify-between">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo-valores-hd.png" alt="Projeto Valores" className="h-14 w-auto sm:h-20" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo-sistema.png" alt="Sistema FAEC/SENAR" className="h-12 w-auto sm:h-16" />
            </div>
            <div>
              <h2 className="text-3xl font-extrabold uppercase tracking-widest text-brand-dark sm:text-5xl">Certificado</h2>
              <p className="mt-3 text-sm text-brand-dark/80 sm:text-lg">Certificamos que</p>
              <p className="mt-2 text-2xl font-bold text-brand sm:text-4xl">{dados?.nome}</p>
              <p className="mx-auto mt-4 max-w-3xl text-sm leading-relaxed text-brand-dark/85 sm:text-lg">
                coordenador(a) do município de <strong>{dados?.municipio}</strong>, concluiu as 4 formações do <strong>Projeto Valores</strong>
                {dados?.edicao ? <> — {dados.edicao}</> : null}, com carga horária total de <strong>{dados?.carga_horaria} horas</strong>.
              </p>
            </div>
            <p className="text-xs text-brand-dark/70 sm:text-base">Ceará, {dataExtenso(dados?.data_conclusao)}</p>
          </div>
        </div>
  );
}
