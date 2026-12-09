"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiGet } from "@/lib/api";
import { CalendarIcon, CheckIcon } from "@/components/icons";

type Linha = { nome: string; abre: string; prazo: string | null; situacao: "enviado" | "fechado" | "atrasado" | "vence_logo" | "em_dia"; dias: number | null; enviadas: number; total_escolas: number; fora_do_prazo?: boolean };

const br = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

const ESTILO: Record<Linha["situacao"], { texto: string; pill: string; borda: string; barra: string }> = {
  enviado: { texto: "Enviado", pill: "bg-[#DDF3E4] text-[#17613B]", borda: "border-[#BFE3CC]", barra: "bg-[#2F9E62]" },
  em_dia: { texto: "Em dia", pill: "bg-[#E2EFFB] text-[#0F4C85]", borda: "border-[#C9DDF1]", barra: "bg-[#2678C4]" },
  vence_logo: { texto: "Vence em breve", pill: "bg-[#FFF1CC] text-[#7A5200]", borda: "border-[#F2D98A]", barra: "bg-[#E0A800]" },
  atrasado: { texto: "Atrasado", pill: "bg-[#FDE2E2] text-[#9B1C1C]", borda: "border-[#F2B8B8]", barra: "bg-[#D64545]" },
  fechado: { texto: "Ainda não abriu", pill: "bg-black/[0.06] text-brand-dark/70", borda: "border-black/10", barra: "bg-black/20" },
};

const rotuloDoc = (nome: string) => (nome.startsWith("Lista") ? "Lista de Presença" : nome.startsWith("Portfólio") ? "Portfólio" : "Relatório");
const formacaoDe = (nome: string) => (nome.includes(" - ") ? nome.split(" - ").slice(1).join(" - ") : nome);

function CartaoDoc({ l, municipioId }: { l: Linha; municipioId: string }) {
  const e = ESTILO[l.situacao];
  const tarde = l.situacao === "enviado" && l.fora_do_prazo;
  const pct = l.total_escolas > 0 ? Math.round((l.enviadas / l.total_escolas) * 100) : l.situacao === "enviado" ? 100 : 0;
  const pendente = l.situacao === "em_dia" || l.situacao === "vence_logo" || l.situacao === "atrasado";
  // um texto só para o tempo: "venceu há 2 dias", "faltam 29 dias"...
  const tempo =
    l.situacao === "enviado" ? "" :
    l.situacao === "fechado" ? `abre em ${br(l.abre)}` :
    l.dias === null ? "sem data final" :
    l.dias < 0 ? `venceu há ${-l.dias} dia${l.dias === -1 ? "" : "s"}` :
    l.dias === 0 ? "vence hoje" : `faltam ${l.dias} dia${l.dias === 1 ? "" : "s"}`;
  const faixa = pendente && l.situacao !== "atrasado" && l.dias !== null
    ? (l.dias <= 3 ? { pill: "bg-[#FFE0CC] text-[#9A3412]", barra: "bg-[#EA580C]", borda: "border-[#F8C4A0]", texto: "text-[#C2410C]", rotulo: "Vence agora" }
      : l.dias <= 10 ? { pill: "bg-[#FFF1CC] text-[#7A5200]", barra: "bg-[#E0A800]", borda: "border-[#F2D98A]", texto: "text-[#8A6100]", rotulo: "Faltam poucos dias" }
      : null)
    : null;
  const rotuloPill = tarde ? "Enviado fora do prazo" : faixa ? faixa.rotulo : l.situacao === "em_dia" ? "No prazo" : e.texto;
  return (
    <div className={`flex flex-1 flex-col rounded-xl border bg-white px-3 py-2.5 ${tarde ? "border-[#F2B8B8]" : faixa ? faixa.borda : e.borda}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-lg font-bold text-brand-dark">{rotuloDoc(l.nome)}</p>
        <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${tarde ? "bg-[#FDE2E2] text-[#B42318]" : faixa ? faixa.pill : l.situacao === "em_dia" ? "bg-[#DDF3E4] text-[#17613B]" : e.pill}`}>
          {l.situacao === "enviado" && <CheckIcon className="h-3 w-3" />}{rotuloPill}
        </span>
      </div>
      <p className="mt-1 text-sm text-brand-dark/80">
        {l.prazo ? <>Enviar até <strong className="text-brand-dark">{br(l.prazo)}</strong></> : <>Sem data final</>}
        {tempo && l.prazo && <span className={`ml-2 font-semibold ${l.situacao === "atrasado" ? "text-[#B42318]" : faixa ? faixa.texto : "text-brand-dark/60"}`}>· {tempo}</span>}
        {tempo && !l.prazo && <span className="ml-2 font-semibold text-brand-dark/60">· {tempo}</span>}
      </p>
      <div className="mt-2 flex items-center gap-3">
        {l.total_escolas > 0 && l.situacao !== "fechado" ? (
          <>
            <div className="h-3 flex-1 overflow-hidden rounded-full bg-black/[0.07]"><div className={`h-full rounded-full ${tarde ? "bg-[#D64545]" : faixa ? faixa.barra : e.barra}`} style={{ width: `${pct}%` }} /></div>
            <span className="whitespace-nowrap text-xs font-semibold text-brand-dark/75">{l.enviadas} de {l.total_escolas} escolas</span>
          </>
        ) : (
          <span className="flex-1" />
        )}
        {pendente && (
          <Link
            href={`/municipios/${municipioId}/novo-documento?doc=${encodeURIComponent(l.nome)}`}
            title={l.situacao === "atrasado" ? "O prazo terminou. Você pode enviar, mas o envio fica registrado como fora do prazo." : undefined}
            className={`inline-flex shrink-0 rounded-md px-3 py-1.5 text-xs font-bold text-white ${l.situacao === "atrasado" ? "bg-[#B42318] hover:brightness-110" : "bg-brand-light hover:bg-brand-accent"}`}
          >
            {l.situacao === "atrasado" ? "Enviar mesmo assim" : "Enviar agora"}
          </Link>
        )}
      </div>
    </div>
  );
}

// Quadro do coordenador: mostra só a formação do momento (a primeira que ainda não foi toda enviada). Concluída, passa para a próxima.
export function PrazosEnvio({ municipioId }: { municipioId: string }) {
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  // mostrar/esconder o quadro (a escolha fica guardada neste navegador)
  const [visivel, setVisivel] = useState(true);
  const [verEnviados, setVerEnviados] = useState(false);
  useEffect(() => {
    try { if (localStorage.getItem("prazos-envio-escondido") === "1") setVisivel(false); } catch { /* sem armazenamento */ }
  }, []);
  function alternar() {
    setVisivel((v) => {
      try { localStorage.setItem("prazos-envio-escondido", v ? "1" : "0"); } catch { /* sem armazenamento */ }
      return !v;
    });
  }

  useEffect(() => {
    apiGet(`/api/meus-prazos?municipio_id=${municipioId}`)
      .then((r) => setLinhas(r.documentos ?? []))
      .catch(() => setLinhas(null));
  }, [municipioId]);

  if (!linhas || linhas.length === 0) return null;

  const grupos: { nome: string; docs: Linha[] }[] = [];
  const portfolio: Linha[] = [];
  for (const l of linhas) {
    if (l.nome.startsWith("Portfólio")) { portfolio.push(l); continue; }
    const f = formacaoDe(l.nome);
    let g = grupos.find((x) => x.nome === f);
    if (!g) { g = { nome: f, docs: [] }; grupos.push(g); }
    g.docs.push(l);
  }
  // só o que já abriu: as formações com envio faltando e, sempre, a última que abriu (mesmo já enviada)
  const jaAbriu = grupos.filter((g) => g.docs.some((d) => d.situacao !== "fechado"));
  // o que já foi enviado não aparece mais: só ficam os documentos pendentes
  const abertas = jaAbriu.filter((g) => g.docs.some((d) => d.situacao !== "enviado"));
  const concluidas = grupos.filter((g) => g.docs.every((d) => d.situacao === "enviado") && !abertas.includes(g)).length;
  const proxima = grupos.find((g) => g.docs.every((d) => d.situacao === "fechado"));
  const port = portfolio[0];
  const portAberto = port && port.situacao !== "fechado" && port.situacao !== "enviado"; // depois de enviado, o card some
  const nadaAberto = abertas.length === 0 && !portAberto;
  if (nadaAberto && concluidas === 0 && !proxima) return null;

  return (
    <section className="mt-4 overflow-hidden rounded-2xl border border-[#CFE6D8] bg-gradient-to-br from-[#F1F9F4] to-white px-4 py-3 shadow-sm" aria-label="Prazos de envio">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-bold text-brand-dark">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#CDEBDA] text-[#1E6B45]"><CalendarIcon className="h-4 w-4" /></span>
          Prazos de envio
        </h2>
        <div className="flex items-center gap-2">
          {concluidas > 0 && (
            <button type="button" onClick={() => { setVerEnviados((v) => !v); setVisivel(true); }} aria-expanded={verEnviados} title="Ver o que já foi enviado"
              className="inline-flex items-center gap-1 rounded-full bg-[#DDF3E4] px-2.5 py-0.5 text-xs font-bold text-[#17613B] transition hover:bg-[#C9EBD5]">
              <CheckIcon className="h-3 w-3" /> {concluidas} {concluidas === 1 ? "formação concluída" : "formações concluídas"} · {verEnviados ? "ocultar" : "ver enviados"}
            </button>
          )}
          <button
            type="button"
            onClick={alternar}
            aria-expanded={visivel}
            className="inline-flex items-center gap-1 rounded-full border border-[#CFE6D8] bg-white px-3 py-1 text-xs font-bold text-[#1E6B45] transition hover:bg-[#E8F5EE]"
          >
            {visivel ? "Esconder" : "Mostrar"}
            <span aria-hidden className={`inline-block transition-transform ${visivel ? "rotate-180" : ""}`}>▾</span>
          </button>
        </div>
      </div>

      {!visivel && (() => {
        const pend = linhas.filter((l) => l.situacao === "em_dia" || l.situacao === "vence_logo" || l.situacao === "atrasado");
        if (pend.length === 0) return null;
        return (
          <div className="mt-2 flex flex-wrap gap-2">
            {pend.map((l) => {
              const d = l.dias;
              const cls = l.situacao === "atrasado" || (d !== null && d < 0) ? "bg-[#FDE2E2] text-[#9B1C1C]" : d !== null && d <= 3 ? "bg-[#FFE0CC] text-[#9A3412]" : d !== null && d <= 10 ? "bg-[#FFF1CC] text-[#7A5200]" : "bg-[#DDF3E4] text-[#17613B]";
              const t = d === null ? "sem data final" : d < 0 ? `venceu há ${-d} dia${d === -1 ? "" : "s"}` : d === 0 ? "vence hoje" : `faltam ${d} dia${d === 1 ? "" : "s"}`;
              return <span key={l.nome} className={`rounded-full px-3 py-1 text-xs font-bold ${cls}`}>{rotuloDoc(l.nome)} · {l.prazo ? `até ${br(l.prazo)} · ` : ""}{t}</span>;
            })}
          </div>
        );
      })()}

      {visivel && (<>

      {verEnviados && (() => {
        const enviados = linhas.filter((l) => l.situacao === "enviado");
        return (
          <div className="mt-3 rounded-xl border border-[#BFE3CC] bg-white px-3 py-2.5">
            <p className="mb-2 text-sm font-bold text-[#17613B]">Já enviados ({enviados.length})</p>
            {enviados.length === 0 ? <p className="text-sm text-brand-dark/70">Nada enviado ainda.</p> : (
              <ul className="divide-y divide-black/5">
                {enviados.map((l) => (
                  <li key={l.nome} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-sm">
                    <span className="flex items-center gap-2 font-medium text-brand-dark"><CheckIcon className="h-4 w-4 text-[#2F9E62]" />{l.nome}</span>
                    <span className="flex items-center gap-2 text-xs text-brand-dark/65">
                      {l.total_escolas > 0 && <span>{l.enviadas} de {l.total_escolas} escolas</span>}
                      <span className={`rounded-full px-2 py-0.5 font-bold ${l.fora_do_prazo ? "bg-[#FDE2E2] text-[#B42318]" : "bg-[#DDF3E4] text-[#17613B]"}`}>{l.fora_do_prazo ? "Enviado fora do prazo" : "Enviado no prazo"}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })()}

      {abertas.map((g) => (
        <div key={g.nome} className="mt-2">
          <p className="mb-1.5"><span className="rounded-full bg-[#1E6B45] px-2.5 py-0.5 text-xs font-bold text-white">{g.nome}</span></p>
          <div className="flex flex-col gap-2 sm:flex-row">
            {g.docs.filter((d) => d.situacao !== "enviado").map((d) => <CartaoDoc key={d.nome} l={d} municipioId={municipioId} />)}
          </div>
        </div>
      ))}

      {portAberto && <div className="mt-3 flex"><CartaoDoc l={port} municipioId={municipioId} /></div>}

      {nadaAberto && (
        <p className="mt-3 rounded-xl bg-white/70 px-4 py-3 text-sm font-medium text-brand-dark/80">
          Nenhum envio aberto agora.{proxima ? <> A <strong>{proxima.nome}</strong> abre em <strong>{br(proxima.docs[0].abre)}</strong>.</> : " 🎉 Tudo enviado."}
        </p>
      )}

      {!nadaAberto && proxima && (
        <p className="mt-2 text-sm text-brand-dark/80">
          A <strong>{proxima.nome}</strong> abre em <strong>{br(proxima.docs[0].abre)}</strong>.
        </p>
      )}
      </>)}
    </section>
  );
}
