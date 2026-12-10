"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiGet } from "@/lib/api";
import { usePerfil } from "@/lib/usePerfil";

// Faixa de abertura do painel: cumprimenta e diz, numa frase, por onde começar o dia.
export function BoasVindas({ pendentes }: { pendentes: number }) {
  const { perfil } = usePerfil();
  const [termos, setTermos] = useState(0);
  const [pend, setPend] = useState<{ relatorios: number; acoes: number } | null>(null);
  useEffect(() => {
    let montado = true;
    apiGet("/api/admin/pendentes-validacao").then((r) => { if (montado && r && typeof r.relatorios === "number") setPend({ relatorios: r.relatorios, acoes: r.acoes ?? 0 }); }).catch(() => null);
    apiGet("/api/admin/adesoes")
      .then((r) => { if (montado && Array.isArray(r)) setTermos(r.filter((a: { status?: string }) => a.status === "enviada").length); })
      .catch(() => null);
    return () => { montado = false; };
  }, []);

  const hora = new Date().getHours();
  const saudacao = hora < 12 ? "Bom dia" : hora < 18 ? "Boa tarde" : "Boa noite";
  const primeiroNome = (perfil?.nome ?? "").trim().split(/\s+/)[0];
  const partes: string[] = [];
  const nRel = pend?.relatorios ?? 0;
  const nAcoes = pend?.acoes ?? 0;
  if (pend) {
    if (nRel > 0) partes.push(`${nRel} ${nRel === 1 ? "relatório" : "relatórios"}`);
    if (nAcoes > 0) partes.push(`${nAcoes} ${nAcoes === 1 ? "ação pedagógica" : "ações pedagógicas"}`);
  } else if (pendentes > 0) {
    partes.push(`${pendentes} ${pendentes === 1 ? "envio" : "envios"}`);
  }
  if (partes.length) partes[partes.length - 1] += " para validar";
  if (termos > 0) partes.push(`${termos} ${termos === 1 ? "termo de adesão para analisar" : "termos de adesão para analisar"}`);
  const resumo = partes.length || termos > 0 ? `Hoje há ${partes.join(" e ")}.` : "Tudo em dia por aqui. Nenhuma pendência para você agora.";
  const totalPend = pend ? nRel + nAcoes : pendentes;
  const destino = totalPend > 0 ? { href: pend && nRel === 0 && nAcoes > 0 ? "/admin/acoes-pedagogicas" : "/admin/pendencias", texto: "Validar agora" } : termos > 0 ? { href: "/admin/termo-adesao", texto: "Analisar termos" } : null;

  return (
    <section className="mb-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-gradient-to-r from-[#0A6B36] to-[#12A04A] px-6 py-5 text-white shadow-sm">
      <div className="min-w-0">
        <p className="text-xl font-extrabold sm:text-2xl">{saudacao}{primeiroNome ? `, ${primeiroNome}` : ""}!</p>
        <p className="mt-1 text-sm font-medium text-white/90 sm:text-base">{resumo}</p>
      </div>
      {destino && (
        <Link href={destino.href} className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-extrabold text-[#0A6B36] shadow-md transition hover:-translate-y-0.5 hover:bg-white/90">
          {destino.texto} <span aria-hidden>→</span>
        </Link>
      )}
    </section>
  );
}
