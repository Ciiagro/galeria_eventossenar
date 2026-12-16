"use client";

import { useEffect, useState } from "react";
import { Paginacao } from "@/components/Paginacao";
import { TituloPagina } from "@/components/TituloPagina";
import { useRouter } from "next/navigation";
import { usePerfil } from "@/lib/usePerfil";
import { apiGet, apiPost } from "@/lib/api";
import { MenuAcoes } from "@/components/TabelaCoordenadores";
import { FotoCoordenador } from "@/components/FotoCoordenador";
import { AwardIcon, BookOpenIcon, CheckIcon, MapPinIcon, UserIcon } from "@/components/icons";
import { CertificadoView, VersoCertificado, ImpressaoCertificado, CSS_IMPRESSAO_CERTIFICADO } from "@/components/CertificadoView";

// selo de situação com ícone (o Pilula compartilhado fica como está, porque outras telas usam)
function RelogioIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
    </svg>
  );
}
function Selo({ texto, fundo, cor, icone }: { texto: string; fundo: string; cor: string; icone: React.ReactNode }) {
  return <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-xs font-bold" style={{ background: fundo, color: cor }}>{icone}{texto}</span>;
}
const TH = "inline-flex items-center gap-1.5";

type Formacao = { nome: string; relatorio: boolean; lista: boolean };
type Coord = {
  user_id: string; nome: string; email?: string; municipio: string; formacoes: Formacao[]; concluidas: number; total: number;
  pode_liberar: boolean; liberado: boolean; carga_horaria: number; periodo?: string | null; edicao?: string | null; data_conclusao?: string | null;
};

// Administrador (todos os coordenadores) e Apoiador de Relatórios (só os dos municípios dele; o servidor filtra)
export default function CertificadosAdminPage() {
  const { perfil, carregando } = usePerfil();
  const router = useRouter();
  const permitido = perfil?.role === "admin" || perfil?.role === "apoiador_relatorios";
  useEffect(() => { if (!carregando && !permitido) router.replace("/"); }, [carregando, permitido, router]);
  if (carregando || !permitido) return null;
  return <Certificados somenteMeusMunicipios={perfil?.role === "apoiador_relatorios"} />;
}

function Certificados({ somenteMeusMunicipios }: { somenteMeusMunicipios: boolean }) {
  const [lista, setLista] = useState<Coord[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [aberto, setAberto] = useState<Coord | null>(null);
  const [busca, setBusca] = useState("");
  const [pagina, setPagina] = useState(1);
  const [porPagina, setPorPagina] = useState(10);

  const [salvando, setSalvando] = useState<string | null>(null);

  function carregar() {
    return apiGet("/api/admin/certificados")
      .then((r) => setLista(r.coordenadores ?? []))
      .catch((e) => setErro(e?.message || "Não foi possível carregar."))
      .finally(() => setCarregando(false));
  }
  useEffect(() => { carregar(); }, []);

  async function liberar(c: Coord, liberar: boolean) {
    if (!liberar && !window.confirm(`Retirar a liberação do certificado de ${c.nome}?`)) return;
    setSalvando(c.user_id);
    try {
      await apiPost("/api/admin/certificados/liberar", { user_id: c.user_id, liberar });
      await carregar();
    } catch (e) {
      window.alert((e as Error)?.message || "Não foi possível salvar.");
    } finally {
      setSalvando(null);
    }
  }

  const filtrada = lista.filter((c) => `${c.nome} ${c.email ?? ""} ${c.municipio}`.toLowerCase().includes(busca.trim().toLowerCase()));
  const paginaAtual = Math.min(pagina, Math.max(1, Math.ceil(filtrada.length / porPagina)));
  const daPagina = filtrada.slice((paginaAtual - 1) * porPagina, paginaAtual * porPagina);
  const liberados = lista.filter((c) => c.liberado).length;
  const prontos = lista.filter((c) => c.pode_liberar && !c.liberado).length;
  const aguardando = lista.filter((c) => !c.pode_liberar && !c.liberado).length;
  const pct = (n: number) => (lista.length ? Math.round((n / lista.length) * 100) : 0);

  return (
    <div className="max-w-[112.5rem] p-4 sm:p-8">
      <style>{CSS_IMPRESSAO_CERTIFICADO}</style>
      <div className="rounded-2xl border border-black/5 bg-white p-4 shadow-sm sm:p-5">
        <TituloPagina
          descricao={`Quando o coordenador conclui as 4 formações (relatório e lista de presença enviados) e o portfólio é validado, você libera o certificado de 32 horas.${somenteMeusMunicipios ? " Aqui aparecem só os coordenadores dos municípios aos quais você está vinculado." : ""}`}
        >Certificados</TituloPagina>

        {lista.length > 0 && (
          <ul className="mt-4 grid gap-3 md:grid-cols-3">
            {[
              { t: "Liberados", n: liberados, cor: "#17613B", fundo: "#E3F4EA", barra: "#12A04A", Icone: CheckIcon },
              { t: "Prontos para liberar", n: prontos, cor: "#7A5200", fundo: "#FFF1CC", barra: "#E0A100", Icone: AwardIcon },
              { t: "Aguardando requisitos", n: aguardando, cor: "#4B5563", fundo: "#EEF0F2", barra: "#8A94A0", Icone: RelogioIcon },
            ].map((c) => (
              <li key={c.t} className="rounded-2xl px-5 py-4" style={{ background: c.fundo }}>
                <div className="flex items-center gap-4">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white shadow-sm" style={{ color: c.cor }}><c.Icone className="h-6 w-6" /></span>
                  <div className="min-w-0">
                    <p className="text-xs font-bold uppercase tracking-wide" style={{ color: c.cor }}>{c.t}</p>
                    <p className="text-3xl font-extrabold leading-tight text-brand-dark">{c.n}</p>
                  </div>
                </div>
                <div className="mt-3 flex items-center gap-3">
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/80"><span className="block h-full rounded-full" style={{ width: `${pct(c.n)}%`, background: c.barra }} /></span>
                  <span className="text-xs font-extrabold" style={{ color: c.cor }}>{pct(c.n)}%</span>
                </div>
              </li>
            ))}
          </ul>
        )}

        <input
          value={busca}
          onChange={(e) => { setBusca(e.target.value); setPagina(1); }}
          placeholder="Buscar coordenador ou município"
          className="mt-4 w-full max-w-md rounded-lg border border-black/10 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-light/30"
        />

        {carregando ? null : erro ? (
          <p className="mt-4 text-sm text-red-700">{erro}</p>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-xl border border-black/5">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-bold uppercase" style={{ background: "var(--tab-fundo)" }}>
                  <th className="px-4 py-3"><span className={TH}><UserIcon className="h-4 w-4" />Coordenador</span></th>
                  <th className="px-4 py-3"><span className={TH}><MapPinIcon className="h-4 w-4" />Município</span></th>
                  <th className="px-4 py-3"><span className={TH}><BookOpenIcon className="h-4 w-4" />Formações</span></th>
                  <th className="px-4 py-3"><span className={TH}><AwardIcon className="h-4 w-4" />Certificado</span></th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-black/5">
                {daPagina.map((c) => (
                  <tr key={c.user_id}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <FotoCoordenador userId={c.user_id} nome={c.nome} tamanho={36} />
                        <div><p className="font-semibold text-brand-dark">{c.nome}</p>{c.email && <p className="text-[0.6875rem] leading-tight text-brand-dark/55">{c.email}</p>}</div>
                      </div>
                    </td>
                    <td className="px-4 py-3"><span className="inline-flex items-center gap-1.5"><MapPinIcon className="h-4 w-4 shrink-0 text-[#1E6B45]" />{c.municipio}</span></td>
                    <td className="px-4 py-3">
                      <span className="inline-flex gap-1" title={c.formacoes.map((f) => `${f.nome}: ${f.relatorio && f.lista ? "concluída" : "pendente"}`).join("\n")}>
                        {c.formacoes.map((f) => (
                          <span key={f.nome} className={`h-3 w-6 rounded-full ${f.relatorio && f.lista ? "bg-emerald-500" : "bg-black/10"}`} />
                        ))}
                      </span>
                      <span className="ml-2 text-xs text-brand-dark/70">{c.concluidas} de {c.total}</span>
                    </td>
                    <td className="px-4 py-3">
                      {c.liberado ? <Selo texto="Liberado" fundo="#E3F4EA" cor="#17613B" icone={<CheckIcon className="h-3.5 w-3.5" />} />
                        : c.pode_liberar ? <Selo texto="Pronto para liberar" fundo="#FFF3CC" cor="#6E4B00" icone={<AwardIcon className="h-3.5 w-3.5" />} />
                        : <Selo texto="Aguardando requisitos" fundo="#EEF0EE" cor="#6B746E" icone={<RelogioIcon />} />}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {c.pode_liberar && (
                        <MenuAcoes rotulo={c.nome} itens={[
                          { rotulo: "Ver certificado", onClick: () => setAberto(c) },
                          { rotulo: "Liberar certificado", oculto: c.liberado, onClick: () => liberar(c, true) },
                          { rotulo: "Retirar liberação", oculto: !c.liberado, perigo: true, onClick: () => liberar(c, false) },
                        ]} />
                      )}
                    </td>
                  </tr>
                ))}
                {filtrada.length === 0 && (
                  <tr><td colSpan={5} className="px-4 py-6 text-center text-brand-dark/60">Nenhum coordenador encontrado.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
        {!carregando && !erro && (
          <Paginacao pagina={paginaAtual} total={filtrada.length} porPagina={porPagina} onChange={setPagina} onChangePorPagina={(v) => { setPorPagina(v); setPagina(1); }} />
        )}
      </div>

      {aberto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setAberto(null)}>
          <div className="max-h-full w-full max-w-5xl overflow-auto rounded-2xl bg-white p-4" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex justify-end gap-2">
              <button type="button" onClick={() => window.print()} className="rounded-lg bg-brand px-4 py-2 text-sm font-bold text-white hover:bg-brand-dark">Baixar / imprimir (PDF)</button>
              <button type="button" onClick={() => setAberto(null)} className="rounded-lg border border-black/10 px-4 py-2 text-sm font-semibold">Fechar</button>
            </div>
            <div className="space-y-3">
              <CertificadoView dados={aberto} />
              <VersoCertificado />
            </div>
            <ImpressaoCertificado dados={aberto} />
          </div>
        </div>
      )}
    </div>
  );
}
