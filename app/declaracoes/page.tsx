"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { TituloPagina } from "@/components/TituloPagina";
import { usePerfil } from "@/lib/usePerfil";
import { apiGet } from "@/lib/api";
import { mascaraCpf } from "@/lib/mascaras";

type Professor = { id: string; nome: string; cpf: string; escola: string };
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
  const minha = (n: number) => setDocumento({ professor: { id: "coord", nome: perfil?.nome || "Coordenador(a)", cpf: "", escola: "" }, formacao: n, coord: true });
  const dataDa = (n: number) => dados?.formacoes.find((f) => f.formacao === n)?.data;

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
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-black/10 p-3 text-sm">
            <span className="font-semibold text-brand-dark">Minhas declarações (coordenador):</span>
            {FORMACOES.map((n) => (
              <button key={n} type="button" className={BOTAO} disabled={!dados?.validadas?.includes(n)} title={dados?.validadas?.includes(n) ? "Liberada" : "Aguardando validação da ficha"} onClick={() => minha(n)}>
                {n}ª Formação{!dados?.validadas?.includes(n) ? " · aguardando" : ""}
              </button>
            ))}
          </div>
          <p className="mb-3 text-sm text-brand-dark/75">
            Seu certificado de coordenador fica em <Link href="/certificado" className="font-semibold text-[#0B8F6A] underline">Certificado</Link>.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-black/10 text-xs uppercase text-brand-dark/60">
                <tr>
                  <th className="px-2 py-2">Professor</th>
                  {FORMACOES.map((n) => <th key={n} className="px-2 py-2 text-center">Declaração {n}ª
                    <button type="button" className="mt-1 block w-full rounded-md border border-[#0B8F6A] px-2 py-1 text-[0.65rem] font-bold normal-case text-[#0B8F6A] disabled:border-black/10 disabled:text-brand-dark/40"
                      disabled={!dados?.professores.some((p) => liberada(p.id, n))}
                      onClick={() => setDocumentos((dados?.professores ?? []).filter((p) => liberada(p.id, n)).map((p) => ({ professor: p, formacao: n })))}>
                      Emitir todas
                    </button>
                  </th>)}
                  <th className="px-2 py-2 text-center">Certificado
                    <button type="button" className="mt-1 block w-full rounded-md border border-[#0B8F6A] px-2 py-1 text-[0.65rem] font-bold normal-case text-[#0B8F6A] disabled:border-black/10 disabled:text-brand-dark/40"
                      disabled={!dados?.professores.some((p) => certificadoLiberado(p.id))}
                      onClick={() => setDocumentos((dados?.professores ?? []).filter((p) => certificadoLiberado(p.id)).map((p) => ({ professor: p, formacao: 0 })))}>
                      Emitir todos
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>
                {(dados?.professores.length ?? 0) === 0 && <tr><td colSpan={6} className="p-4 text-center text-brand-dark/70">{dados ? "Nenhum professor cadastrado." : erro ? "" : "Carregando…"}</td></tr>}
                {dados?.professores.map((p) => (
                  <tr key={p.id} className="border-b border-black/5">
                    <td className="px-2 py-2.5"><span className="block font-semibold">{p.nome}</span><span className="block text-xs text-brand-dark/60">{p.escola}</span><span className="text-xs text-brand-dark/60">CPF {mascaraCpf(p.cpf)}</span></td>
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
          {documentos.map((d) => (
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
