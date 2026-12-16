"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { HeartIcon } from "@/components/icons";
import { usePerfil } from "@/lib/usePerfil";
import { corDoItem, linkAtivo, montarLinks } from "@/lib/menu";

// Cabeçalho de página no mesmo estilo dos cartões do Material Pedagógico:
// faixa clara na cor do item do menu, com o ícone do menu num quadradinho, o título e um subtítulo.
// `acao` fica à direita (botão, contador...). Se a página não for um item do menu, vira um título comum.
export function TituloPagina({
  children,
  descricao,
  acao,
  tamanho = "text-xl sm:text-2xl",
  className = "",
  semEnfeite = false,
}: {
  children: React.ReactNode;
  descricao?: React.ReactNode;
  acao?: React.ReactNode;
  tamanho?: string;
  className?: string;
  semEnfeite?: boolean;
}) {
  const pathname = usePathname();
  const { perfil, carregando } = usePerfil();

  const links = montarLinks(perfil);
  // a visão geral da Pesquisa de Satisfação não tem item próprio: usa a cor e o ícone do grupo
  const grupoSatisfacao = pathname === "/admin/satisfacao";
  const indice = carregando ? -1 : links.findIndex((l) => (grupoSatisfacao ? l.grupo === "Pesquisa de Satisfação" : linkAtivo(l, pathname)));

  // cor clarinha do cabeçalho das tabelas da página = a cor do título (usada como var(--tab-fundo))
  const corTabela = indice >= 0 ? corDoItem(indice).barra : null;
  useEffect(() => {
    if (!corTabela) return;
    document.documentElement.style.setProperty("--tab-fundo", `color-mix(in srgb, ${corTabela} 16%, white)`);
    document.documentElement.style.setProperty("--tab-cor", corTabela);
    return () => { document.documentElement.style.removeProperty("--tab-fundo"); document.documentElement.style.removeProperty("--tab-cor"); };
  }, [corTabela]);

  if (carregando) {
    return <div aria-hidden="true" className={`h-[76px] animate-pulse rounded-2xl bg-black/[0.05] ${className}`} />;
  }

  if (indice < 0) {
    return (
      <div className={`flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between ${className}`}>
        <div className="min-w-0">
          <h1 className={`${tamanho} font-bold leading-tight text-brand-dark`}>{children}</h1>
          {descricao && <p className="mt-0.5 max-w-2xl text-sm text-brand-dark/75">{descricao}</p>}
        </div>
        {acao && <div className="shrink-0">{acao}</div>}
      </div>
    );
  }

  const Icon = grupoSatisfacao ? HeartIcon : links[indice].Icon;
  const cor = corDoItem(indice);
  return (
    <div
      className={`relative flex flex-col gap-3 overflow-hidden rounded-2xl px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between ${className}`}
      style={{ background: cor.fundo }}
    >
      {/* enfeite: três traços coloridos no canto e um brilho suave */}
      {!semEnfeite && <svg aria-hidden="true" viewBox="0 0 64 64" className="pointer-events-none absolute -right-1 -top-1 hidden h-16 w-16 opacity-80 sm:block">
        <path d="M30 12 L40 4" stroke="#FFB300" strokeWidth="5" strokeLinecap="round" />
        <path d="M42 26 L55 16" stroke="#FF7A45" strokeWidth="5" strokeLinecap="round" />
        <path d="M44 42 L52 34" stroke="#3DBE8B" strokeWidth="5" strokeLinecap="round" />
      </svg>}
      <span aria-hidden="true" className="pointer-events-none absolute -bottom-10 left-1/3 h-24 w-24 rounded-full bg-white/40 blur-2xl" />
      <div className="relative flex min-w-0 items-center gap-3">
        <span
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl shadow-sm"
          style={{ background: cor.barra, color: cor.sobre }}
          aria-hidden="true"
        >
          <Icon className="h-6 w-6" />
        </span>
        <div className="min-w-0">
          <h1 className={`${tamanho} font-bold leading-tight`} style={{ color: "#1E4632" }}>{children}</h1>
          {descricao && <p className="mt-0.5 max-w-2xl text-sm text-brand-dark/75">{descricao}</p>}
        </div>
      </div>
      {acao && <div className="relative shrink-0 sm:mr-8">{acao}</div>}
    </div>
  );
}

// Quadrinho de número à direita da faixa (mesmo visual em todas as páginas)
export function Indicador({ valor, rotulo, alerta = false }: { valor: React.ReactNode; rotulo: string; alerta?: boolean }) {
  return (
    <div className="min-w-[96px] shrink-0 rounded-xl border border-black/5 bg-white/75 px-5 py-2.5 text-center">
      <p className={`text-3xl font-bold leading-none ${alerta ? "text-status-pendente" : "text-brand-dark"}`}>{valor}</p>
      <p className="mt-1 text-xs text-brand-dark/75">{rotulo}</p>
    </div>
  );
}
