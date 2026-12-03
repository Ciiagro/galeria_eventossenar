"use client";

import { useEffect, useState } from "react";
import { AdminGuard } from "@/components/AdminGuard";
import { TituloPagina, Indicador } from "@/components/TituloPagina";
import { apiGet, apiPost } from "@/lib/api";
import { CalendarIcon, UserIcon, MapPinIcon } from "@/components/icons";

type Pedido = {
  id: string;
  municipio_id: number;
  municipio_nome?: string | null;
  documento: string;
  motivo?: string | null;
  status: "pendente" | "liberado" | "negado";
  pedido_por_nome?: string | null;
  pedido_em: string;
  decidido_por_nome?: string | null;
  decidido_em?: string | null;
  valido_ate?: string | null;
  resposta?: string | null;
};

const dataBR = (d?: string | null) => (d ? d.slice(0, 10).split("-").reverse().join("/") : "");
const nomeDoc = (n: string) => n.replace("Relatório de Formação", "Relatório");

export default function LiberacoesPage() {
  return (
    <AdminGuard>
      <Liberacoes />
    </AdminGuard>
  );
}

function Liberacoes() {
  const [pedidos, setPedidos] = useState<Pedido[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aba, setAba] = useState<"pendente" | "decididos">("pendente");
  const [dias, setDias] = useState<Record<string, number>>({});
  const [resposta, setResposta] = useState<Record<string, string>>({});
  const [salvando, setSalvando] = useState<string | null>(null);

  function carregar() {
    apiGet("/api/admin/liberacoes").then(setPedidos).catch((e) => setErro(e.message));
  }
  useEffect(carregar, []);

  async function decidir(p: Pedido, acao: "liberar" | "negar") {
    setSalvando(p.id);
    setErro(null);
    try {
      await apiPost("/api/admin/liberacoes/decidir", { id: p.id, acao, dias: dias[p.id] ?? 7, resposta: resposta[p.id] ?? "" });
      window.dispatchEvent(new Event("liberacoes-atualizadas"));
      carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível salvar a decisão.");
    } finally {
      setSalvando(null);
    }
  }

  const pendentes = (pedidos ?? []).filter((p) => p.status === "pendente");
  const decididos = (pedidos ?? []).filter((p) => p.status !== "pendente");
  const lista = aba === "pendente" ? pendentes : decididos;

  return (
    <div className="p-3 sm:p-5">
      <div className="rounded-2xl border border-black/5 bg-white p-4 shadow-sm sm:p-5">
        <TituloPagina
          descricao="O prazo do documento terminou e o coordenador pediu para enviar mesmo assim. Você libera por alguns dias ou nega."
          acao={<Indicador valor={pendentes.length} rotulo={pendentes.length === 1 ? "pedido" : "pedidos"} alerta={pendentes.length > 0} />}
        >
          Liberações de envio
        </TituloPagina>

        <div className="mt-4 flex gap-1 border-b border-black/10">
          {([["pendente", `Pedidos (${pendentes.length})`], ["decididos", `Já decididos (${decididos.length})`]] as const).map(([valor, rotulo]) => (
            <button
              key={valor}
              onClick={() => setAba(valor)}
              className={`-mb-px border-b-2 px-4 py-2 text-sm font-semibold ${aba === valor ? "border-brand-light text-brand-light" : "border-transparent text-brand-dark/70 hover:text-brand-dark"}`}
            >
              {rotulo}
            </button>
          ))}
        </div>

        {erro && <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{erro}</p>}
        {!pedidos && !erro && <p className="mt-4 text-sm text-brand-dark/75">Carregando...</p>}
        {pedidos && lista.length === 0 && (
          <p className="mt-4 rounded-xl border border-dashed border-black/10 p-6 text-center text-sm text-brand-dark/75">
            {aba === "pendente" ? "Nenhum pedido esperando decisão." : "Nenhuma decisão ainda."}
          </p>
        )}

        <div className="mt-4 space-y-3">
          {lista.map((p) => (
            <article key={p.id} className={`rounded-xl border border-l-[5px] bg-white px-4 py-3 shadow-sm ${p.status === "liberado" ? "border-[#BFE3CC] border-l-[#1E7A3E]" : p.status === "negado" ? "border-[#F2B8B8] border-l-[#D64545]" : "border-black/10 border-l-[#E0A100]"}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-brand-dark">{nomeDoc(p.documento)}</h2>
                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[0.8125rem] text-brand-dark/80">
                    <span className="inline-flex items-center gap-1.5 font-semibold"><MapPinIcon className="h-4 w-4" />{p.municipio_nome ?? `Município ${p.municipio_id}`}</span>
                    {p.pedido_por_nome && <span className="inline-flex items-center gap-1.5"><UserIcon className="h-4 w-4" />{p.pedido_por_nome}</span>}
                    <span className="inline-flex items-center gap-1.5"><CalendarIcon className="h-4 w-4" />Pedido em {dataBR(p.pedido_em)}</span>
                  </div>
                </div>
                {p.status !== "pendente" && (
                  <span className={`rounded-full px-3 py-1 text-xs font-bold ${p.status === "liberado" ? "bg-[#DDF3E4] text-[#17613B]" : "bg-[#FDE2E2] text-[#9B1C1C]"}`}>
                    {p.status === "liberado" ? `Liberado até ${dataBR(p.valido_ate)}` : "Negado"}
                  </span>
                )}
              </div>

              {p.motivo && (
                <p className="mt-2 rounded-lg bg-black/[0.03] px-3 py-2 text-sm text-brand-dark/90"><b>Motivo:</b> {p.motivo}</p>
              )}

              {p.status === "pendente" ? (
                <div className="mt-3 flex flex-wrap items-end gap-3">
                  <label className="text-xs font-semibold text-brand-dark/80">
                    Liberar por
                    <span className="mt-1 flex items-center gap-1.5">
                      <input
                        type="number" min={1} max={60}
                        value={dias[p.id] ?? 7}
                        onChange={(e) => setDias((d) => ({ ...d, [p.id]: Number(e.target.value) }))}
                        className="w-16 rounded-lg border border-black/10 px-2 py-1.5 text-sm font-normal"
                      />
                      <span className="font-normal">dias</span>
                    </span>
                  </label>
                  <label className="min-w-[14rem] flex-1 text-xs font-semibold text-brand-dark/80">
                    Recado para o coordenador (opcional)
                    <input
                      value={resposta[p.id] ?? ""}
                      onChange={(e) => setResposta((r) => ({ ...r, [p.id]: e.target.value }))}
                      maxLength={400}
                      className="mt-1 w-full rounded-lg border border-black/10 px-3 py-1.5 text-sm font-normal"
                    />
                  </label>
                  <div className="flex gap-2">
                    <button onClick={() => decidir(p, "liberar")} disabled={salvando === p.id} className="h-9 rounded-lg bg-[#2F9E62] px-4 text-sm font-bold text-white hover:brightness-110 disabled:opacity-50">Liberar</button>
                    <button onClick={() => decidir(p, "negar")} disabled={salvando === p.id} className="h-9 rounded-lg bg-black/5 px-4 text-sm font-semibold text-brand-dark hover:bg-black/10 disabled:opacity-50">Negar</button>
                  </div>
                </div>
              ) : (
                <p className="mt-2 text-xs text-brand-dark/70">
                  Decidido por {p.decidido_por_nome ?? "—"}{p.decidido_em ? ` em ${dataBR(p.decidido_em)}` : ""}{p.resposta ? ` · “${p.resposta}”` : ""}
                </p>
              )}
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
