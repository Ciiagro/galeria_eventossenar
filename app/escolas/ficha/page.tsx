"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiGet, Escola } from "@/lib/api";
import { usePerfil } from "@/lib/usePerfil";
import { FotoCoordenador } from "@/components/FotoCoordenador";

// Ficha de apresentação do(a) coordenador(a), com foto, para levar às escolas (imprimir em A4).
export default function FichaApresentacaoPage() {
  const { perfil, carregando } = usePerfil();
  const [dados, setDados] = useState<{ nome?: string | null; email?: string | null; cpf?: string | null; telefone1?: string | null; telefone2?: string | null } | null>(null);
  const [escolas, setEscolas] = useState<Escola[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    apiGet("/api/meus-dados").then(setDados).catch(() => null);
  }, []);

  useEffect(() => {
    if (carregando || !perfil?.municipio_id) return;
    apiGet(`/api/escolas?participantes=1&municipio_id=${perfil.municipio_id}`)
      .then((l: Escola[]) => setEscolas([...l].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))))
      .catch((e) => setErro(e.message));
  }, [carregando, perfil?.municipio_id]);

  const nome = dados?.nome ?? perfil?.nome ?? "";
  const funcao = "Coordenador(a) Geral por Município";
  const municipio = perfil?.municipio_nome ?? "";
  const email = dados?.email ?? perfil?.email ?? "";
  const telefones = [dados?.telefone1, dados?.telefone2].filter(Boolean).join("  ·  ");
  const cpfDigitos = (dados?.cpf ?? "").replace(/\D/g, "");
  const cpf = cpfDigitos.length === 11 ? cpfDigitos.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4") : dados?.cpf ?? "";
  const hoje = new Date().toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" });
  const total = escolas?.length ?? 0;

  return (
    <div className="min-h-screen bg-[#EEF1EF] p-4 print:bg-white print:p-0">
      <style>{"@page { size: A4; margin: 12mm; } @media print { aside, nav, .nao-imprimir { display: none !important; } body { background: #fff !important; } }"}</style>
      <div className="nao-imprimir mx-auto mb-4 flex max-w-[210mm] flex-wrap items-center justify-between gap-3">
        <Link href="/escolas" className="text-sm font-semibold text-brand-light underline">← Voltar para Escolas</Link>
        <p className="text-sm text-brand-dark/80">Na janela de impressão, escolha <b>Salvar como PDF</b> ou a sua impressora.</p>
        <button type="button" onClick={() => window.print()} className="rounded-xl bg-[#2F9E62] px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:brightness-110">
          Imprimir / Salvar PDF
        </button>
      </div>

      <article className="mx-auto max-w-[210mm] bg-white p-[12mm] text-[#1D3B2F] shadow-md print:max-w-none print:p-0 print:shadow-none">
        <header className="flex items-center justify-between gap-4 border-b-4 border-[#2F9E62] pb-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-sistema-colorida.png" alt="Sistema FAEC / SENAR Ceará" className="h-14 w-auto" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-valores-hd.png" alt="Projeto Valores" className="h-14 w-auto" />
        </header>

        <h1 className="mt-5 text-center text-xl font-extrabold uppercase tracking-wide">Apresentação de Coordenador(a)</h1>
        <p className="mt-1 text-center text-sm text-[#1D3B2F]/80">Projeto Valores{perfil ? ` · Edição ${new Date().getFullYear()}` : ""}</p>

        <section className="mt-5 flex items-center gap-5 rounded-2xl border border-black/10 bg-[#F6F9F7] p-4">
          <FotoCoordenador propria nome={nome} tamanho={112} />
          <div className="min-w-0">
            <p className="text-2xl font-extrabold leading-tight">{nome || "Coordenador(a)"}</p>
            <p className="mt-1 inline-block rounded-full bg-[#E3F4EA] px-3 py-0.5 text-sm font-bold text-[#17613B]">{funcao}{municipio ? ` — ${municipio}` : ""}</p>
            <dl className="mt-2 space-y-0.5 text-sm">
              {cpf && <div><dt className="inline font-semibold">CPF: </dt><dd className="inline">{cpf}</dd></div>}
              {email && <div><dt className="inline font-semibold">E-mail: </dt><dd className="inline">{email}</dd></div>}
              {telefones && <div><dt className="inline font-semibold">Telefone: </dt><dd className="inline">{telefones}</dd></div>}
            </dl>
          </div>
        </section>

        <p className="mt-5 text-justify text-[0.9375rem] leading-relaxed">
          Apresentamos <b>{nome}</b>, {funcao} do Projeto Valores{municipio ? ` no município de ${municipio}` : ""}, do Sistema FAEC/SENAR Ceará. Esta pessoa está autorizada a visitar
          {total === 1 ? " a escola relacionada" : " as escolas relacionadas"} abaixo, acompanhando as ações do projeto e registrando as atividades realizadas.
          Pedimos a colaboração da direção e da equipe escolar.
        </p>

        <h2 className="mt-5 text-base font-extrabold">
          Escolas de atuação <span className="font-semibold text-[#1D3B2F]/70">({total} {total === 1 ? "escola" : "escolas"})</span>
        </h2>
        {erro && <p className="mt-2 text-sm text-red-700">{erro}</p>}
        {!escolas && !erro && <p className="mt-2 text-sm">Carregando...</p>}
        {escolas && (
          <section className="mt-3 rounded-xl border border-black/10 p-3">
            {municipio && <h3 className="mb-1.5 text-sm font-extrabold uppercase tracking-wide text-[#0F4C85]">{municipio}</h3>}
            {escolas.length === 0 ? (
              <p className="text-sm text-[#1D3B2F]/70">Nenhuma escola do programa neste município.</p>
            ) : (
              <ol className="columns-2 gap-6 text-[0.8125rem] leading-snug">
                {escolas.map((e, i) => (
                  <li key={e.id} className="mb-0.5 break-inside-avoid"><span className="mr-1 font-semibold text-[#1D3B2F]/60">{i + 1}.</span>{e.nome}</li>
                ))}
              </ol>
            )}
          </section>
        )}

        <footer className="mt-10 grid grid-cols-2 gap-10 text-center text-xs">
          <div><div className="border-t border-black/50 pt-1">Coordenação do Projeto Valores</div></div>
          <div><div className="border-t border-black/50 pt-1">{nome}</div></div>
        </footer>
        <p className="mt-4 text-center text-[0.6875rem] text-[#1D3B2F]/60">Emitido em {hoje}</p>
      </article>
    </div>
  );
}
