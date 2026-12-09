"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { apiGet } from "@/lib/api";
import { TituloPagina } from "@/components/TituloPagina";
import { CalendarIcon, CheckIcon, ClipboardListIcon, FileTextIcon, MegaphoneIcon } from "@/components/icons";

type Prazo = { nome: string; abre?: string; fora_do_prazo?: boolean; prazo: string | null; situacao: "enviado" | "fechado" | "atrasado" | "vence_logo" | "em_dia"; dias: number | null; enviadas: number; total_escolas: number };
type Estado = "feito" | "atrasado" | "urgente" | "atencao" | "normal" | "espera";
type Passo = {
  chave: string;
  grupo: string;
  titulo: string;
  detalhe: string;
  estado: Estado;
  foraDoPrazo?: boolean;
  href?: string;
  botao?: string;
  abreEm?: string;
  enviadas?: number;
  totalEscolas?: number;
};

const br = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const rotuloDoc = (nome: string) => (nome.startsWith("Lista") ? "Lista de Presença" : nome.startsWith("Portfólio") ? "Portfólio" : "Relatório da formação");
const formacaoDe = (nome: string) => (nome.includes(" - ") ? nome.split(" - ").slice(1).join(" - ") : nome);

const COR: Record<Estado, { icone: string; texto: string }> = {
  feito: { icone: "#1A9B52", texto: "#17813F" },
  atrasado: { icone: "#D64545", texto: "#B42318" },
  urgente: { icone: "#E0702B", texto: "#B4470F" },
  atencao: { icone: "#E0A800", texto: "#8A6100" },
  normal: { icone: "#2678C4", texto: "#44505A" },
  espera: { icone: "#9AA3AB", texto: "#5F6B75" },
};

function Icone({ nome, className }: { nome: "relogio" | "ampulheta" | "alerta"; className?: string }) {
  const p = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true, className };
  if (nome === "relogio") return <svg {...p}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;
  if (nome === "ampulheta") return <svg {...p}><path d="M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9" /></svg>;
  return <svg {...p}><circle cx="12" cy="12" r="9" /><path d="M12 7v6M12 16.5v.5" /></svg>;
}

function tempo(d: number | null) {
  if (d === null) return "sem data final";
  if (d < 0) return `venceu há ${-d} dia${d === -1 ? "" : "s"}`;
  if (d === 0) return "vence hoje";
  return `faltam ${d} dia${d === 1 ? "" : "s"}`;
}

function BolaEstado({ estado }: { estado: Estado }) {
  const c = COR[estado].icone;
  if (estado === "feito") return <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white" style={{ background: c }}><CheckIcon className="h-5 w-5" /></span>;
  if (estado === "atrasado") return <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white" style={{ background: c }}><Icone nome="alerta" className="h-5 w-5" /></span>;
  if (estado === "espera") return <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-dashed text-[#6B7680]" style={{ borderColor: c }}><Icone nome="ampulheta" className="h-4 w-4" /></span>;
  return <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white" style={{ background: c }}><Icone nome="relogio" className="h-5 w-5" /></span>;
}

function Linha({ p }: { p: Passo }) {
  const c = COR[p.estado];
  const tarde = p.estado === "feito" && p.foraDoPrazo;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
      <BolaEstado estado={p.estado} />
      <p className="min-w-[9rem] text-[0.95rem] font-semibold text-brand-dark sm:w-56 sm:shrink-0">{p.titulo}</p>
      <p className="min-w-0 flex-1 text-sm font-medium" style={{ color: tarde ? "#B42318" : c.texto }}>{p.detalhe}</p>
      {p.estado !== "feito" && (p.totalEscolas ?? 0) > 0 && (
        <span className="flex items-center gap-2 text-xs font-semibold text-brand-dark/75" title="Escolas que já enviaram">
          <span className="h-2 w-20 overflow-hidden rounded-full bg-black/10"><span className="block h-full rounded-full bg-[#1A9B52]" style={{ width: `${Math.round(((p.enviadas ?? 0) / (p.totalEscolas ?? 1)) * 100)}%` }} /></span>
          {p.enviadas ?? 0}/{p.totalEscolas} escolas
        </span>
      )}
      {p.estado === "feito" ? (
        p.href ? <Link href={p.href} className="inline-flex items-center gap-1 rounded-full bg-[#E6F5EC] px-3 py-1 text-xs font-bold text-[#17613B] hover:brightness-95"><CheckIcon className="h-3.5 w-3.5" />Concluído</Link>
          : <span className="inline-flex items-center gap-1 rounded-full bg-[#E6F5EC] px-3 py-1 text-xs font-bold text-[#17613B]"><CheckIcon className="h-3.5 w-3.5" />Concluído</span>
      ) : p.href && p.botao ? (
        <Link href={p.href} className="rounded-lg px-4 py-2 text-sm font-bold text-white shadow-sm hover:brightness-95" style={{ background: p.estado === "atrasado" ? "#E0702B" : "#0f4a35" }}>{p.botao}</Link>
      ) : p.estado === "espera" ? (
        <span className="rounded-full bg-[#E4E7EA] px-3.5 py-1 text-xs font-semibold text-[#44505A]">Aguardando</span>
      ) : null}
    </li>
  );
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
          chave: "adesao", grupo: "Documentação inicial", titulo: "Ficha de adesão", href: "/adesao/ficha",
          estado: st === "aprovada" ? "feito" : st === "enviada" ? "espera" : "atencao",
          detalhe: st === "aprovada" ? "Aprovada" : st === "enviada" ? "Enviada, em análise pela equipe" : "Ainda falta enviar",
          botao: st === "rascunho" ? "Abrir ficha" : undefined,
        });
      }
      if (compromisso && !compromisso.sem_edicao) {
        const ok = Boolean(compromisso.assinado);
        lista.push({
          chave: "compromisso", grupo: "Documentação inicial", titulo: "Termo de compromisso", href: "/compromisso",
          estado: ok ? "feito" : "atencao",
          detalhe: ok ? `Assinado${compromisso.assinado_em ? ` em ${br(String(compromisso.assinado_em))}` : ""}` : "Falta assinar",
          botao: ok ? undefined : "Assinar agora",
        });
      }

      const docs: Prazo[] = Array.isArray(prazos?.documentos) ? prazos.documentos : Array.isArray(prazos) ? prazos : [];
      for (const d of docs) {
        const ehPortfolio = d.nome.startsWith("Portfólio");
        const grupo = ehPortfolio ? "Portfólio final" : formacaoDe(d.nome);
        const titulo = ehPortfolio ? "Portfólio" : rotuloDoc(d.nome);
        const base = { chave: `doc-${d.nome}`, grupo, titulo, foraDoPrazo: d.fora_do_prazo };
        if (d.situacao === "enviado") {
          lista.push({ ...base, estado: "feito", detalhe: d.fora_do_prazo ? "Enviado fora do prazo" : "Enviado no prazo" });
        } else if (d.situacao === "fechado") {
          lista.push({ ...base, estado: "espera", abreEm: d.abre ? String(d.abre).slice(0, 10) : undefined, detalhe: `Abre em ${d.abre ? br(String(d.abre)) : "—"}${d.prazo ? ` · enviar até ${br(d.prazo)}` : ""}` });
        } else {
          const estado: Estado = d.situacao === "atrasado" ? "atrasado" : d.dias !== null && d.dias <= 3 ? "urgente" : d.dias !== null && d.dias <= 10 ? "atencao" : "normal";
          lista.push({
            ...base, estado,
            detalhe: `${d.prazo ? `Até ${br(d.prazo)} · ` : ""}${tempo(d.dias)}`,
            enviadas: d.enviadas, totalEscolas: d.total_escolas,
            href: `/municipios/${municipioId}/novo-documento?doc=${encodeURIComponent(d.nome)}`,
            botao: d.situacao === "atrasado" ? "Enviar com atraso" : "Enviar agora",
          });
        }
      }

      if (avaliacao) {
        const escolas: { respondida?: boolean }[] = avaliacao.escolas ?? [];
        const feitas = escolas.filter((e) => e.respondida).length;
        if (avaliacao.liberada) {
          const completo = escolas.length > 0 && feitas === escolas.length;
          lista.push({ chave: "avaliacao", grupo: "Avaliação", titulo: "Avaliação do projeto", href: "/avaliacao", estado: completo ? "feito" : "atencao", detalhe: `${feitas} de ${escolas.length} escolas avaliadas`, botao: completo ? undefined : "Avaliar" });
        } else {
          lista.push({ chave: "avaliacao", grupo: "Avaliação", titulo: "Avaliação do projeto", estado: "espera", detalhe: "Disponível após as 4 formações" });
        }
      }

      setNovos(Number(coms?.nao_lidos ?? 0));
      setPassos(lista);
    })();
    return () => { ativo = false; };
  }, [municipioId]);

  const lista = passos ?? [];
  const concluidas = lista.filter((p) => p.estado === "feito").length;
  const atrasadas = lista.filter((p) => p.estado === "atrasado").length;
  const emPrazo = lista.filter((p) => ["normal", "atencao", "urgente"].includes(p.estado)).length;
  const aguardando = lista.filter((p) => p.estado === "espera").length;
  const contaveis = lista.filter((p) => p.estado !== "espera" || false);
  const total = contaveis.length;
  const pct = total ? Math.round((concluidas / total) * 100) : 0;

  const peso: Record<Estado, number> = { atrasado: 0, urgente: 1, atencao: 2, normal: 3, espera: 4, feito: 5 };
  const proximo = lista.filter((p) => p.estado !== "feito" && p.href && p.botao).sort((a, b) => peso[a.estado] - peso[b.estado])[0];
  const primeiro = (nome ?? "").trim().split(" ")[0];

  // grupos na ordem em que aparecem
  const grupos: { nome: string; itens: Passo[] }[] = [];
  for (const p of lista) {
    let g = grupos.find((x) => x.nome === p.grupo);
    if (!g) { g = { nome: p.grupo, itens: [] }; grupos.push(g); }
    g.itens.push(p);
  }
  const etapas = grupos.map((g) => {
    const es = g.itens.map((i) => i.estado);
    const estado: Estado = es.includes("atrasado") ? "atrasado" : es.includes("urgente") ? "urgente" : es.includes("atencao") ? "atencao" : es.includes("normal") ? "normal" : es.includes("espera") ? "espera" : "feito";
    const abre = g.itens.find((i) => i.abreEm)?.abreEm;
    const sub = estado === "feito" ? "Concluída" : estado === "atrasado" ? "Atrasada" : estado === "espera" ? (abre ? `Abre ${br(abre).slice(0, 5)}` : "Aguardando") : "Em prazo";
    const rotulo = g.nome === "Documentação inicial" ? "Documentos iniciais" : g.nome;
    return { nome: g.nome, rotulo, estado, sub };
  });
  const iconeGrupo = (g: string) => (g === "Documentação inicial" ? <FileTextIcon className="h-5 w-5" /> : g === "Avaliação" ? <ClipboardListIcon className="h-5 w-5" /> : <CalendarIcon className="h-5 w-5" />);

  const quadros = [
    { n: concluidas, rot: "Concluídas", cor: "#1A9B52", fundo: "#E6F5EC", borda: "#BFE3CC", icone: <CheckIcon className="h-6 w-6" /> },
    { n: emPrazo, rot: "Em prazo", cor: "#E0A800", fundo: "#FFF7DD", borda: "#F2D98A", icone: <Icone nome="relogio" className="h-6 w-6" /> },
    { n: atrasadas, rot: atrasadas === 1 ? "Atrasada" : "Atrasadas", cor: "#D64545", fundo: "#FDE9E7", borda: "#F2B8B8", icone: <Icone nome="alerta" className="h-6 w-6" /> },
    { n: aguardando, rot: "Aguardando", cor: "#8A949B", fundo: "#F2F3F4", borda: "#DDE0E3", icone: <Icone nome="ampulheta" className="h-6 w-6" /> },
  ];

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
                    <p className="text-xl font-semibold leading-snug">{proximo.titulo}{proximo.grupo !== "Avaliação" && proximo.grupo !== "Documentação inicial" ? ` · ${proximo.grupo}` : ""}</p>
                    <p className="mt-0.5 text-sm text-white/90">{proximo.detalhe}</p>
                  </div>
                  <Link href={proximo.href!} className="inline-flex rounded-xl bg-white px-5 py-2.5 text-sm font-bold text-[#0f4a35] shadow hover:bg-white/90">{proximo.botao} →</Link>
                </div>
              ) : (
                <p className="mt-1 text-lg font-semibold">Você não tem nenhuma pendência agora. Obrigado pelo trabalho! 🎉</p>
              )}
            </div>

            <div className="mt-4 rounded-2xl border border-black/10 bg-white px-4 py-4 shadow-sm">
              <p className="mb-3 text-right text-xs font-semibold text-brand-dark/65">{concluidas} de {total} concluídas ({pct}%)</p>
              <ol className="flex items-start overflow-x-auto pb-1">
                {etapas.map((e, i) => (
                  <li key={e.nome} className="relative min-w-[5.5rem] flex-1">
                    {i < etapas.length - 1 && <span className="absolute left-1/2 top-[18px] h-[3px] w-full -translate-y-1/2 rounded-full" style={{ background: e.estado === "feito" ? "#1A9B52" : "#D5DADE" }} />}
                    <button type="button" onClick={() => document.getElementById(`grupo-${i}`)?.scrollIntoView({ behavior: "smooth", block: "start" })} className="relative flex w-full flex-col items-center gap-1.5 text-center hover:opacity-80">
                      <span className="rounded-full bg-white p-0.5"><BolaEstado estado={e.estado} /></span>
                      <span className="text-[0.8rem] font-semibold leading-tight text-brand-dark">{e.rotulo}</span>
                      <span className="text-[0.7rem] leading-tight" style={{ color: COR[e.estado].texto }}>{e.sub}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
              {quadros.map((q) => (
                <div key={q.rot} className="flex items-center gap-3 rounded-xl border px-4 py-3" style={{ background: q.fundo, borderColor: q.borda }}>
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white" style={{ background: q.cor }}>{q.icone}</span>
                  <div>
                    <p className="text-2xl font-semibold leading-none tabular-nums text-brand-dark">{q.n}</p>
                    <p className="mt-1 text-sm text-brand-dark/75">{q.rot}</p>
                  </div>
                </div>
              ))}
            </div>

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

            <div className="mt-4 space-y-3">
              {grupos.map((g, gi) => {
                const todosEsperando = g.itens.every((i) => i.estado === "espera");
                const abre = g.itens.find((i) => i.abreEm)?.abreEm;
                const cabeca = (
                  <span className="flex w-full items-center gap-2.5 text-base font-semibold text-[#0f4a35]">
                    {iconeGrupo(g.nome)}
                    {g.nome}
                    {todosEsperando && abre && <span className="ml-auto text-xs font-medium text-brand-dark/60">abre em {br(abre)}</span>}
                    {!todosEsperando && <span className="ml-auto text-xs font-medium text-brand-dark/60">{g.itens.filter((i) => i.estado === "feito").length} de {g.itens.length}</span>}
                  </span>
                );
                return (
                  <section key={g.nome} id={`grupo-${gi}`} className="scroll-mt-4 overflow-hidden rounded-xl border border-black/10 bg-white">
                    {todosEsperando && g.itens.length > 1 ? (
                      <details>
                        <summary className="cursor-pointer list-none bg-[#E9F6EE] px-4 py-2.5">{cabeca}</summary>
                        <ul className="divide-y divide-black/5">{g.itens.map((p) => <Linha key={p.chave} p={p} />)}</ul>
                      </details>
                    ) : (
                      <>
                        <div className="bg-[#E9F6EE] px-4 py-2.5">{cabeca}</div>
                        <ul className="divide-y divide-black/5">{g.itens.map((p) => <Linha key={p.chave} p={p} />)}</ul>
                      </>
                    )}
                  </section>
                );
              })}
            </div>

            <p className="mt-5 text-sm text-brand-dark/70">
              Para ver os documentos já enviados e as escolas, use <Link href={`/municipios/${municipioId}`} className="font-semibold text-[#1E6B45] underline">Relatórios/Ações</Link>.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
