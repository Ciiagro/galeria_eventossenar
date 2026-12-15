"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { TituloPagina } from "@/components/TituloPagina";
import { usePerfil } from "@/lib/usePerfil";
import { apiGet, apiPost, API_BASE } from "@/lib/api";
import { mascaraCpf, mascaraTelefone } from "@/lib/mascaras";
import { FileTextIcon, LogoutIcon, PencilIcon, TrashIcon } from "@/components/icons";
import { supabaseBrowser } from "@/lib/supabaseBrowserClient";

type Professor = { id: string; escola_id: string; escola: string; nome: string; cpf: string; email: string | null; contato: string | null; saiu_em?: string | null };
type Formacao = { formacao: number; data: string | null; instrutor: string | null };
type Dados = { professores: Professor[]; formacoes: Formacao[]; presencas: { professor_id: string; formacao: number }[]; cotas: Record<string, number>; validadas: number[]; coordenador?: { nome?: string | null; email?: string | null; telefone?: string | null } | null };
type Escola = { id: string; nome: string };

const FORMACOES = [1, 2, 3, 4];
// ícones pequenos (traço) das linhas da tabela
const IC_USUARIO = "M12 12a4 4 0 100-8 4 4 0 000 8zM4 20c0-3.5 3.6-6 8-6s8 2.5 8 6";
const IC_EMAIL = "M4 6h16v12H4zM4 7l8 6 8-6";
const IC_TELEFONE = "M6 3h3l2 5-2 1.5a11 11 0 005.5 5.5L16 13l5 2v3a2 2 0 01-2 2A16 16 0 014 5a2 2 0 012-2z";
const IC_ESCOLA = "M3 10l9-6 9 6M5 10v9h14v-9M9 19v-5h6v5";
const IcLinha = ({ d, className = "h-4 w-4" }: { d: string; className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const VAZIO = { id: "", nome: "", cpf: "", email: "", escola_id: "", contato: "" };
const ENTRADA = "w-full rounded-lg border border-[#CFE6DC] bg-white px-3 py-2 text-sm text-brand-dark focus:border-[#0FA678] focus:outline-none";
const BOTAO = "rounded-lg bg-[#0B8F6A] px-4 py-2 text-sm font-bold text-white disabled:opacity-50";
const BOTAO_CLARO = "rounded-lg border border-[#CFE6DC] bg-white px-3 py-2 text-sm font-semibold text-brand-dark disabled:opacity-50";
const dataBr = (d: string | null | undefined) => (d ? d.split("-").reverse().join("/") : "");

const IMPRESSAO = `
.folha-frequencia { display: none; }
@media print {
  @page { size: A4 landscape; margin: 10mm; }
  body > *:not(.folha-frequencia) { display: none !important; }
  html, body { background: #fff !important; }
  .folha-frequencia { display: block; color: #111; font-size: 10px; }
  .folha-frequencia .topo { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 8px; }
  .folha-frequencia .topo img { height: 14mm; width: auto; }
  .folha-frequencia .topo h1 { flex: 1; text-align: center; }
  .folha-frequencia h1 { margin: 0 0 4px; font-size: 16px; }
  .folha-frequencia p { margin: 0 0 8px; font-size: 11px; }
  .folha-frequencia table { width: 100%; border-collapse: collapse; }
  .folha-frequencia th, .folha-frequencia td { border: 1px solid #555; padding: 4px 5px; text-align: left; }
  .folha-frequencia td { height: 22px; }
  .folha-frequencia tr { break-inside: avoid; }
}
`;

const POR_PAGINA = 10;

// Ícones só desta página
const Icone = ({ d, className = "h-5 w-5" }: { d: string; className?: string }) => (
  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d={d} />
  </svg>
);
const FORMATURA = "M22 9L12 4 2 9l10 5 10-5zM6 11v5c3 3 9 3 12 0v-5M22 9v6";
const LISTA = "M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01";
const IMPRESSORA = "M6 9V3h12v6M6 18H3v-7h18v7h-3M6 14h12v7H6z";

async function apiExcluir(caminho: string) {
  const { data } = await supabaseBrowser.auth.getSession();
  const res = await fetch(API_BASE + caminho, { method: "DELETE", headers: { Authorization: `Bearer ${data.session?.access_token ?? ""}` } });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Erro ${res.status}`);
}

// Coordenador: cadastra os professores uma vez, gera a lista de cada formação e marca quem veio.
export default function FrequenciaPage() {
  const { perfil, carregando } = usePerfil();
  const [dados, setDados] = useState<Dados | null>(null);
  const [escolas, setEscolas] = useState<Escola[]>([]);
  const [aba, setAba] = useState(1); // 1 a 4 = formação; 0 = resumo
  const [filtroEscola, setFiltroEscola] = useState("");
  const [pagina, setPagina] = useState(1);
  const [form, setForm] = useState(VAZIO);
  const [data, setData] = useState("");
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [imprimindo, setImprimindo] = useState(false);

  const coordenador = perfil?.role === "municipio";
  const validador = perfil?.role === "apoiador_relatorios" || perfil?.role === "admin";
  const [municipios, setMunicipios] = useState<{ id: number; nome: string }[]>([]);
  const [escolhido, setEscolhido] = useState<number | null>(null);
  const municipio = coordenador ? perfil.municipio_id : validador ? escolhido : null;
  const nomeMunicipio = coordenador ? perfil.municipio_nome : municipios.find((m) => m.id === escolhido)?.nome;
  const validada = aba > 0 && Boolean(dados?.validadas?.includes(aba));
  const travada = !coordenador || validada;

  useEffect(() => {
    if (!validador) return;
    apiGet("/api/frequencia/municipios")
      .then((l: { id: number; nome: string }[]) => setMunicipios(l))
      .catch(() => setErro("Não consegui carregar os municípios."));
  }, [validador]);

  const carregar = useCallback(async () => {
    try {
      setDados(await apiGet(`/api/frequencia?municipio_id=${municipio}`));
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível carregar.");
    }
  }, [municipio]);

  useEffect(() => {
    if (!municipio) return;
    setDados(null); setEscolas([]); setFiltroEscola(""); setErro("");
    carregar();
    apiGet(`/api/escolas?municipio_id=${municipio}&participantes=1`).then(setEscolas).catch(() => setErro("Não consegui carregar as escolas."));
  }, [municipio, carregar]);

  const atual = dados?.formacoes.find((f) => f.formacao === aba);
  useEffect(() => { setData(atual?.data ?? ""); }, [aba, atual?.data]);
  useEffect(() => { setAviso(""); }, [aba]);
  useEffect(() => { setPagina(1); }, [filtroEscola]);

  useEffect(() => {
    if (!imprimindo) return;
    const fim = () => setImprimindo(false);
    window.addEventListener("afterprint", fim);
    const t = setTimeout(() => window.print(), 100);
    return () => { clearTimeout(t); window.removeEventListener("afterprint", fim); };
  }, [imprimindo]);

  const ativos = (dados?.professores ?? []).filter((p) => !p.saiu_em);
  // quem saiu só aparece nas formações em que teve presença (e no Resumo)
  const lista = (dados?.professores ?? []).filter((p) => (!filtroEscola || p.escola_id === filtroEscola) && (aba === 0 || !p.saiu_em || Boolean(dados?.presencas.some((x) => x.professor_id === p.id && x.formacao === aba))));
  const presente = (id: string, formacao: number) => Boolean(dados?.presencas.some((x) => x.professor_id === id && x.formacao === formacao));
  const hoje = new Date().toLocaleDateString("en-CA");
  const jaAconteceu = (n: number) => { const d = dados?.formacoes.find((f) => f.formacao === n)?.data; return Boolean(d && d <= hoje); };

  const dataDa = (n: number) => dados?.formacoes.find((f) => f.formacao === n)?.data ?? "";
  const cota = (escolaId: string) => dados?.cotas?.[escolaId] ?? 0;
  const cadastrados = (escolaId: string) => ativos.filter((p) => p.escola_id === escolaId && p.id !== form.id).length;

  async function executar(acao: () => Promise<unknown>, mensagem = "") {
    setErro(""); setAviso(""); setSalvando(true);
    try {
      await acao();
      await carregar();
      setAviso(mensagem);
      return true;
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível salvar.");
      return false;
    } finally {
      setSalvando(false);
    }
  }

  async function salvarProfessor(ev: React.FormEvent) {
    ev.preventDefault();
    const escola = form.escola_id;
    if (await executar(() => apiPost("/api/frequencia/professor", form), "Professor salvo.")) setForm({ ...VAZIO, escola_id: escola });
  }

  // A data de cada formação é salva sozinha ao sair do campo
  async function salvarFormacao(valor: string) {
    if (valor === (atual?.data ?? "")) return;
    const nova = { formacao: aba, data: valor || null, instrutor: null };
    setErro("");
    setDados((d) => d && ({ ...d, formacoes: [...d.formacoes.filter((f) => f.formacao !== nova.formacao), nova] }));
    try {
      await apiPost("/api/frequencia/formacao", nova);
      setAviso(`Data da ${aba}ª Formação salva.`);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível salvar a data.");
    }
  }

  const totalPaginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
  const paginaAtual = Math.min(pagina, totalPaginas);
  const visiveis = lista.slice((paginaAtual - 1) * POR_PAGINA, paginaAtual * POR_PAGINA);

  // marca (ou desmarca) todos os professores da lista, respeitando o filtro de escola
  const todosMarcados = aba > 0 && lista.length > 0 && lista.every((p) => presente(p.id, aba));
  async function marcarTodos(marcado: boolean) {
    const ids = lista.map((p) => p.id);
    setErro("");
    const antes = dados?.presencas ?? [];
    setDados((d) => d && ({
      ...d,
      presencas: [...d.presencas.filter((x) => !(x.formacao === aba && ids.includes(x.professor_id))), ...(marcado ? ids.map((id) => ({ professor_id: id, formacao: aba })) : [])],
    }));
    try {
      await apiPost("/api/frequencia/presenca-lote", { professor_ids: ids, formacao: aba, presente: marcado });
    } catch (e) {
      setDados((d) => d && ({ ...d, presencas: antes }));
      setErro(e instanceof Error ? e.message : "Não foi possível salvar as presenças.");
    }
  }

  async function marcar(id: string, marcado: boolean) {
    setErro("");
    const trocar = (sim: boolean) => setDados((d) => d && ({
      ...d,
      presencas: [...d.presencas.filter((x) => !(x.professor_id === id && x.formacao === aba)), ...(sim ? [{ professor_id: id, formacao: aba }] : [])],
    }));
    trocar(marcado);
    try {
      await apiPost("/api/frequencia/presenca", { professor_id: id, formacao: aba, presente: marcado });
    } catch (e) {
      trocar(!marcado);
      setErro(e instanceof Error ? e.message : "Não foi possível salvar a presença.");
    }
  }

  return (
    <div className="max-w-[112.5rem] p-4 sm:p-8">
      <style>{IMPRESSAO}</style>
      <div className="rounded-2xl border border-black/5 bg-white p-4 shadow-sm sm:p-5">
        <TituloPagina semEnfeite descricao="Cadastre os professores, imprima a lista de cada formação e marque quem esteve presente.">Lista de frequência</TituloPagina>
      </div>

      {carregando ? null : !coordenador && !validador ? (
        <p className="mt-4 text-sm text-brand-dark/75">Esta página é para o coordenador e o Apoiador de Relatórios.</p>
      ) : (
        <div className="mt-4 space-y-4">
          {validador && (
            <select className={`${ENTRADA} sm:w-80`} aria-label="Município" value={escolhido ?? ""} onChange={(e) => setEscolhido(Number(e.target.value) || null)}>
              <option value="">Escolha o município…</option>
              {municipios.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
            </select>
          )}
          <p className="text-sm text-brand-dark">
            Município: <b>{nomeMunicipio}</b>{!coordenador && dados?.coordenador?.nome && <> · Coordenador(a): <b>{dados.coordenador.nome}</b>{dados.coordenador.email && <> · {dados.coordenador.email}</>}{dados.coordenador.telefone && <> · {dados.coordenador.telefone}</>}</>}
            {dados && <> · Professores cadastrados: <b>{ativos.length}</b> de <b>{Object.values(dados.cotas ?? {}).reduce((t, n) => t + n, 0)}</b></>}
          </p>
          {erro && <p role="alert" className="rounded-lg bg-[#FDE8E8] px-4 py-2 text-sm font-semibold text-[#9B1C1C]">{erro}</p>}
          {aviso && <p className="rounded-lg bg-[#E8F7EE] px-4 py-2 text-sm font-semibold text-[#1E7A43]">{aviso}</p>}

          {dados && escolas.length > 0 && (
            <details className="overflow-x-auto rounded-2xl border border-black/5 bg-white p-4 shadow-sm">
              <summary className="cursor-pointer font-bold text-brand-dark">Professores por escola</summary>
              <table className="mt-2 w-full min-w-[30rem] text-left text-sm">
                <thead>
                  <tr className="border-b border-black/10 text-brand-dark">
                    <th className="p-2">Escola</th><th className="p-2 text-center">Total</th><th className="p-2 text-center">Cadastrados</th><th className="p-2 text-center">Faltam</th>
                  </tr>
                </thead>
                <tbody>
                  {escolas.map((e) => {
                    const feitos = ativos.filter((p) => p.escola_id === e.id).length;
                    return (
                      <tr key={e.id} className="border-b border-black/5">
                        <td className="p-2">{e.nome}</td>
                        <td className="p-2 text-center">{cota(e.id)}</td>
                        <td className="p-2 text-center">{feitos}</td>
                        <td className="p-2 text-center font-semibold">{Math.max(cota(e.id) - feitos, 0)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </details>
          )}

          {coordenador && <form onSubmit={salvarProfessor} className="rounded-2xl border border-black/5 bg-white p-4 shadow-sm">
            <h2 className="mb-3 font-bold text-brand-dark">{form.id ? "Editar professor" : "Cadastrar professor"}</h2>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
              <input className={ENTRADA} placeholder="Nome do professor" required value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
              <input className={ENTRADA} placeholder="CPF" required inputMode="numeric" value={form.cpf} onChange={(e) => setForm({ ...form, cpf: mascaraCpf(e.target.value) })} />
              <input className={ENTRADA} placeholder="E-mail" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              <select className={ENTRADA} required value={form.escola_id} onChange={(e) => setForm({ ...form, escola_id: e.target.value })}>
                <option value="">Escola…</option>
                {escolas.map((e) => (
                  <option key={e.id} value={e.id} disabled={cadastrados(e.id) >= cota(e.id)}>
                    {e.nome} ({cadastrados(e.id)} de {cota(e.id)})
                  </option>
                ))}
              </select>
              <input className={ENTRADA} placeholder="Contato (telefone)" inputMode="tel" value={form.contato} onChange={(e) => setForm({ ...form, contato: mascaraTelefone(e.target.value) })} />
            </div>
            <div className="mt-3 flex gap-2">
              <button type="submit" className={BOTAO} disabled={salvando || !dados || Boolean(form.escola_id && cadastrados(form.escola_id) >= cota(form.escola_id))}>{form.id ? "Salvar alterações" : "Adicionar"}</button>
              {form.id && <button type="button" className={BOTAO_CLARO} onClick={() => setForm(VAZIO)}>Cancelar</button>}
              {form.escola_id && dados && (
                <span className="self-center text-sm text-brand-dark/75">
                  {cadastrados(form.escola_id) >= cota(form.escola_id)
                    ? `Limite da escola atingido (${cota(form.escola_id)}).`
                    : `Restam ${cota(form.escola_id) - cadastrados(form.escola_id)} vaga(s) nesta escola.`}
                </span>
              )}
            </div>
          </form>}

          <div className="rounded-2xl border border-black/5 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center gap-1.5">
              {[...FORMACOES, 0].map((n) => (
                <button key={n} type="button" aria-pressed={aba === n} onClick={() => setAba(n)}
                  className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-bold ${aba === n ? "border-[#0E6B4E] bg-[#0E6B4E] text-white" : "border-black/10 bg-[#F4F6F7] text-brand-dark"}`}>
                  {n ? <Icone d={FORMATURA} /> : <FileTextIcon className="h-5 w-5" />}
                  {n ? `${n}ª Formação${dataDa(n) ? ` · ${dataBr(dataDa(n)).slice(0, 5)}` : ""}` : "Resumo"}
                </button>
              ))}
              <div className="relative w-full sm:ml-auto sm:w-56">
                <Icone d={LISTA} className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-dark" />
                <select className={`${ENTRADA} rounded-xl py-2.5 pl-9`} aria-label="Filtrar por escola" value={filtroEscola} onChange={(e) => setFiltroEscola(e.target.value)}>
                  <option value="">Todas as escolas</option>
                  {escolas.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
                </select>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-3">
              {aba > 0 && (
                <label className="flex items-center gap-2 text-sm font-semibold text-brand-dark">
                  {coordenador ? "Data" : "Data da formação"}
                  <input type="date" disabled={travada} className={`${ENTRADA} w-auto`} value={data} onChange={(e) => { setData(e.target.value); if (coordenador) salvarFormacao(e.target.value); }} />
                </label>
              )}
              {validada && <span className="rounded-full bg-[#E3F3EA] px-3 py-1 text-xs font-bold text-[#0E6B4E]">✓ Ficha enviada e validada</span>}
              <button type="button" className={`${BOTAO} inline-flex items-center gap-2 sm:ml-auto`} disabled={lista.length === 0} onClick={() => setImprimindo(true)}>
                <Icone d={IMPRESSORA} className="h-4 w-4" />{aba > 0 ? "Imprimir lista" : "Imprimir resumo"}
              </button>
            </div>

            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-black/10 text-xs uppercase text-brand-dark/60">
                  <tr>
                    <th className="px-2 py-2">Professor</th><th className="px-2 py-2">Contato</th><th className="px-2 py-2">Escola</th>
                    {aba ? <th className="px-2 py-2 text-center">
                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                        {!travada && <input type="checkbox" className="h-4 w-4 accent-[#0E6B4E]" aria-label="Selecionar todos" checked={todosMarcados} onChange={(e) => marcarTodos(e.target.checked)} />}
                        Presente
                      </label>
                    </th> : FORMACOES.map((n) => <th key={n} className="px-2 py-2 text-center">{n}ª<span className="block font-normal">{dataBr(dataDa(n)).slice(0, 5)}</span></th>)}
                    <th className="px-2 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {lista.length === 0 && <tr><td colSpan={8} className="p-4 text-center text-brand-dark/70">{!municipio ? "Escolha o município acima." : dados ? "Nenhum professor cadastrado." : "Carregando…"}</td></tr>}
                  {visiveis.map((p) => (
                    <tr key={p.id} className="border-b border-black/5">
                      <td className="px-2 py-2.5"><span className="flex items-center gap-2 font-semibold"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#E3F3EA] text-[#0E6B4E]"><IcLinha d={IC_USUARIO} /></span><span>{p.nome}{p.saiu_em && <span className="ml-2 rounded-full bg-[#FFF3CC] px-2 py-0.5 text-[0.65rem] font-bold text-[#6E4B00]">Saiu</span>}</span></span><span className="ml-9 block text-xs text-brand-dark/60">{mascaraCpf(p.cpf)}</span></td>
                      <td className="px-2 py-2.5"><span className="flex items-center gap-1.5 break-all"><IcLinha d={IC_EMAIL} className="h-4 w-4 shrink-0 text-[#0E6B4E]" />{p.email}</span><span className="flex items-center gap-1.5 text-xs text-brand-dark/60"><IcLinha d={IC_TELEFONE} className="h-3.5 w-3.5 shrink-0 text-[#0E6B4E]" />{p.contato}</span></td>
                      <td className="px-2 py-2.5"><span className="flex items-center gap-2"><IcLinha d={IC_ESCOLA} className="h-4 w-4 shrink-0 text-[#0E6B4E]" />{p.escola}</span></td>
                      {aba ? (
                        <td className="px-2 py-2.5 text-center">
                          <input type="checkbox" disabled={travada} className="h-5 w-5 accent-[#0E6B4E]" aria-label={`Presença de ${p.nome}`} checked={presente(p.id, aba)} onChange={(e) => marcar(p.id, e.target.checked)} />
                        </td>
                      ) : (
                        FORMACOES.map((n) => <td key={n} className="px-2 py-2.5 text-center">{presente(p.id, n) ? "✅" : jaAconteceu(n) ? "❌" : "—"}</td>)
                      )}
                      <td className="whitespace-nowrap px-2 py-2.5 text-right">
                        {coordenador && <>
                        <button type="button" title="Editar" aria-label={`Editar ${p.nome}`} className="rounded-lg p-2 text-[#0E6B4E] hover:bg-[#E3F3EA]"
                          onClick={() => { setForm({ id: p.id, nome: p.nome, cpf: mascaraCpf(p.cpf), email: p.email ?? "", escola_id: p.escola_id, contato: p.contato ?? "" }); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                          <PencilIcon className="h-4 w-4" />
                        </button>
                        <button type="button" title={p.saiu_em ? "Voltar a ocupar a vaga" : "Marcar como saiu (libera a vaga e mantém o histórico)"} aria-label={`${p.saiu_em ? "Voltar" : "Saiu"}: ${p.nome}`} className="rounded-lg p-2 text-[#6E4B00] hover:bg-[#FFF3CC]"
                          onClick={() => { if (p.saiu_em || confirm(`Marcar ${p.nome} como "saiu"? A vaga na escola fica livre e o histórico de presenças é mantido.`)) executar(() => apiPost("/api/frequencia/professor-saiu", { id: p.id, saiu: !p.saiu_em }), p.saiu_em ? "Professor voltou." : "Professor marcado como saiu."); }}>
                          <LogoutIcon className="h-4 w-4" />
                        </button>
                        <button type="button" title="Excluir" aria-label={`Excluir ${p.nome}`} className="rounded-lg p-2 text-[#B42318] hover:bg-[#FDE8E8]"
                          onClick={() => { if (confirm(`Excluir ${p.nome}? As presenças dele também serão apagadas.`)) executar(() => apiExcluir(`/api/frequencia/professor?id=${p.id}`), "Professor excluído."); }}>
                          <TrashIcon className="h-4 w-4" />
                        </button>
                        </>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-brand-dark">
              <p className="text-brand-dark/60">
                Mostrando {visiveis.length} {totalPaginas > 1 ? `de ${lista.length} registros` : visiveis.length === 1 ? "registro" : "registros"}
              </p>
              <div className={totalPaginas > 1 ? "flex items-center gap-2" : "hidden"}>
                <button type="button" aria-label="Página anterior" className={BOTAO_CLARO} disabled={paginaAtual <= 1} onClick={() => setPagina(paginaAtual - 1)}>‹</button>
                <span className="rounded-lg bg-[#0E6B4E] px-3 py-2 font-bold text-white">{paginaAtual}</span>
                <button type="button" aria-label="Próxima página" className={BOTAO_CLARO} disabled={paginaAtual >= totalPaginas} onClick={() => setPagina(paginaAtual + 1)}>›</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {imprimindo && createPortal(
        <div className="folha-frequencia">
          <div className="topo">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-valores-termo.png" alt="Projeto Valores" />
            <h1>{aba > 0 ? `Lista de frequência — ${aba}ª Formação · Projeto Valores` : "Resumo de frequência · Projeto Valores"}</h1>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-senar-termo.png" alt="Senar" />
          </div>
          <p>
            Município: <b>{nomeMunicipio}</b>{coordenador && <> · Coordenador(a): <b>{perfil?.nome}</b></>}{aba > 0 && <> · Data: <b>{dataBr(data) || "____/____/______"}</b></>}
          </p>
          {aba > 0 ? (
          <table>
            <thead>
              <tr><th>Nº</th><th>Nome do professor</th><th>CPF</th><th>E-mail</th><th>Escola</th><th>Contato</th><th style={{ width: "22%" }}>Assinatura</th></tr>
            </thead>
            <tbody>
              {lista.map((p, i) => (
                <tr key={p.id}>
                  <td>{i + 1}</td><td>{p.nome}</td><td>{mascaraCpf(p.cpf)}</td><td>{p.email}</td><td>{p.escola}</td><td>{p.contato}</td><td />
                </tr>
              ))}
            </tbody>
          </table>
          ) : (
          <table>
            <thead>
              <tr><th>Nº</th><th>Nome do professor</th><th>CPF</th><th>Escola</th>{FORMACOES.map((n) => <th key={n} style={{ textAlign: "center" }}>{n}ª{dataDa(n) ? ` (${dataBr(dataDa(n)).slice(0, 5)})` : ""}</th>)}</tr>
            </thead>
            <tbody>
              {lista.map((p, i) => (
                <tr key={p.id}>
                  <td>{i + 1}</td><td>{p.nome}{p.saiu_em ? " (saiu)" : ""}</td><td>{mascaraCpf(p.cpf)}</td><td>{p.escola}</td>
                  {FORMACOES.map((n) => <td key={n} style={{ textAlign: "center" }}>{presente(p.id, n) ? "Presente" : jaAconteceu(n) ? "Ausente" : "—"}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          )}
        </div>,
        document.body,
      )}
    </div>
  );
}
