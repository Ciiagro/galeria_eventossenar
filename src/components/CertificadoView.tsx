"use client";

export type DadosCertificado = { nome?: string; cpf?: string | null; periodo?: string | null; municipio?: string | null; edicao?: string | null; carga_horaria?: number; data_conclusao?: string | null; codigo?: string };

export function dataExtenso(iso?: string | null) {
  const d = iso ? new Date(`${iso}T12:00:00`) : new Date();
  return d.toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" });
}

// CSS de impressão: ao imprimir só o certificado aparece, em A4 paisagem (use "Salvar como PDF").
export const CSS_IMPRESSAO_CERTIFICADO = `@media print{@page{size:A4 landscape;margin:0}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}body *{visibility:hidden}#certificado-impressao,#certificado-impressao *{visibility:visible}#certificado-impressao{position:fixed;inset:0;width:100vw;height:100vh;max-width:none!important;border-radius:0!important;box-shadow:none!important;border:0!important}}`;

const TEXTO_PROJETO = "Projeto Valores: Formação Municipal dos Coordenadores e dos Professores";

// Certificado no modelo do SENAR (moldura verde, texto corrido e duas assinaturas).
// `idImpressao` só é usado no certificado do coordenador (a impressão dele esconde o resto da página).
export function CertificadoView({ dados, idImpressao = true }: { dados: DadosCertificado; idImpressao?: boolean }) {
  const cidade = dados.municipio || "";
  return (
    <div id={idImpressao ? "certificado-impressao" : undefined} className="relative mx-auto aspect-[297/210] w-full max-w-5xl overflow-hidden bg-white text-center shadow-md [container-type:inline-size]">
      <div className="h-full w-full border-[2.2cqw] border-solid border-[#1a6128]">
        <div className="h-full w-full border-[0.7cqw] border-solid border-[#a8bfa2]">
        <div className="relative flex h-full w-full flex-col items-center justify-between bg-white px-[6%] py-[3.5%] text-black">
          <div className="flex w-full items-start justify-start">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-valores-termo.png" alt="Projeto Valores" className="h-[9cqw] w-auto" />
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

// Verso do certificado (conteúdo da formação), como no modelo.
export function VersoCertificado({ carga = 32 }: { carga?: number }) {
  const conteudo = ["Fundamentos do Projeto;", "Importância da primeira infância;", "Valores humanos universais;", "Ações pedagógicas com base nos valores humanos universais;", "Gestão do Projeto-Portfólio;", "Quem é você? Ser humano é fruto de suas escolhas;", "Necessidades humanas / Dimensão humana;", "Educere e Educare;", "Professora na educação infantil Portfólio."];
  const celula = "border border-black px-[1.4cqw] py-[1cqw]";
  return (
    <div className="relative mx-auto aspect-[297/210] w-full max-w-5xl bg-white p-[1.5%] font-serif text-[1.5cqw] text-black [container-type:inline-size]">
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
      <table className="w-full border-collapse border-t-0 text-center">
        <tbody>
          <tr>
            <td className={`${celula} w-[20%]`}><b>N° Registro</b></td>
            <td className={`${celula} w-[18%]`}><b>N° Livro</b></td>
            <td className={`${celula} w-[17%]`}><b>N° Página</b></td>
            <td className={celula}><b>Nome do responsável pelo registro</b><br />João Victor Cavalcanti Luna</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
