"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiGet } from "@/lib/api";
import { usePerfil } from "@/lib/usePerfil";
import { MegaphoneIcon, FileTextIcon, ClipboardListIcon, AwardIcon, CalendarIcon } from "@/components/icons";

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
        <Link href={destino.href} className="inline-flex items-center gap-2 rounded-xl bg-[#FFC83D] px-5 py-2.5 text-sm font-extrabold text-[#4A3300] shadow-md transition hover:-translate-y-0.5 hover:bg-[#FFD35E]">
          {destino.texto} <span aria-hidden>→</span>
        </Link>
      )}
      <nav aria-label="Atalhos" className="grid basis-full grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {[
          { href: "/comunicados", t: "Novo comunicado", Icone: MegaphoneIcon },
          { href: "/admin/termo-adesao", t: "Termos de adesão", Icone: FileTextIcon },
          { href: "/admin/pendencias", t: "Relatórios", Icone: ClipboardListIcon },
          { href: "/admin/certificados", t: "Certificados", Icone: AwardIcon },
          { href: "/admin/entregas", t: "Entregas", Icone: CalendarIcon },
        ].map((l) => (
          <Link key={l.href} href={l.href} className="group flex items-center gap-3 rounded-xl bg-white/95 px-4 py-3 text-sm font-extrabold text-[#0A6B36] shadow-sm transition hover:-translate-y-0.5 hover:bg-white hover:shadow-md">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#E3F4EA] text-[#12A04A] transition group-hover:bg-[#12A04A] group-hover:text-white"><l.Icone className="h-5 w-5" /></span>
            {l.t}
          </Link>
        ))}
      </nav>
    </section>
  );
}
