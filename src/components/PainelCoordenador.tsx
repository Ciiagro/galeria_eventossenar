"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { apiGet } from "@/lib/api";
import { TituloPagina } from "@/components/TituloPagina";
import { CalendarIcon, CheckIcon, ClipboardListIcon, FileTextIcon, MegaphoneIcon } from "@/components/icons";

type Prazo = { nome: string; abre?: string; fora_do_prazo?: boolean; prazo: string | null; situacao: "enviado" | "fechado" | "atrasado" | "vence_logo" | "em_dia"; dias: number | null; enviadas: number; total_escolas: number };
type Passo = {
  chave: string;
  titulo: string;
  detalhe: string;
  feito: boolean;
  urgencia: "ok" | "normal" | "atencao" | "urgente" | "espera";
  href?: string;
  botao?: string;
  Icone: (p: { className?: string }) => JSX.Element;
};

const br = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const rotuloDoc = (nome: string) => (nome.startsWith("Lista") ? "Lista de Presença" : nome.startsWith("Portfólio") ? "Portfólio" : "Relatório");

const COR = {
  ok: { fundo: "#E6F5EC", borda: "#BFE3CC", texto: "#17613B", icone: "#2F9E62" },
  normal: { fundo: "#FFFFFF", borda: "#D9E3DC", texto: "#1B3B2A", icone: "#2678C4" },
  atencao: { fundo: "#FFF7DD", borda: "#F2D98A", texto: "#7A5200", icone: "#E0A800" },
  urgente: { fundo: "#FDE9E7", borda: "#F2B8B8", texto: "#9B1C1C", icone: "#D64545" },
  espera: { fundo: "#F4F5F4", borda: "#E1E4E1", texto: "#6B7280", icone: "#9AA3AB" },
} as const;

function ClockIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
      <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
    </svg>
  );
}

function tempo(d: number | null) {
  if (d === null) return "sem data final";
  if (d < 0) return `venceu há ${-d} dia${d === -1 ? "" : "s"}`;
  if (d === 0) return "vence hoje";
  return `faltam ${d} dia${d === 1 ? "" : "s"}`;
}

export function PainelCoordenador({ nome, municipioId }: { nome?: string | null; municipioId: number | string }) {
  const [passos, setPassos] = useState<Passo[] | null>(null);
  const [novos, setNovos] = useState(0);

  useEffect(() => {
    let ativo = true;
    (async () => {
      const [adesao, compromisso, prazos, avaliacao, coms] = await Promise.all([
        apiGet("/api/adesao").catch(() => null),
        apiGet("/api/compromisso").catch(() => null),
        apiGet(`/api/meus-prazos?municipio_id=${municipioId}`).catch(() => null),
        apiGet("/api/avaliacao").catch(() => null),
        apiGet("/api/comunicados/nao-lidos").catch(() => null),
      ]);
      if (!ativo) return;
      const lista: Passo[] = [];

      const st = adesao?.adesao?.status as string | undefined;
      if (st) {
        lista.push({
          chave: "adesao", titulo: "Ficha de adesão", Icone: ClipboardListIcon, href: "/adesao/ficha",
          feito: st === "aprovada",
          urgencia: st === "aprovada" ? "ok" : st === "enviada" ? "espera" : "atencao",
          detalhe: st === "aprovada" ? "Aprovada" : st === "enviada" ? "Enviada, em análise pela equipe" : "Ainda falta enviar",
          botao: st === "rascunho" ? "Abrir ficha" : undefined,
        });
      }

      if (compromisso && !compromisso.sem_edicao) {
        const ok = Boolean(compromisso.assinado);
        lista.push({
          chave: "compromisso", titulo: "Termo de compromisso", Icone: FileTextIcon, href: "/compromisso",
          feito: ok, urgencia: ok ? "ok" : "atencao",
          detalhe: ok ? `Assinado${compromisso.assinado_em ? ` em ${br(String(compromisso.assinado_em))}` : ""}` : "Falta assinar",
          botao: ok ? undefined : "Assinar agora",
        });
      }

      const docs: Prazo[] = Array.isArray(prazos?.documentos) ? prazos.documentos : Array.isArray(prazos) ? prazos : [];
      // envios que ainda não abriram: mostra só os da próxima formação a abrir, com a data de abertura e o prazo
      const fechados = docs.filter((d) => d.situacao === "fechado" && d.abre).sort((a, b) => String(a.abre).localeCompare(String(b.abre)));
      const proximaAbertura = fechados[0]?.abre ? String(fechados[0].abre).slice(0, 10) : null;
      for (const d of fechados.filter((x) => String(x.abre).slice(0, 10) === proximaAbertura)) {
        lista.push({
          chave: `futuro-${d.nome}`, titulo: d.nome.replace("Relatório de Formação", "Relatório da formação"), Icone: CalendarIcon,
          feito: false, urgencia: "espera",
          detalhe: `Abre em ${br(String(d.abre))}${d.prazo ? ` · enviar até ${br(d.prazo)}` : ""}`,
        });
      }
      for (const d of docs) {
        if (d.situacao === "fechado") continue;
        const feito = d.situacao === "enviado";
        const urg: Passo["urgencia"] = feito ? "ok" : d.situacao === "atrasado" || (d.dias !== null && d.dias <= 3) ? "urgente" : d.dias !== null && d.dias <= 10 ? "atencao" : "normal";
        lista.push({
          chave: `doc-${d.nome}`, titulo: d.nome.replace("Relatório de Formação", "Relatório da formação"), Icone: CalendarIcon,
          feito, urgencia: urg,
          detalhe: feito ? (d.fora_do_prazo ? "Enviado fora do prazo" : "Enviado no prazo") : `${d.prazo ? `até ${br(d.prazo)} · ` : ""}${tempo(d.dias)}${d.total_escolas > 0 ? ` · ${d.enviadas} de ${d.total_escolas} escolas` : ""}`,
          href: feito ? undefined : `/municipios/${municipioId}/novo-documento?doc=${encodeURIComponent(d.nome)}`,
          botao: feito ? undefined : d.situacao === "atrasado" ? "Enviar mesmo assim" : "Enviar agora",
        });
      }

      if (avaliacao) {
        const escolas: { respondida?: boolean }[] = avaliacao.escolas ?? [];
        const feitas = escolas.filter((e) => e.respondida).length;
        if (avaliacao.liberada) {
          const completo = escolas.length > 0 && feitas === escolas.length;
          lista.push({
            chave: "avaliacao", titulo: "Avaliação do projeto", Icone: CheckIcon, href: "/avaliacao",
            feito: completo, urgencia: completo ? "ok" : "atencao",
            detalhe: `${feitas} de ${escolas.length} escolas avaliadas`, botao: completo ? undefined : "Avaliar",
          });
        } else {
          lista.push({ chave: "avaliacao", titulo: "Avaliação do projeto", Icone: CheckIcon, feito: false, urgencia: "espera", detalhe: "Fica disponível depois das 4 formações" });
        }
      }

      setNovos(Number(coms?.nao_lidos ?? 0));
      setPassos([...lista.filter((p) => !p.chave.startsWith("futuro-")), ...lista.filter((p) => p.chave.startsWith("futuro-"))]);
    })();
    return () => { ativo = false; };
  }, [municipioId]);

  const contaveis = passos?.filter((p) => p.urgencia !== "espera" || p.feito) ?? [];
  const feitos = contaveis.filter((p) => p.feito).length;
  const total = contaveis.length;
  const pct = total ? Math.round((feitos / total) * 100) : 0;
  const proximo = passos?.filter((p) => !p.feito && p.href && p.botao).sort((a, b) => {
    const peso = { urgente: 0, atencao: 1, normal: 2, espera: 3, ok: 4 } as const;
    return peso[a.urgencia] - peso[b.urgencia];
  })[0];
  const primeiro = (nome ?? "").trim().split(" ")[0];

  return (
    <div className="p-3 sm:p-5">
      <div className="rounded-2xl border border-black/5 bg-white p-4 shadow-sm sm:p-5">
        <TituloPagina descricao="Veja o que já foi feito e o que ainda falta. Tudo em um só lugar.">
          {primeiro ? `Olá, ${primeiro}!` : "Seu painel"}
        </TituloPagina>

        {passos === null ? (
          <p className="mt-6 text-sm text-brand-dark/60">Carregando…</p>
        ) : (
          <>
            <div className="mt-5 rounded-2xl p-5 text-white shadow-md" style={{ background: "linear-gradient(135deg,#0f4a35,#2f9e62)" }}>
              <p className="text-xs font-semibold text-white/80">{proximo ? "Seu próximo passo" : "Tudo em dia"}</p>
              {proximo ? (
                <div className="mt-1 flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <p className="text-xl font-semibold leading-snug">{proximo.titulo}</p>
                    <p className="mt-0.5 text-sm text-white/90">{proximo.detalhe}</p>
                  </div>
                  <Link href={proximo.href!} className="inline-flex rounded-xl bg-white px-5 py-2.5 text-sm font-bold text-[#0f4a35] shadow hover:bg-white/90">{proximo.botao} →</Link>
                </div>
              ) : (
                <p className="mt-1 text-lg font-semibold">Você não tem nenhuma pendência agora. Obrigado pelo trabalho! 🎉</p>
              )}
            </div>

            <section className="mt-4 rounded-2xl border border-black/10 bg-white p-4 shadow-sm sm:p-5" aria-label="Acompanhamento das etapas">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="flex items-center gap-3 text-lg font-semibold text-brand-dark">
                  <span className="flex h-10 w-10 items-center justify-center rounded-lg border-2 border-[#0f4a35] text-[#0f4a35]"><ClipboardListIcon className="h-5 w-5" /></span>
                  Acompanhamento das etapas
                </h2>
                <span className="rounded-full bg-[#D7F0DF] px-3.5 py-1.5 text-sm font-semibold text-[#17613B]">{feitos} de {total} concluídas</span>
              </div>
              <div className="mt-4 h-3 overflow-hidden rounded-full bg-black/[0.08]"><div className="h-full rounded-full bg-[#1A9B52] transition-all" style={{ width: `${pct}%` }} /></div>

              <ul className="mt-2 divide-y divide-black/10">
                {passos.map((p) => {
                  const c = COR[p.urgencia];
                  const espera = p.urgencia === "espera" && !p.feito;
                  return (
                    <li key={p.chave} className="flex flex-wrap items-center gap-4 py-3.5">
                      {p.feito ? (
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#1A9B52] text-white"><CheckIcon className="h-6 w-6" /></span>
                      ) : espera ? (
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-2 border-dashed border-[#8A949B] text-[#6B7680]"><ClockIcon className="h-5 w-5" /></span>
                      ) : (
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white" style={{ background: c.icone }}><p.Icone className="h-5 w-5" /></span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-base font-semibold text-brand-dark">{p.titulo}</p>
                        <p className="text-sm font-medium" style={{ color: p.feito ? (p.detalhe.includes("fora do prazo") ? "#B42318" : "#17813F") : c.texto }}>{p.detalhe}</p>
                      </div>
                      {p.href && p.botao ? (
                        <Link href={p.href} className="rounded-lg px-4 py-2 text-sm font-bold text-white shadow-sm hover:brightness-95" style={{ background: p.urgencia === "urgente" ? "#B42318" : "#1E6B45" }}>{p.botao}</Link>
                      ) : p.href && p.feito ? (
                        <Link href={p.href} className="inline-flex items-center gap-1 text-sm font-semibold text-[#0f4a35]"><span className="underline">Ver</span><span aria-hidden>›</span></Link>
                      ) : espera ? (
                        <span className="rounded-full bg-[#E4E7EA] px-4 py-1.5 text-sm font-semibold text-[#44505A]">Aguardando</span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </section>

            {novos > 0 && (
              <Link href="/comunicados" className="mt-4 flex items-center gap-4 rounded-2xl border border-[#BFE3CC] bg-[#E3F4EA] px-5 py-4 hover:brightness-95">
                <MegaphoneIcon className="h-8 w-8 shrink-0 text-[#0f4a35]" />
                <span className="h-9 w-px bg-black/15" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-semibold text-brand-dark">Comunicado</span>
                  <span className="block text-sm text-brand-dark/80">Você tem {novos} comunicado{novos === 1 ? "" : "s"} novo{novos === 1 ? "" : "s"}.</span>
                </span>
                <span className="inline-flex items-center gap-1 text-sm font-semibold text-[#0f4a35]"><span className="underline">Ler agora</span><span aria-hidden>›</span></span>
              </Link>
            )}

            <p className="mt-5 text-sm text-brand-dark/70">
              Para enviar relatórios e ações, ver documentos já enviados e as escolas, use <Link href={`/municipios/${municipioId}`} className="font-semibold text-[#1E6B45] underline">Relatórios/Ações</Link>.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
