"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { usePerfil } from "@/lib/usePerfil";
import { apiGet } from "@/lib/api";
import { TituloPagina } from "@/components/TituloPagina";
import { BarraFiltros, CampoBusca, CLASSE_SELECT } from "@/components/Filtros";
import { normalizarTexto } from "@/components/DocumentoUI";
import { FotoCoordenador } from "@/components/FotoCoordenador";
import { Ordem, Pilula, RodapeTabela, Th, ordenar } from "@/components/TabelaCoordenadores";
import { mascaraTelefone } from "@/lib/mascaras";
import { MailIcon, MapPinIcon } from "@/components/icons";

type Coord = {
  user_id: string; nome: string; email: string; telefone1?: string | null; telefone2?: string | null; municipio: string;
  adesao_status: "sem_ficha" | "rascunho" | "enviada" | "aprovada"; compromisso_em: string | null;
};

const ADESAO = {
  sem_ficha: { texto: "Sem adesão", cor: "#4A453A", fundo: "#EFEDE4" },
  rascunho: { texto: "Preenchendo", cor: "#6E4B00", fundo: "#FFF3CC" },
  enviada: { texto: "Aguardando aprovação", cor: "#0F4C85", fundo: "#E2EFFB" },
  aprovada: { texto: "Aprovada", cor: "#17613B", fundo: "#E3F4EA" },
};

const POR_PAGINA = 10;

// Apoiador de Relatórios: só consulta os coordenadores dos municípios dele (o servidor filtra)
export default function MeusCoordenadoresPage() {
  const { perfil, carregando } = usePerfil();
  const router = useRouter();
  const permitido = perfil?.role === "apoiador_relatorios";
  useEffect(() => { if (!carregando && !permitido) router.replace("/"); }, [carregando, permitido, router]);
  if (carregando || !permitido) return null;
  return <MeusCoordenadores />;
}

function MeusCoordenadores() {
  const [lista, setLista] = useState<Coord[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [busca, setBusca] = useState("");
  const [municipio, setMunicipio] = useState("");
  const [ordem, setOrdem] = useState<Ordem | undefined>(undefined);
  const [pagina, setPagina] = useState(1);

  useEffect(() => {
    apiGet("/api/apoio/coordenadores")
      .then((r) => setLista(Array.isArray(r) ? r : []))
      .catch((e) => setErro(e?.message || "Não foi possível carregar."))
      .finally(() => setCarregando(false));
  }, []);
  useEffect(() => { setPagina(1); }, [busca, municipio]);

  const municipios = [...new Set(lista.map((c) => c.municipio).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt"));
  const termo = normalizarTexto(busca.trim());
  const filtrados = ordenar(
    lista.filter((c) => (!municipio || c.municipio === municipio) && (!termo || normalizarTexto(`${c.nome} ${c.email} ${c.municipio}`).includes(termo))),
    ordem,
    (c, col) => (col === "nome" ? c.nome : col === "email" ? c.email : col === "adesao" ? ADESAO[c.adesao_status].texto : c.municipio),
  );

  return (
    <div className="max-w-[112.5rem] p-4 sm:p-8">
      <TituloPagina descricao="Coordenadores dos municípios aos quais você está vinculado.">Coordenadores</TituloPagina>

      {carregando ? (
        <p className="mt-5 text-sm text-brand-dark/75">Carregando...</p>
      ) : erro ? (
        <p className="mt-5 text-sm text-red-700">{erro}</p>
      ) : (
        <>
          <BarraFiltros
            className="mt-4 rounded-2xl bg-white/70 p-3 shadow-sm ring-1 ring-black/5"
            colunas="grid-cols-1 sm:grid-cols-[minmax(0,1fr)_16rem]"
            mostrarLimpar={Boolean(busca.trim()) || Boolean(municipio)}
            onLimpar={() => { setBusca(""); setMunicipio(""); }}
            resumo={busca.trim() || municipio ? `${filtrados.length} de ${lista.length}` : undefined}
          >
            <CampoBusca value={busca} onChange={setBusca} placeholder="Pesquisar por nome, e-mail ou município..." ariaLabel="Pesquisar coordenadores" />
            <select aria-label="Filtrar por município" value={municipio} onChange={(e) => setMunicipio(e.target.value)} className={CLASSE_SELECT}>
              <option value="">Município: todos</option>
              {municipios.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </BarraFiltros>

          {filtrados.length === 0 ? (
            <div className="mt-3 rounded-xl border border-dashed border-black/10 p-6 text-center text-sm text-brand-dark/75">Nenhum coordenador encontrado.</div>
          ) : (
            <div className="mt-3 overflow-hidden rounded-2xl border border-black/5 bg-white shadow-lg shadow-black/10">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[var(--tab-fundo,#E8E6FA)]">
                    <tr>
                      <Th col="nome" ordem={ordem} onOrdem={setOrdem}>Coordenador</Th>
                      <Th col="email" ordem={ordem} onOrdem={setOrdem}>E-mail e telefone</Th>
                      <Th col="municipio" ordem={ordem} onOrdem={setOrdem}>Município</Th>
                      <Th col="adesao" ordem={ordem} onOrdem={setOrdem}>Adesão</Th>
                      <Th>Termo de compromisso</Th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/[0.07]">
                    {filtrados.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA).map((c) => (
                      <tr key={c.user_id}>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-3">
                            <FotoCoordenador userId={c.user_id} nome={c.nome} />
                            <span className="font-bold text-brand-dark">{c.nome}</span>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <span className="flex items-start gap-1.5 [overflow-wrap:anywhere] text-brand-dark"><MailIcon className="h-4 w-4 shrink-0 text-brand-light" />{c.email || "—"}</span>
                          <span className="block text-xs text-brand-dark/65">
                            {[c.telefone1, c.telefone2].filter(Boolean).map((t) => mascaraTelefone(t as string)).join(" · ") || "—"}
                          </span>
                        </td>
                        <td className="px-3 py-3 font-medium"><span className="inline-flex items-center gap-1.5"><MapPinIcon className="h-4 w-4 shrink-0 text-brand-light" />{c.municipio || "—"}</span></td>
                        <td className="px-3 py-3"><Pilula {...ADESAO[c.adesao_status]} /></td>
                        <td className="px-3 py-3">
                          {c.compromisso_em
                            ? <Pilula texto={`Assinado em ${new Date(c.compromisso_em).toLocaleDateString("pt-BR")}`} fundo="#E3F4EA" cor="#17613B" />
                            : <Pilula texto="Pendente" fundo="#FFF3CC" cor="#6E4B00" />}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="border-t border-black/5"><RodapeTabela pagina={pagina} total={filtrados.length} porPagina={POR_PAGINA} onChange={setPagina} /></div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
