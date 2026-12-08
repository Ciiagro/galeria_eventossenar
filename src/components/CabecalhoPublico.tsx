// Cabeçalho das páginas públicas (galeria e "O projeto").
// A busca só aparece quando a página passa `onBusca` (a galeria).

type Props = {
  ativo: "galeria" | "projeto";
  busca?: string;
  onBusca?: (valor: string) => void;
};

export default function CabecalhoPublico({ ativo, busca = "", onBusca }: Props) {
  const aba = (rotulo: string, href: string, id: Props["ativo"]) => (
    <a
      href={href}
      aria-current={ativo === id ? "page" : undefined}
      className={`hidden sm:inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-semibold transition-colors ${
        ativo === id ? "bg-brand-light/12 text-brand-light shadow-[inset_0_0_0_1px_rgba(47,158,98,0.25)]" : "text-brand-dark/70 hover:bg-black/5 hover:text-brand-light"
      }`}
    >
      {rotulo}
    </a>
  );

  return (
    <header className="sticky top-0 z-30 overflow-hidden bg-white/95 shadow-[0_2px_12px_rgba(15,74,53,0.08)] backdrop-blur">
      <div className="h-1 w-full" style={{ background: "linear-gradient(90deg, #0f4a35 0%, #2f9e62 55%, #a3e635 100%)" }} aria-hidden />
      <div className="w-full max-w-[120rem] mx-auto px-4 sm:px-8 2xl:px-12 h-14 flex items-center gap-3 sm:gap-5">
        <a href="/galeria" className="mr-2 flex shrink-0 items-center border-r border-black/10 pr-5" aria-label="Sistema FAEC SENAR Ceará — Sindicato Rural">
          <img src="/logo-sistema-header.png" alt="Sistema FAEC SENAR Ceará — Sindicato Rural" width={800} height={294} className="h-10 w-auto" />
        </a>
        {aba("Galeria", "/galeria", "galeria")}
        {aba("O projeto", "/galeria/sobre", "projeto")}
        {onBusca ? (
          <div className="relative flex-1 max-w-xl mx-auto">
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-brand-dark/50">⌕</span>
            <input
              value={busca}
              onChange={(e) => onBusca(e.target.value)}
              placeholder="Buscar ações, escolas, municípios..."
              className="w-full rounded-full border border-transparent bg-[#f1f6ef] pl-9 pr-4 py-2 text-sm shadow-inner placeholder:text-brand-dark/45 focus:border-brand-light/40 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-light/25"
            />
          </div>
        ) : (
          <div className="flex-1" />
        )}
        <div className="hidden lg:flex items-center gap-4 shrink-0">
          <p className="border-l-2 border-lime-400 pl-3 text-xs font-bold leading-snug text-brand max-w-[240px]">
            Juntos pelo desenvolvimento do nosso campo.
          </p>
          <span className="relative -mr-8 h-14 w-20" aria-hidden>
            <span className="absolute inset-y-0 right-7 w-4 -skew-x-[35deg] bg-brand" />
            <span className="absolute inset-y-0 right-2 w-4 -skew-x-[35deg] bg-brand-light" />
            <span className="absolute inset-y-0 -right-3 w-4 -skew-x-[35deg] bg-lime-400" />
          </span>
        </div>
      </div>
    </header>
  );
}
