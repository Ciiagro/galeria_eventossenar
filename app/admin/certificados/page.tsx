"use client";

import { useEffect, useState } from "react";
import { Paginacao } from "@/components/Paginacao";
import { TituloPagina, Indicador } from "@/components/TituloPagina";
import { AdminGuard } from "@/components/AdminGuard";
import { apiGet, apiPost } from "@/lib/api";
import { MenuAcoes, Pilula } from "@/components/TabelaCoordenadores";
import { CertificadoView, CSS_IMPRESSAO_CERTIFICADO } from "@/components/CertificadoView";

type Formacao = { nome: string; relatorio: boolean; lista: boolean };
type Coord = {
  user_id: string; nome: string; email?: string; municipio: string; formacoes: Formacao[]; concluidas: number; total: number;
  pode_liberar: boolean; liberado: boolean; carga_horaria: number; edicao?: string | null; data_conclusao?: string | null;
};

export default function CertificadosAdminPage() {
  return (
    <AdminGuard>
      <Certificados />
    </AdminGuard>
  );
}

function Certificados() {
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

  return (
    <div className="max-w-[112.5rem] p-4 sm:p-8">
      <style>{CSS_IMPRESSAO_CERTIFICADO}</style>
      <div className="rounded-2xl border border-black/5 bg-white p-4 shadow-sm sm:p-5">
        <TituloPagina
          descricao="Quando o coordenador conclui as 4 formações (relatório e lista de presença enviados), você libera o certificado de 32 horas."
          acao={<Indicador valor={liberados} rotulo="certificados liberados" />}
        >Certificados</TituloPagina>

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
                  <th className="px-4 py-3">Coordenador</th>
                  <th className="px-4 py-3">Município</th>
                  <th className="px-4 py-3">Formações</th>
                  <th className="px-4 py-3">Certificado</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-black/5">
                {daPagina.map((c) => (
                  <tr key={c.user_id}>
                    <td className="px-4 py-3"><p className="font-semibold text-brand-dark">{c.nome}</p>{c.email && <p className="text-[0.6875rem] leading-tight text-brand-dark/55">{c.email}</p>}</td>
                    <td className="px-4 py-3">{c.municipio}</td>
                    <td className="px-4 py-3">
                      <span className="inline-flex gap-1" title={c.formacoes.map((f) => `${f.nome}: ${f.relatorio && f.lista ? "concluída" : "pendente"}`).join("\n")}>
                        {c.formacoes.map((f) => (
                          <span key={f.nome} className={`h-3 w-6 rounded-full ${f.relatorio && f.lista ? "bg-emerald-500" : "bg-black/10"}`} />
                        ))}
                      </span>
                      <span className="ml-2 text-xs text-brand-dark/70">{c.concluidas} de {c.total}</span>
                    </td>
                    <td className="px-4 py-3">
                      {c.liberado ? <Pilula texto="Liberado" fundo="#E3F4EA" cor="#17613B" />
                        : c.pode_liberar ? <Pilula texto="Pronto para liberar" fundo="#FFF3CC" cor="#6E4B00" />
                        : <Pilula texto="Aguardando formações" fundo="#EEF0EE" cor="#6B746E" />}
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
            <CertificadoView dados={aberto} />
          </div>
        </div>
      )}
    </div>
  );
}
