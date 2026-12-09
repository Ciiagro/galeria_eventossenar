"use client";

import { useEffect, useState } from "react";
import { TituloPagina, Indicador } from "@/components/TituloPagina";
import { AdminGuard } from "@/components/AdminGuard";
import { apiGet, apiPost } from "@/lib/api";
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
          onChange={(e) => setBusca(e.target.value)}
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
                </tr>
              </thead>
              <tbody className="divide-y divide-black/5">
                {filtrada.map((c) => (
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
                      {c.liberado ? (
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-emerald-700">Liberado</span>
                          <button type="button" onClick={() => setAberto(c)} className="rounded-lg border border-black/10 px-3 py-1.5 text-xs font-semibold hover:bg-black/[0.03]">Ver</button>
                          <button type="button" disabled={salvando === c.user_id} onClick={() => liberar(c, false)} className="rounded-lg border border-black/10 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50">Retirar</button>
                        </span>
                      ) : c.pode_liberar ? (
                        <button type="button" disabled={salvando === c.user_id} onClick={() => liberar(c, true)} className="rounded-lg bg-brand px-3 py-1.5 text-xs font-bold text-white hover:bg-brand-dark disabled:opacity-60">Liberar certificado</button>
                      ) : (
                        <span className="text-xs font-semibold text-brand-dark/50">Aguardando formações</span>
                      )}
                    </td>
                  </tr>
                ))}
                {filtrada.length === 0 && (
                  <tr><td colSpan={4} className="px-4 py-6 text-center text-brand-dark/60">Nenhum coordenador encontrado.</td></tr>
                )}
              </tbody>
            </table>
          </div>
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
