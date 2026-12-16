"use client";

import { Fragment, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { TituloPagina } from "@/components/TituloPagina";
import { usePerfil } from "@/lib/usePerfil";
import { apiGet } from "@/lib/api";
import { mascaraCpf } from "@/lib/mascaras";
import { CertificadoView, VersoCertificado } from "@/components/CertificadoView";

type Professor = { id: string; nome: string; cpf: string; escola: string; conferencia?: string };
type Dados = {
  professores: Professor[];
  formacoes: { formacao: number; data: string | null }[];
  presencas: { professor_id: string; formacao: number }[];
  validadas: number[];
  portfolio_validado: boolean;
};
// formacao 0 = certificado (as 4 formações)
type Documento = { professor: Professor; formacao: number; coord?: boolean };

const FORMACOES = [1, 2, 3, 4];
// ícones pequenos (traço) das linhas da tabela
const IC_USUARIO = "M12 12a4 4 0 100-8 4 4 0 000 8zM4 20c0-3.5 3.6-6 8-6s8 2.5 8 6";
const IC_ESCOLA = "M3 10l9-6 9 6M5 10v9h14v-9M9 19v-5h6v5";
const IC_CPF = "M3 6h18v12H3zM7 10h4M7 14h3M14 10h3M14 14h3";
const IcLinha = ({ d, className = "h-4 w-4" }: { d: string; className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const BOTAO = "rounded-lg bg-[#0B8F6A] px-3 py-1.5 text-xs font-bold text-white disabled:bg-black/10 disabled:text-brand-dark/50";
const dataBr = (d: string | null | undefined) => (d ? d.split("-").reverse().join("/") : "");

const IMPRESSAO = `
.folha-declaracao { display: none; }
@media print {
  @page { size: A4 landscape; margin: 0; }
  body > *:not(.folha-declaracao) { display: none !important; }
  html, body { background: #fff !important; }
  .folha-declaracao { break-after: page; page-break-after: always; display: flex; flex-direction: column; align-items: center; justify-content: space-between; box-sizing: border-box; height: 209mm; padding: 22mm 28mm; color: #14352a; text-align: center; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .folha-declaracao .logos { display: flex; gap: 20mm; align-items: center; }
  .folha-declaracao .logos img { height: 24mm; width: auto; }
  .folha-declaracao h1 { margin: 0; font-size: 26px; text-transform: uppercase; letter-spacing: 1px; }
  .folha-declaracao p { margin: 0; font-size: 16px; line-height: 1.8; }
  .folha-declaracao { border: 4mm solid #1a6128; position: relative; }
  .folha-declaracao::before { content: ""; position: absolute; inset: 0; border: 1.5mm solid #a8bfa2; pointer-events: none; }
  .folha-declaracao.folha-cert { border: 0; }
  .folha-declaracao.folha-cert::before { display: none; }
  .folha-declaracao.folha-cert { padding: 0 !important; display: block !important; height: 209mm !important; }
  .folha-cert > div { max-width: none !important; width: 297mm !important; height: 209mm !important; aspect-ratio: auto !important; box-shadow: none !important; }
  .folha-declaracao .assinatura { border-top: 1px solid #14352a; padding-top: 2mm; min-width: 90mm; font-size: 13px; }
}
`;

// Coordenador: emite a declaração de cada formação e o certificado dos professores.
// Declaração: ficha assinada (PDF) enviada e validada pelo Apoiador de Relatórios. Certificado: as 4 formações e o portfólio validado.
export default function DeclaracoesPage() {
  const { perfil, carregando } = usePerfil();
  const [dados, setDados] = useState<Dados | null>(null);
  const [erro, setErro] = useState("");
  const [documentos, setDocumentos] = useState<Documento[] | null>(null);
  const [busca, setBusca] = useState("");
  const setDocumento = (d: Documento) => setDocumentos([d]);
  const coordenador = perfil?.role === "municipio" && Boolean(perfil.municipio_id);

  useEffect(() => {
    if (!coordenador) return;
    apiGet("/api/frequencia").then(setDados).catch((e) => setErro(e instanceof Error ? e.message : "Não foi possível carregar."));
  }, [coordenador]);

  useEffect(() => {
    if (!documentos) return;
    const fim = () => setDocumentos(null);
    window.addEventListener("afterprint", fim);
    const t = setTimeout(() => window.print(), 500); // tempo para os logos carregarem
    return () => { clearTimeout(t); window.removeEventListener("afterprint", fim); };
  }, [documentos]);

  const veio = (id: string, n: number) => Boolean(dados?.presencas.some((x) => x.professor_id === id && x.formacao === n));
  const liberada = (id: string, n: number) => veio(id, n) && Boolean(dados?.validadas?.includes(n));
  const motivo = (id: string, n: number) => (!veio(id, n) ? "Sem presença" : !dados?.validadas?.includes(n) ? "Aguardando validação" : "Liberada");
  const certificadoLiberado = (id: string) => Boolean(dados?.portfolio_validado) && FORMACOES.every((n) => liberada(id, n));
  // pesquisa por nome, CPF ou escola (sem acento e sem diferenciar maiúsculas)
  const norm = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const termo = norm(busca.trim());
  const termoCpf = busca.replace(/\D/g, "");
  const visiveis = (dados?.professores ?? []).filter((p) => !termo || norm(`${p.nome} ${p.escola}`).includes(termo) || (termoCpf.length > 0 && p.cpf.replace(/\D/g, "").includes(termoCpf)));
  const dataDa = (n: number) => dados?.formacoes.find((f) => f.formacao === n)?.data;
  const datasOrdenadas = FORMACOES.map((n) => dataDa(n)).filter((d): d is string => Boolean(d)).sort();
  const periodoFormacoes = datasOrdenadas.length ? `${dataBr(datasOrdenadas[0])} a ${dataBr(datasOrdenadas[datasOrdenadas.length - 1])}` : undefined;

  return (
    <div className="max-w-[112.5rem] p-4 sm:p-8">
      <style>{IMPRESSAO}</style>
      <div className="rounded-2xl border border-black/5 bg-white p-4 shadow-sm sm:p-5">
        <TituloPagina semEnfeite descricao="A declaração sai depois que o Apoiador de Relatórios valida a ficha assinada enviada em Relatórios; o certificado, depois das 4 formações e do portfólio validado.">Declaração e certificado</TituloPagina>
      </div>

      {carregando ? null : !coordenador ? (
        <p className="mt-4 text-sm text-brand-dark/75">Esta página é para o coordenador com município liberado.</p>
      ) : (
        <div className="mt-4 rounded-2xl border border-black/5 bg-white p-4 shadow-sm">
          {erro && <p role="alert" className="mb-3 rounded-lg bg-[#FDE8E8] px-4 py-2 text-sm font-semibold text-[#9B1C1C]">{erro}</p>}
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl bg-[#E6F5EC] p-3 text-sm">
            <span className="font-semibold text-brand-dark">Link para os professores (eles digitam o CPF):</span>
            <code className="break-all">{typeof window !== "undefined" ? `${window.location.origin}/declaracao` : "/declaracao"}</code>
            <button type="button" className={BOTAO} onClick={() => navigator.clipboard?.writeText(`${window.location.origin}/declaracao`)}>Copiar link</button>
          </div>
          <div className="mb-3 flex items-center gap-2 rounded-xl border border-black/10 bg-white px-3 py-2 sm:max-w-md">
            <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-brand-dark/50" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
            <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Pesquisar por nome, CPF ou escola" aria-label="Pesquisar professor" className="w-full bg-transparent text-sm outline-none" />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-black/10 text-xs uppercase text-brand-dark/60">
                <tr>
                  <th className="px-2 py-2">Professor</th>
                  {FORMACOES.map((n) => <th key={n} className="px-2 py-2 text-center">Declaração {n}ª
                    <button type="button" className="mt-1 block w-full rounded-md border border-[#0B8F6A] px-2 py-1 text-[0.65rem] font-bold normal-case text-[#0B8F6A] disabled:border-black/10 disabled:text-brand-dark/40"
                      disabled={!visiveis.some((p) => liberada(p.id, n))}
                      onClick={() => setDocumentos(visiveis.filter((p) => liberada(p.id, n)).map((p) => ({ professor: p, formacao: n })))}>
                      Emitir todas
                    </button>
                  </th>)}
                  <th className="px-2 py-2 text-center">Certificado
                    <button type="button" className="mt-1 block w-full rounded-md border border-[#0B8F6A] px-2 py-1 text-[0.65rem] font-bold normal-case text-[#0B8F6A] disabled:border-black/10 disabled:text-brand-dark/40"
                      disabled={!visiveis.some((p) => certificadoLiberado(p.id))}
                      onClick={() => setDocumentos(visiveis.filter((p) => certificadoLiberado(p.id)).map((p) => ({ professor: p, formacao: 0 })))}>
                      Emitir todos
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visiveis.length === 0 && <tr><td colSpan={6} className="p-4 text-center text-brand-dark/70">{dados ? (busca ? "Nenhum professor encontrado." : "Nenhum professor cadastrado.") : erro ? "" : "Carregando…"}</td></tr>}
                {visiveis.map((p) => (
                  <tr key={p.id} className="border-b border-black/5">
                    <td className="px-2 py-2.5">
                      <span className="flex items-center gap-2 font-semibold"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#E3F3EA] text-[#0E6B4E]"><IcLinha d={IC_USUARIO} /></span>{p.nome}</span>
                      <span className="mt-0.5 flex items-center gap-1.5 text-xs text-brand-dark/60"><IcLinha d={IC_ESCOLA} className="h-3.5 w-3.5 shrink-0 text-[#0E6B4E]" />{p.escola}</span>
                      <span className="flex items-center gap-1.5 text-xs text-brand-dark/60"><IcLinha d={IC_CPF} className="h-3.5 w-3.5 shrink-0 text-[#0E6B4E]" />CPF {mascaraCpf(p.cpf)}</span>
                    </td>
                    {FORMACOES.map((n) => (
                      <td key={n} className="px-2 py-2.5 text-center">
                        <button type="button" className={BOTAO} disabled={!liberada(p.id, n)} title={motivo(p.id, n)} onClick={() => setDocumento({ professor: p, formacao: n })}>Emitir</button>
                        {!liberada(p.id, n) && <span className="mt-1 block text-[0.65rem] text-brand-dark/55">{motivo(p.id, n)}</span>}
                      </td>
                    ))}
                    <td className="px-2 py-2.5 text-center">
                      <button type="button" className={BOTAO} disabled={!certificadoLiberado(p.id)} onClick={() => setDocumento({ professor: p, formacao: 0 })}>Emitir</button>
                      {!certificadoLiberado(p.id) && (
                        <span className="mt-1 block text-[0.65rem] text-brand-dark/55">
                          {!FORMACOES.every((n) => veio(p.id, n)) ? "Faltam presenças" : !FORMACOES.every((n) => liberada(p.id, n)) ? "Aguardando validação" : "Aguardando portfólio"}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {documentos && createPortal(
        <>
          {documentos.map((d) => d.formacao === 0 ? (
            <Fragment key={`${d.professor.id}-0`}>
              <div className="folha-declaracao folha-cert">
                <CertificadoView dados={{ nome: d.professor.nome, cpf: mascaraCpf(d.professor.cpf), municipio: perfil?.municipio_nome, carga_horaria: 32, periodo: periodoFormacoes, conferencia: d.coord ? null : d.professor.conferencia }} />
              </div>
              <div className="folha-declaracao folha-cert"><VersoCertificado /></div>
            </Fragment>
          ) : (
          <div className="folha-declaracao" key={`${d.professor.id}-${d.formacao}`}>
            <div className="logos">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo-valores-termo.png" alt="Projeto Valores" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo-senar-termo.png" alt="Senar" />
            </div>
            <h1>{d.formacao ? "Declaração de Participação" : "Certificado"}</h1>
            {d.coord ? (
              <p>
                Declaramos que <b>{d.professor.nome}</b>, coordenador(a) do Projeto Valores no município de {perfil?.municipio_nome}, realizou a <b>{d.formacao}ª Formação</b> do Projeto Valores com os professores, em {dataBr(dataDa(d.formacao))}.
              </p>
            ) : (
            <p>
              {d.formacao ? "Declaramos que " : "Certificamos que "}
              <b>{d.professor.nome}</b>, CPF {mascaraCpf(d.professor.cpf)}, da escola {d.professor.escola}, no município de {perfil?.municipio_nome}, participou{" "}
              {d.formacao
                ? <>da <b>{d.formacao}ª Formação</b> do Projeto Valores, realizada em {dataBr(dataDa(d.formacao))}.</>
                : <>das <b>4 formações</b> do Projeto Valores, realizadas em {FORMACOES.map((n) => dataBr(dataDa(n))).join(", ")}.</>}
            </p>
            )}
            <div className="assinatura">Coordenação do Projeto Valores</div>
          </div>
          ))}
        </>,
        document.body,
      )}
    </div>
  );
}
