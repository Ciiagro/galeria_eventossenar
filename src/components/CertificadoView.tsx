"use client";

import { createPortal } from "react-dom";
import qrcode from "qrcode-generator";

export type DadosCertificado = { nome?: string; cpf?: string | null; periodo?: string | null; municipio?: string | null; edicao?: string | null; carga_horaria?: number; data_conclusao?: string | null; codigo?: string; conferencia?: string | null };

// QR Code que abre a página de conferência do certificado
function QrConferencia({ codigo }: { codigo: string }) {
  if (typeof window === "undefined") return null;
  const qr = qrcode(0, "M");
  qr.addData(`${window.location.origin}/conferir?c=${encodeURIComponent(codigo)}`);
  qr.make();
  return (
    <div className="absolute right-[4%] top-[4%] w-[10cqw] text-center">
      <div dangerouslySetInnerHTML={{ __html: qr.createSvgTag({ scalable: true, margin: 0 }) }} />
      <p className="mt-[0.3cqw] font-sans text-[0.95cqw] leading-tight text-black/60">Confira a autenticidade</p>
    </div>
  );
}

export function dataExtenso(iso?: string | null) {
  const d = iso ? new Date(`${iso}T12:00:00`) : new Date();
  return d.toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" });
}

// CSS de impressão: imprime só o certificado (frente e verso), em A4 paisagem (use "Salvar como PDF").
export const CSS_IMPRESSAO_CERTIFICADO = `#certificado-impressao{display:none}@media print{@page{size:A4 landscape;margin:0}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}body>#certificado-impressao{display:block}body:has(>#certificado-impressao)>*:not(#certificado-impressao){display:none!important}html,body{background:#fff!important}#certificado-impressao .folha-pdf{width:297mm;height:209mm;overflow:hidden;break-after:page}#certificado-impressao .folha-pdf:last-child{break-after:auto}#certificado-impressao .folha-pdf>div{max-width:none!important;width:297mm!important;height:209mm!important;aspect-ratio:auto!important;box-shadow:none!important}}`;

const TEXTO_PROJETO = "Projeto Valores: Formação Municipal dos Coordenadores e dos Professores";

// Certificado no modelo do SENAR (moldura verde, texto corrido e duas assinaturas).
export function CertificadoView({ dados }: { dados: DadosCertificado }) {
  const cidade = dados.municipio || "";
  return (
    <div className="relative mx-auto aspect-[297/210] w-full max-w-5xl overflow-hidden bg-white text-center shadow-md [container-type:inline-size]">
      <div className="h-full w-full border-[2.2cqw] border-solid border-[#1a6128]">
        <div className="h-full w-full border-[0.7cqw] border-solid border-[#a8bfa2]">
        <div className="relative flex h-full w-full flex-col items-center justify-between bg-white px-[6%] py-[3.5%] text-black">
          {dados.conferencia && <QrConferencia codigo={dados.conferencia} />}
          <div className="flex w-full items-start justify-start">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-senar-termo.png" alt="SENAR" className="h-[8cqw] w-auto" />
          </div>

          <div className="w-full">
            <h2 className="text-[3.2cqw] font-bold uppercase leading-none">Certificado</h2>
            <p className="mx-auto mt-[4cqw] max-w-[92%] font-serif text-[1.85cqw] leading-[1.45]">
              O Serviço Nacional de Aprendizagem Rural - SENAR confere o certificado ao (a) Sr.(a) <strong>{dados.nome?.toUpperCase()}</strong>
              {dados.cpf ? <>, CPF <strong>{dados.cpf}</strong></> : null}, por sua participação no(a) <strong>{TEXTO_PROJETO}</strong>
              {cidade ? <>, realizado(a) em <strong>{cidade}</strong></> : null}
              {dados.periodo ? <>, no período de <strong>{dados.periodo}</strong></> : null}, com carga horária de <strong>{dados.carga_horaria ?? 32} horas</strong>.
            </p>
            <p className="mt-[4cqw] font-serif text-[1.85cqw]">{cidade ? `${cidade}, ` : ""}{dataExtenso(dados.data_conclusao)}</p>
          </div>

          <div className="w-full">
            <div className="grid w-full grid-cols-[1fr_1.6fr] items-end gap-[6cqw] px-[2%]">
              {["superintendente", "presidente"].map((k) => (
                <div key={k} className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/assinatura-${k}.png`} alt="" className={`absolute bottom-[1.2cqw] left-1/2 w-auto -translate-x-1/2 ${k === "presidente" ? "h-[5.5cqw]" : "h-[6.5cqw]"}`} />
                  <span className="block h-px w-full bg-black" />
                  <p className="mt-[0.4cqw] font-serif text-[1.35cqw] leading-tight">{k === "superintendente" ? "Superintendente" : "Presidente do Conselho Administrativo"}<br />{k === "superintendente" ? "Sérgio Oliveira da Silva" : "José Amilcar de Araújo Silveira"}</p>
                </div>
              ))}
            </div>
            {dados.codigo && <p className="mt-[2cqw] font-sans text-[0.95cqw] text-black/45">Código de validação: {dados.codigo}</p>}
          </div>
        </div>
        </div>
      </div>
    </div>
  );
}

// Cópia só para impressão: frente e verso, direto no <body>.
export function ImpressaoCertificado({ dados }: { dados: DadosCertificado }) {
  return createPortal(
    <div id="certificado-impressao">
      <div className="folha-pdf"><CertificadoView dados={dados} /></div>
      <div className="folha-pdf"><VersoCertificado carga={dados.carga_horaria ?? 32} /></div>
    </div>,
    document.body,
  );
}

// Verso do certificado (conteúdo da formação), como no modelo.
export function VersoCertificado({ carga = 32 }: { carga?: number }) {
  const conteudo = ["Fundamentos do Projeto;", "Importância da primeira infância;", "Valores humanos universais;", "Ações pedagógicas com base nos valores humanos universais;", "Gestão do Projeto-Portfólio;", "Quem é você? Ser humano é fruto de suas escolhas;", "Necessidades humanas / Dimensão humana;", "Educere e Educare;", "Professora na educação infantil Portfólio."];
  const celula = "border border-black px-[1.4cqw] py-[1cqw]";
  // O tamanho do texto fica no div de dentro: no próprio "container" o cqw seguiria a largura da tela (letra gigante).
  return (
    <div className="relative mx-auto aspect-[297/210] w-full max-w-5xl overflow-hidden bg-white [container-type:inline-size]">
      <div className="p-[1.5cqw] font-serif text-[1.5cqw] text-black">
        <table className="w-full border-collapse text-left">
          <tbody>
            <tr><td colSpan={3} className={celula}><b>COLABORADORES:</b> FAEC/SENAR/SINRURAL</td></tr>
            <tr><td colSpan={3} className={celula}><b>TIPO DE PROGRAMAÇÃO:</b> TREINAMENTO</td></tr>
            <tr><td className={`${celula} font-bold`}>Conteúdo</td><td className={`${celula} w-[18%] text-center font-bold`}>Carga Horária</td><td className={`${celula} w-[28%] text-center font-bold`}>Instrutores</td></tr>
            <tr>
              <td className={`${celula} h-[34cqw] align-top`}>{conteudo.map((c) => <div key={c}>{c}</div>)}</td>
              <td className={`${celula} text-center align-top`}>{carga}</td>
              <td className={`${celula} align-top`}>Maria Zilma da Silva Teófilo</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
