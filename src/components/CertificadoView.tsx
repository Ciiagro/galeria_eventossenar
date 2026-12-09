"use client";

export type DadosCertificado = { nome?: string; municipio?: string | null; edicao?: string | null; carga_horaria?: number; data_conclusao?: string | null; codigo?: string };

export function dataExtenso(iso?: string | null) {
  const d = iso ? new Date(`${iso}T12:00:00`) : new Date();
  return d.toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" });
}

// CSS de impressão: ao imprimir só o certificado aparece, em A4 paisagem (use "Salvar como PDF").
export const CSS_IMPRESSAO_CERTIFICADO = `@media print{@page{size:A4 landscape;margin:0}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}body *{visibility:hidden}#certificado-impressao,#certificado-impressao *{visibility:visible}#certificado-impressao{position:fixed;inset:0;width:100vw;height:100vh;max-width:none!important;border-radius:0!important;box-shadow:none!important;border:0!important}}`;

// Canto decorativo (faixa verde com friso dourado). No canto de baixo ele é girado.
function Canto({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 70" aria-hidden="true" className={`pointer-events-none absolute h-[38%] w-auto ${className}`}>
      <defs>
        <linearGradient id="cert-verde" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#1f6b3a" /><stop offset="1" stopColor="#3aa35c" /></linearGradient>
        <linearGradient id="cert-ouro" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#c9a227" /><stop offset="0.5" stopColor="#f1d775" /><stop offset="1" stopColor="#b8901c" /></linearGradient>
      </defs>
      <path d="M0 0 H62 C38 8 14 28 0 62 Z" fill="url(#cert-verde)" />
      <path d="M68 0 C42 9 16 30 0 68 L0 62 C14 28 38 8 62 0 Z" fill="url(#cert-ouro)" />
      <path d="M74 0 C46 11 19 34 0 76" fill="none" stroke="#d9b44a" strokeWidth="0.6" />
    </svg>
  );
}

export function CertificadoView({ dados }: { dados: DadosCertificado }) {
  return (
    <div id="certificado-impressao" className="relative mx-auto aspect-[297/210] w-full max-w-5xl overflow-hidden rounded-xl border border-black/10 bg-white text-center shadow-md [container-type:inline-size]">
      <Canto className="left-0 top-0" />
      <Canto className="bottom-0 right-0 rotate-180" />

      <div className="relative flex h-full flex-col items-center justify-between px-[7%] py-[4%]">
        {/* topo: logos e selo */}
        <div className="relative flex w-full items-center justify-between">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-valores-hd.png" alt="Projeto Valores" className="h-[8cqw] w-auto" />
          <span className="absolute left-1/2 top-0 flex -translate-x-1/2 items-center gap-[0.6cqw] rounded-full bg-[#1f7a3f] px-[1.8cqw] py-[0.6cqw] text-[1.3cqw] font-bold uppercase tracking-wide text-white">
            <svg viewBox="0 0 24 24" className="h-[1.6cqw] w-[1.6cqw]" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7" /></svg>
            Documento oficial
          </span>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-senar-termo.png" alt="SENAR" className="h-[6.5cqw] w-auto" />
        </div>

        {/* miolo */}
        <div className="w-full">
          <div className="flex items-center justify-center gap-[2.5cqw]">
            <span className="h-px w-[16cqw] bg-gradient-to-r from-transparent to-[#c9a227]" />
            <h2 className="text-[6cqw] font-extrabold uppercase leading-none tracking-[0.12em] text-[#12331f]">Certificado</h2>
            <span className="h-px w-[16cqw] bg-gradient-to-l from-transparent to-[#c9a227]" />
          </div>
          <p className="mt-[1.6cqw] text-[1.9cqw] text-[#12331f]/80">Certificamos que</p>
          <p className="mt-[0.6cqw] text-[4.2cqw] font-extrabold leading-tight text-[#12331f]">{dados.nome}</p>
          <span className="mx-auto mt-[0.6cqw] block h-px w-[60%] bg-gradient-to-r from-transparent via-[#c9a227] to-transparent" />
          <p className="mx-auto mt-[1.6cqw] max-w-[78%] text-[2.1cqw] leading-snug text-[#12331f]/90">
            coordenador(a) do município de <strong>{dados.municipio}</strong>, concluiu as 4 formações do <strong className="text-[#12331f]">Projeto Valores</strong>
            {dados.edicao ? <> — {dados.edicao}</> : null}, com carga horária total de <strong>{dados.carga_horaria} horas</strong>.
          </p>
        </div>

        {/* rodapé: código, assinatura e data */}
        <div className="grid w-full grid-cols-3 items-end">
          <div className="text-left">
            <p className="text-[1.1cqw] text-[#12331f]/70">Código de validação:</p>
            <p className="text-[1.5cqw] font-bold tracking-wide text-[#12331f]">{dados.codigo}</p>
          </div>
          <div className="text-center">
            <span className="mx-auto block h-px w-[90%] bg-[#12331f]/60" />
            <p className="mt-[0.5cqw] text-[1.5cqw] font-semibold text-[#12331f]">Superintendência do SENAR Ceará</p>
          </div>
          <p className="pb-[0.2cqw] text-right text-[1.4cqw] text-[#12331f]/80">Fortaleza-CE, {dataExtenso(dados.data_conclusao)}</p>
        </div>
      </div>
    </div>
  );
}
