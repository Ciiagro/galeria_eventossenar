"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabaseBrowserClient";
import { esquecerPerfilSalvo, usePerfil } from "@/lib/usePerfil";
import { BellIcon, LogoutIcon, ImageIcon, MapPinIcon, ChevronDownIcon, FileTextIcon, HeartIcon, CheckIcon, UserIcon, MegaphoneIcon, BuildingIcon } from "@/components/icons";
import { montarLinks, linkAtivo, CORES_ICONES } from "@/lib/menu";
import { apiGet, apiGetCache, ROTULO_PAPEL, Documento, ehDocumentoPdf } from "@/lib/api";
import { FotoCoordenador } from "@/components/FotoCoordenador";
import { FaixaValores, LogoValores } from "@/components/Sol";
import { Estrela } from "@/components/Desenhos";
import { useCiclos } from "@/lib/ciclos";

// uma cor para cada item do menu (a mesma do ícone; no item selecionado ela vira o destaque)

// ícone de cada grupo do menu do administrador
const ICONE_GRUPO: Record<string, (p: { className?: string }) => JSX.Element> = { "Adesão": FileTextIcon, "Acompanhamento": CheckIcon, "Coordenação": UserIcon, "Pesquisa de Satisfação": HeartIcon, "Comunicação": MegaphoneIcon, "Cadastros": BuildingIcon };

// "Maria de Jesus" -> "MJ" · "maria@gmail.com" -> "M"
function iniciais(texto?: string | null) {
  const base = (texto ?? "").split("@")[0].trim();
  const partes = base.split(/[\s._-]+/).filter(Boolean);
  if (partes.length === 0) return "?";
  const letras = partes.length === 1 ? partes[0].slice(0, 1) : partes[0][0] + partes[partes.length - 1][0];
  return letras.toLocaleUpperCase("pt-BR");
}

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { perfil, carregando: carregandoPerfil } = usePerfil();
  const { ativo: cicloAtivo } = useCiclos();
  // Apoiador de Relatórios: contador de documentos esperando análise ao lado do item do menu
  const [paraAnalisar, setParaAnalisar] = useState({ documento: 0, acao: 0 });
  const ehApoioRelatorios = perfil?.role === "apoiador_relatorios";
  useEffect(() => {
    if (!ehApoioRelatorios) { setParaAnalisar({ documento: 0, acao: 0 }); return; }
    let montado = true;
    function atualizar() {
      if (document.hidden) return;
      apiGet("/api/documentos?fila_analise=1").then((lista: Documento[]) => {
        if (!montado) return;
        const abertos = lista.filter((d) => !d.arquivado && !d.analise_status);
        const doc = abertos.filter((d) => ehDocumentoPdf(d)).length;
        setParaAnalisar({ documento: doc, acao: abertos.length - doc });
      }).catch(() => null);
    }
    atualizar();
    const intervalo = window.setInterval(atualizar, 60000);
    window.addEventListener("focus", atualizar);
    return () => { montado = false; window.clearInterval(intervalo); window.removeEventListener("focus", atualizar); };
  }, [ehApoioRelatorios, pathname]);

  // Administrador: termos de adesão esperando análise (sininho ao lado do item "Termo de Adesão")
  const [termosParaAnalisar, setTermosParaAnalisar] = useState(0);
  const ehAdmin = perfil?.role === "admin";
  useEffect(() => {
    if (!ehAdmin) { setTermosParaAnalisar(0); return; }
    let montado = true;
    function atualizar() {
      if (document.hidden) return;
      apiGet("/api/admin/adesoes")
        .then((r) => { if (montado && Array.isArray(r)) setTermosParaAnalisar(r.filter((a: { status?: string }) => a.status === "enviada").length); })
        .catch(() => null);
    }
    atualizar();
    const intervalo = window.setInterval(atualizar, 60000);
    window.addEventListener("focus", atualizar);
    return () => { montado = false; window.clearInterval(intervalo); window.removeEventListener("focus", atualizar); };
  }, [ehAdmin, pathname]);

  // Comunicados novos (para quem recebe: coordenador e equipe de apoio): contador ao lado do item do menu
  const [comunicadosNovos, setComunicadosNovos] = useState(0);

  // Administrador: relatórios (PDF) e ações pedagógicas (imagens/vídeos) que chegaram depois da última vez que abriu cada página
  const [docsNovos, setDocsNovos] = useState({ relatorios: 0, acoes: 0 });
  useEffect(() => {
    if (!ehAdmin) { setDocsNovos({ relatorios: 0, acoes: 0 }); return; }
    const PAGINAS = [
      { tipo: "relatorios" as const, caminho: "/admin/pendencias", chave: "docs_visto_em_relatorios" },
      { tipo: "acoes" as const, caminho: "/admin/acoes-pedagogicas", chave: "docs_visto_em_acoes" },
    ];
    const agora = () => new Date().toISOString();
    const abertas = new Set<string>();
    for (const pg of PAGINAS) {
      try {
        // primeira vez (ou página aberta agora): marca como visto; a chave antiga do menu único serve de ponto de partida
        if (pathname?.startsWith(pg.caminho) || !localStorage.getItem(pg.chave)) {
          localStorage.setItem(pg.chave, pathname?.startsWith(pg.caminho) ? agora() : localStorage.getItem("docs_visto_em") ?? agora());
          if (pathname?.startsWith(pg.caminho)) abertas.add(pg.tipo);
        }
      } catch { /* sem armazenamento */ }
    }
    setDocsNovos((a) => ({ relatorios: abertas.has("relatorios") ? 0 : a.relatorios, acoes: abertas.has("acoes") ? 0 : a.acoes }));
    let montado = true;
    function atualizar() {
      if (document.hidden) return;
      for (const pg of PAGINAS) {
        if (abertas.has(pg.tipo)) continue;
        let desde = "";
        try { desde = localStorage.getItem(pg.chave) ?? ""; } catch { /* sem armazenamento */ }
        if (!desde) continue;
        apiGet(`/api/admin/documentos/novos?tipo=${pg.tipo}&desde=${encodeURIComponent(desde)}`)
          .then((r) => { if (montado) setDocsNovos((a) => ({ ...a, [pg.tipo]: r.novos ?? 0 })); })
          .catch(() => null);
      }
    }
    atualizar();
    const intervalo = window.setInterval(atualizar, 60000);
    window.addEventListener("focus", atualizar);
    return () => { montado = false; window.clearInterval(intervalo); window.removeEventListener("focus", atualizar); };
  }, [ehAdmin, pathname]);
  const recebeComunicados = Boolean(perfil?.role) && perfil?.role !== "admin";
  useEffect(() => {
    if (!recebeComunicados) { setComunicadosNovos(0); return; }
    let montado = true;
    function atualizar() {
      if (document.hidden) return;
      apiGet("/api/comunicados/nao-lidos").then((r) => { if (montado) setComunicadosNovos(r.nao_lidos ?? 0); }).catch(() => null);
    }
    atualizar();
    const intervalo = window.setInterval(atualizar, 60000);
    window.addEventListener("focus", atualizar);
    window.addEventListener("comunicados-lidos", atualizar); // a página de comunicados avisa quando marca como lido
    return () => {
      montado = false;
      window.clearInterval(intervalo);
      window.removeEventListener("focus", atualizar);
      window.removeEventListener("comunicados-lidos", atualizar);
    };
  }, [recebeComunicados, pathname]);

  // Coordenador liberado que ainda não assinou o termo de compromisso: o menu mostra só o termo.
  const [semCompromisso, setSemCompromisso] = useState<boolean | null>(null); // null = ainda conferindo
  const ehCoordLiberado = perfil?.role === "municipio" && Boolean(perfil.municipio_id);
  const quemConferiu = useRef<string | null>(null);
  useEffect(() => {
    if (!perfil) return; // ainda não sabemos quem é: continua "conferindo" (menu escondido)
    if (!ehCoordLiberado) { setSemCompromisso(false); return; }
    if (quemConferiu.current !== perfil.email) { quemConferiu.current = perfil.email ?? null; setSemCompromisso(null); }
    let vivo = true;
    let jaAssinou = false;
    try { jaAssinou = window.sessionStorage.getItem(`compromisso_ok:${perfil.email}`) === "1"; } catch { /* ignora */ }
    if (jaAssinou) { setSemCompromisso(false); return; }
    apiGetCache("/api/compromisso", 20_000)
      .then((c) => { if (c?.assinado) { try { window.sessionStorage.setItem(`compromisso_ok:${perfil.email}`, "1"); } catch { /* ignora */ } } if (vivo) setSemCompromisso(Boolean(c) && c.sem_edicao === false && c.assinado === false); })
      .catch(() => { if (vivo) setSemCompromisso(false); });
    return () => { vivo = false; };
  }, [perfil, ehCoordLiberado, pathname]);

  const aguardandoPerfil = carregandoPerfil && !perfil; // ainda não sabemos quem é: não mostra um menu que pode estar errado
  const links = aguardandoPerfil || (ehCoordLiberado && semCompromisso === null) ? [] : semCompromisso ? montarLinks(perfil).filter((l) => l.href === "/compromisso") : montarLinks(perfil);

  // Grupos do menu do administrador: o da página aberta fica aberto; os outros o usuário abre e fecha
  const [gruposAbertos, setGruposAbertos] = useState<Record<string, boolean>>({});
  function grupoAberto(nome: string) {
    const temAtivo = links.some((l) => l.grupo === nome && linkAtivo(l, pathname));
    return gruposAbertos[nome] ?? (temAtivo || (nome === "Pesquisa de Satisfação" && pathname === "/admin/satisfacao"));
  }

  async function sair() {
    esquecerPerfilSalvo();
    await supabaseBrowser.auth.signOut();
    router.push("/login");
  }

  const papel = perfil?.role ? ROTULO_PAPEL[perfil.role] : "Responsável municipal";

  return (
    <aside className="sticky top-0 h-screen w-60 shrink-0 self-start overflow-y-auto overflow-x-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden bg-[#F4FAF6] border-r border-black/10 shadow-[4px_0_24px_-6px_rgba(18,46,32,0.18)] z-10 flex flex-col">
      <div className="relative flex min-h-full flex-col px-4 pt-5">
        {/* logo */}
        <div className="relative">
          <Link href="/" className="relative block w-40" aria-label="Projeto Valores — ir para o início">
            <LogoValores className="w-40" />
          </Link>
        </div>
        <FaixaValores className="mt-2.5" />
        {cicloAtivo && (
          <p className="mt-2 inline-flex w-fit items-center gap-1.5 whitespace-nowrap rounded-full bg-[#FFF3CC] px-2.5 py-0.5 text-[0.6875rem] font-bold text-[#6E4B00]">
            <Estrela className="h-3 w-3" />
            {cicloAtivo.nome} em andamento
          </p>
        )}

        {perfil && (
          <div className="mt-3 px-2 text-center" title={perfil.email || undefined}>
            {perfil.role === "municipio" ? (
              // coordenador: mostra a foto dele (do Drive); sem foto, as iniciais
              <div className="mx-auto mb-2 flex w-fit rounded-full shadow-sm ring-2 ring-white">
                <FotoCoordenador propria nome={perfil.nome || perfil.email} tamanho={48} />
              </div>
            ) : (
              <div
                className="mx-auto mb-2 flex h-11 w-11 items-center justify-center rounded-full bg-[#8E5BB5] text-sm font-bold tracking-wide text-white shadow-sm ring-2 ring-white"
                aria-hidden
              >
                {iniciais(perfil.nome || perfil.email)}
              </div>
            )}
            <p className="break-words text-sm font-bold leading-tight text-brand-dark">{perfil.nome || perfil.email}</p>
            <p className="mt-0.5 text-[0.6875rem] leading-snug text-slate-500">{papel}</p>
            {perfil.municipio_nome && (
              <p className="mt-0.5 inline-flex max-w-full items-center justify-center gap-1 text-sm font-bold leading-tight text-brand-dark/80" title={perfil.municipio_pendente ? "Município escolhido no cadastro (liberado após a aprovação da adesão)" : undefined}>
                <MapPinIcon className="h-4 w-4 shrink-0" />
                <span className="truncate">{perfil.municipio_nome}</span>
              </p>
            )}
          </div>
        )}

        {/* menu: cada item com uma cor do programa */}
        <div className="flex flex-1 flex-col justify-center py-2">
        <nav className={links.some((l) => l.grupo) ? "space-y-2" : "space-y-0.5"} aria-label="Menu principal">
          {aguardandoPerfil && (
            <div aria-hidden="true" className="space-y-1.5 pt-1">
              {[0, 1, 2, 3, 4].map((n) => <div key={n} className="h-9 animate-pulse rounded-xl bg-black/[0.06]" />)}
            </div>
          )}
          {links.map(({ href, label, Icon, prefixo, grupo }, i) => {
            const active = linkAtivo({ href, label, Icon, prefixo }, pathname);
            const cor = CORES_ICONES[i % CORES_ICONES.length];
            const primeiroDoGrupo = Boolean(grupo) && links[i - 1]?.grupo !== grupo;
            const aberto = grupo ? grupoAberto(grupo) : true;
            const avisoGrupo = grupo === "Adesão" ? termosParaAnalisar : grupo === "Acompanhamento" ? docsNovos.relatorios + docsNovos.acoes : 0;
            return (
              <div key={href}>
                {primeiroDoGrupo && grupo && (() => {
                  const IconeGrupo = ICONE_GRUPO[grupo] ?? FileTextIcon;
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        // a Pesquisa de Satisfação já abre na Visão geral
                        const visaoGeral = perfil?.role === "admin" && grupo === "Pesquisa de Satisfação" && pathname !== "/admin/satisfacao";
                        setGruposAbertos({ ...gruposAbertos, [grupo]: visaoGeral || !aberto });
                        if (visaoGeral) router.push("/admin/satisfacao");
                      }}
                      aria-expanded={aberto}
                      className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[0.9375rem] font-semibold leading-tight text-slate-800 transition-colors hover:bg-black/[0.05]"
                    >
                      <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-lg" style={{ background: `${cor}1F`, color: cor }}>
                        <IconeGrupo className="h-[18px] w-[18px]" />
                        {avisoGrupo > 0 && <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-[#E8590C] px-1 text-[0.625rem] font-bold leading-none text-white ring-2 ring-white" title={`${avisoGrupo} novo(s)`}>{avisoGrupo}</span>}
                      </span>
                      {grupo}
                      
                      <ChevronDownIcon className={`ml-auto h-4 w-4 shrink-0 text-slate-400 transition-transform ${aberto ? "" : "-rotate-90"}`} />
                    </button>
                  );
                })()}
                {aberto && (
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`relative flex items-center gap-3 rounded-xl px-3 ${grupo ? "py-2" : "py-2.5"} ${!grupo && links.some((l) => l.grupo) ? "text-[0.9375rem] !font-semibold !text-slate-800" : "text-[0.875rem]"} leading-tight transition-colors ${grupo ? "ml-6 border-l border-black/10 !rounded-l-none pl-3" : ""} ${active ? "font-bold" : "font-medium text-slate-700 hover:bg-black/[0.05]"}`}
                style={active ? { background: `${cor}22`, color: "#1B1B2F" } : undefined}
              >
                {active && <span className="absolute -left-4 top-1 bottom-1 w-1 rounded-r-full" style={{ background: cor }} aria-hidden />}
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg" style={active ? { background: cor, color: "#fff" } : { background: `${cor}1F`, color: cor }}>
                  <Icon className="h-[18px] w-[18px]" />
                </span>
                {label}
                {(href === "/analise" || href === "/analise/acoes") && (href === "/analise" ? paraAnalisar.documento : paraAnalisar.acao) > 0 && (
                  <span className="ml-auto rounded-full bg-status-pendente px-2 py-0.5 text-xs font-bold text-white" title={`${href === "/analise" ? paraAnalisar.documento : paraAnalisar.acao} para analisar`}>
                    {href === "/analise" ? paraAnalisar.documento : paraAnalisar.acao}
                  </span>
                )}
                {href === "/admin/termo-adesao" && termosParaAnalisar > 0 && (
                  <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-[#E8590C] px-2 py-0.5 text-xs font-bold text-white" title={`${termosParaAnalisar} termo(s) para analisar`}>
                    <BellIcon className="h-3.5 w-3.5 animate-pulse" />{termosParaAnalisar}
                  </span>
                )}
                {href === "/admin/pendencias" && docsNovos.relatorios > 0 && (
                  <span className="ml-auto flex h-5 min-w-[1.25rem] shrink-0 items-center justify-center rounded-full bg-[#E8590C] px-1.5 text-xs font-bold leading-none text-white" title={`${docsNovos.relatorios} relatório(s) novo(s)`}>{docsNovos.relatorios}</span>
                )}
                {href === "/admin/acoes-pedagogicas" && docsNovos.acoes > 0 && (
                  <span className="ml-auto flex h-5 min-w-[1.25rem] shrink-0 items-center justify-center rounded-full bg-[#E8590C] px-1.5 text-xs font-bold leading-none text-white" title={`${docsNovos.acoes} ação(ões) pedagógica(s) nova(s)`}>{docsNovos.acoes}</span>
                )}
                {href === "/comunicados" && comunicadosNovos > 0 && (
                  <span className="ml-auto rounded-full bg-status-pendente px-2 py-0.5 text-xs font-bold text-white" title={`${comunicadosNovos} comunicado(s) novo(s)`}>
                    {comunicadosNovos}
                  </span>
                )}
              </Link>
                )}
              </div>
            );
          })}
          {/* Galeria pública abre em outra aba (é a página que o público vê, sem login).
              O coordenador do município não vê este atalho. */}
          {perfil?.role !== "municipio" && (
            <a
              href="/galeria"
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-3 rounded-xl px-3 py-1.5 text-[0.9375rem] font-semibold leading-tight text-slate-800 transition-colors hover:bg-black/[0.05]"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#D6458F]">
                <ImageIcon className="h-[18px] w-[18px]" />
              </span>
              Ver galeria pública
              <span className="ml-auto text-xs text-brand-dark/60" aria-hidden>↗</span>
            </a>
          )}
        </nav>

        <button
          onClick={sair}
          className="flex w-full items-center gap-3 rounded-xl px-3 py-1.5 text-[0.9375rem] font-semibold leading-tight text-slate-800 transition-colors hover:bg-black/[0.05]"
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#6B7280]">
            <LogoutIcon className="h-[18px] w-[18px]" />
          </span>
          Sair
        </button>
        </div>

        {/* pé da lateral: crianças na grama (só aparece em telas altas) e a marca da FAEC */}
        <div className="mt-auto pt-2">
          <Link href="/privacidade" className="mb-2 block text-center text-xs font-semibold text-slate-500 underline-offset-2 hover:text-slate-700 hover:underline">Política de privacidade</Link>
          <svg viewBox="0 0 300 40" preserveAspectRatio="none" className="-mx-4 -mb-px block h-5 w-[calc(100%+2rem)]" aria-hidden="true">
            <path d="M0 40V22C60 2 110 4 170 16C220 26 260 22 300 6V40Z" fill="#2F8F5B" />
            <path d="M0 40V30C70 14 130 18 190 28C235 34 270 30 300 20V40Z" fill="#1E4632" />
          </svg>
          <div className="-mx-4 bg-brand px-4 py-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo-sistema.png"
              alt="Sistema FAEC SENAR Ceará — Sindicato Rural"
              width={800}
              height={294}
              className="h-auto w-24"
            />
            <p className="mt-1 text-[0.625rem] leading-snug text-white/80">Brincando e cultivando os valores humanos</p>
          </div>
        </div>
      </div>
    </aside>
  );
}
