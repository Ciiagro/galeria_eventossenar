"use client";

import { useEffect, useMemo, useState } from "react";
import { apiGet } from "@/lib/api";
import { AdminGuard } from "@/components/AdminGuard";
import { TituloPagina, Indicador } from "@/components/TituloPagina";

type Registro = {
  id: number;
  criado_em: string;
  usuario_nome: string | null;
  acao: string;
  entidade: string | null;
  entidade_id: string | null;
  detalhes: Record<string, unknown> | null;
  ip: string | null;
};

const ROTULO_ENTIDADE: Record<string, string> = {
  municipio: "Município", projeto: "Projeto", ciclo: "Edição", escola: "Escola", documento: "Documento",
  usuario: "Usuário", comunicado: "Comunicado",
};

const norm = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

function resumoDetalhes(d: Registro["detalhes"]) {
  if (!d) return "";
  return Object.entries(d)
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : String(v)}`)
    .join(" · ");
}

export default function AuditoriaPage() {
  return (
    <AdminGuard>
      <Auditoria />
    </AdminGuard>
  );
}

function Auditoria() {
  const [dados, setDados] = useState<Registro[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");

  useEffect(() => {
    setDados(null);
    const q = new URLSearchParams();
    if (de) q.set("de", de);
    if (ate) q.set("ate", ate);
    apiGet(`/api/admin/auditoria${q.toString() ? `?${q}` : ""}`)
      .then((r: { registros?: Registro[] }) => { setDados(r.registros ?? []); setErro(null); })
      .catch((e: Error) => setErro(e.message));
  }, [de, ate]);

  const lista = useMemo(() => {
    const termo = norm(busca.trim());
    return (dados ?? []).filter((r) => !termo || norm(`${r.usuario_nome ?? ""} ${r.acao} ${r.entidade ?? ""} ${resumoDetalhes(r.detalhes)}`).includes(termo));
  }, [dados, busca]);

  return (
    <div className="p-3 sm:p-5">
      <div className="rounded-2xl border border-black/5 bg-white p-4 shadow-sm sm:p-5">
        <TituloPagina
          descricao="Quem fez o quê no sistema: entradas (login), exclusões e mudanças de acesso. Os registros não podem ser alterados nem apagados."
          acao={<Indicador valor={lista.length} rotulo={lista.length === 1 ? "registro" : "registros"} />}
        >
          Registro de atividades
        </TituloPagina>

        <div className="mt-4 flex flex-wrap items-end gap-3">
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar pessoa, ação ou item..."
            className="min-w-[220px] flex-1 rounded-lg border border-black/10 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-light/30"
          />
          <label className="text-xs font-semibold text-brand-dark/70">De
            <input type="date" value={de} onChange={(e) => setDe(e.target.value)} className="mt-1 block rounded-lg border border-black/10 bg-white px-3 py-2 text-sm font-normal text-brand-dark" />
          </label>
          <label className="text-xs font-semibold text-brand-dark/70">Até
            <input type="date" value={ate} onChange={(e) => setAte(e.target.value)} className="mt-1 block rounded-lg border border-black/10 bg-white px-3 py-2 text-sm font-normal text-brand-dark" />
          </label>
        </div>

        {erro && <div className="mt-4 rounded-xl bg-status-pendente/10 px-4 py-2.5 text-sm text-status-pendente" role="alert">{erro}</div>}
        {!erro && dados === null && <p className="mt-4 text-sm text-brand-dark/60">Carregando…</p>}
        {!erro && dados !== null && lista.length === 0 && (
          <p className="mt-4 rounded-xl border-2 border-dashed border-black/10 p-8 text-center text-sm text-brand-dark/75">Nenhuma atividade registrada com esses filtros.</p>
        )}

        {lista.length > 0 && (
          <div className="mt-4 overflow-x-auto rounded-xl border border-black/10">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="bg-[color-mix(in_srgb,var(--tab-cor,#1E4632)_68%,black)] text-white">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Quando</th>
                  <th className="px-4 py-2.5 font-semibold">Quem</th>
                  <th className="px-4 py-2.5 font-semibold">O que fez</th>
                  <th className="px-4 py-2.5 font-semibold">Item</th>
                  <th className="px-4 py-2.5 font-semibold">Detalhes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/5">
                {lista.map((r) => (
                  <tr key={r.id} className="align-top hover:bg-[var(--tab-fundo,#F3F9F5)]">
                    <td className="whitespace-nowrap px-4 py-2.5 tabular-nums text-brand-dark/80">{quando(r.criado_em)}</td>
                    <td className="px-4 py-2.5 font-semibold text-brand-dark">{r.usuario_nome || "—"}</td>
                    <td className="px-4 py-2.5 text-brand-dark">{r.acao}</td>
                    <td className="px-4 py-2.5 text-brand-dark/80">{r.entidade ? (ROTULO_ENTIDADE[r.entidade] ?? r.entidade) : "—"}</td>
                    <td className="max-w-[320px] break-words px-4 py-2.5 text-xs text-brand-dark/65">{resumoDetalhes(r.detalhes) || (r.ip ? `IP ${r.ip}` : "")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {dados !== null && dados.length >= 1000 && <p className="mt-2 text-xs text-brand-dark/60">Mostrando os 1.000 registros mais recentes. Use as datas para ver períodos mais antigos.</p>}
      </div>
    </div>
  );
}
