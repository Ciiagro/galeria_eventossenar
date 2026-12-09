"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { apiGet } from "@/lib/api";
import { TituloPagina } from "@/components/TituloPagina";
import { CalendarIcon, CheckIcon, ClipboardListIcon, FileTextIcon, MegaphoneIcon } from "@/components/icons";

type Prazo = { nome: string; abre?: string; prazo: string | null; situacao: "enviado" | "fechado" | "atrasado" | "vence_logo" | "em_dia"; dias: number | null; enviadas: number; total_escolas: number };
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

      const docs: Prazo[] = Array.isArray(prazos) ? prazos : [];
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
          detalhe: feito ? "Enviado" : `${d.prazo ? `até ${br(d.prazo)} · ` : ""}${tempo(d.dias)}${d.total_escolas > 0 ? ` · ${d.enviadas} de ${d.total_escolas} escolas` : ""}`,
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
            <div className="mt-5 grid gap-4 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
              <div className="rounded-2xl p-5 text-white shadow-md" style={{ background: "linear-gradient(135deg,#0f4a35,#2f9e62)" }}>
                <p className="text-xs font-semibold text-white/80">{proximo ? "Seu próximo passo" : "Tudo em dia"}</p>
                {proximo ? (
                  <>
                    <p className="mt-1 text-xl font-semibold leading-snug">{proximo.titulo}</p>
                    <p className="mt-0.5 text-sm text-white/90">{proximo.detalhe}</p>
                    <Link href={proximo.href!} className="mt-4 inline-flex rounded-xl bg-white px-5 py-2.5 text-sm font-bold text-[#0f4a35] shadow hover:bg-white/90">{proximo.botao} →</Link>
                  </>
                ) : (
                  <p className="mt-1 text-lg font-semibold">Você não tem nenhuma pendência agora. Obrigado pelo trabalho! 🎉</p>
                )}
              </div>
              <div className="flex flex-col justify-center rounded-2xl border border-black/10 bg-[#F6FAF7] p-5">
                <p className="text-xs font-semibold text-brand-dark/65">Seu progresso</p>
                <p className="mt-1 text-3xl font-semibold tabular-nums text-brand-dark">{feitos} <span className="text-lg font-medium text-brand-dark/60">de {total} etapas</span></p>
                <div className="mt-3 h-3 overflow-hidden rounded-full bg-black/[0.08]"><div className="h-full rounded-full bg-[#2F9E62]" style={{ width: `${pct}%` }} /></div>
              </div>
            </div>

            {novos > 0 && (
              <Link href="/comunicados" className="mt-4 flex items-center gap-3 rounded-xl border border-[#E7D3F2] bg-[#F7EEFB] px-4 py-3 text-sm font-semibold text-[#5B2E7A] hover:brightness-95">
                <MegaphoneIcon className="h-5 w-5" /> Você tem {novos} comunicado{novos === 1 ? "" : "s"} novo{novos === 1 ? "" : "s"}. <span className="ml-auto underline">Ler agora</span>
              </Link>
            )}

            <ul className="mt-4 space-y-2.5">
              {passos.map((p) => {
                const c = COR[p.urgencia];
                return (
                  <li key={p.chave} className="flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3" style={{ background: c.fundo, borderColor: c.borda }}>
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white" style={{ background: c.icone }}>
                      {p.feito ? <CheckIcon className="h-5 w-5" /> : <p.Icone className="h-5 w-5" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-brand-dark">{p.titulo}</p>
                      <p className="text-sm font-medium" style={{ color: c.texto }}>{p.detalhe}</p>
                    </div>
                    {p.href && p.botao && (
                      <Link href={p.href} className="rounded-lg px-4 py-2 text-sm font-bold text-white shadow-sm hover:brightness-95" style={{ background: p.urgencia === "urgente" ? "#B42318" : "#1E6B45" }}>{p.botao}</Link>
                    )}
                    {p.href && !p.botao && p.feito && (
                      <Link href={p.href} className="text-sm font-semibold text-[#1E6B45] underline">Ver</Link>
                    )}
                  </li>
                );
              })}
            </ul>

            <p className="mt-5 text-sm text-brand-dark/70">
              Para enviar relatórios e ações, ver documentos já enviados e as escolas, use <Link href={`/municipios/${municipioId}`} className="font-semibold text-[#1E6B45] underline">Relatórios/Ações</Link>.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
