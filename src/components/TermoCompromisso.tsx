"use client";

import { useEffect, useState } from "react";
import { apiAbrirArquivo, apiGetCache, apiPost, esquecerCacheApiPor } from "@/lib/api";
import { mascaraCpf } from "@/lib/mascaras";
import { FileTextIcon } from "@/components/icons";

type Texto = { titulo: string; identificacao: [string, string][]; paragrafos: [string, boolean][][]; municipio?: string; escolas?: string[] };
type Estado = {
  sem_edicao: boolean; sem_escolas?: boolean; texto?: Texto; precisa_cpf?: boolean; exige_codigo?: boolean; email_mascarado?: string; assinado?: boolean; assinado_em?: string | null; nome?: string;
};

const CAMPO = "w-full rounded-lg border border-black/10 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-light/30";

// Termo de compromisso do(a) coordenador(a): lê o texto, pede o código por e-mail e assina.
export function TermoCompromisso({ onMudou }: { onMudou?: (assinado: boolean) => void }) {
  const [estado, setEstado] = useState<Estado | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [codigoEnviado, setCodigoEnviado] = useState<string | null>(null); // e-mail mascarado
  const [codigo, setCodigo] = useState("");
  const [cpf, setCpf] = useState("");
  const [aceito, setAceito] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  async function carregar(novo = false) {
    setErro(null);
    if (novo) esquecerCacheApiPor("/api/compromisso");
    try {
      const r: Estado = await Promise.race([
        apiGetCache("/api/compromisso", 20_000),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error("O termo está demorando para carregar.")), 20000)),
      ]);
      setEstado(r);
      onMudou?.(Boolean(r.assinado));
    } catch (e: any) {
      setErro(e.message);
    }
  }
  useEffect(() => { carregar(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // o código sai sozinho ao abrir o termo (no máximo um a cada 10 minutos), para a pessoa só precisar digitar
  useEffect(() => {
    if (!estado || estado.assinado || estado.sem_edicao || estado.sem_escolas || !estado.texto || estado.exige_codigo === false) return;
    let recente = false;
    try {
      const ultimo = Number(window.sessionStorage.getItem("codigo_compromisso_em") || 0);
      recente = Date.now() - ultimo < 10 * 60 * 1000;
      if (!recente) window.sessionStorage.setItem("codigo_compromisso_em", String(Date.now()));
    } catch { /* sem armazenamento: envia mesmo assim */ }
    if (!recente) pedirCodigo();
  }, [estado?.assinado, estado?.sem_edicao]); // eslint-disable-line react-hooks/exhaustive-deps

  async function pedirCodigo() {
    setErro(null); setMsg(null); setOcupado(true);
    try {
      const r = await apiPost("/api/compromisso/codigo", {});
      setCodigoEnviado(r.email_mascarado);
      if (r.codigo_teste) setCodigo(String(r.codigo_teste));
      setMsg(r.codigo_teste ? `MODO TESTE: o código ${r.codigo_teste} já foi preenchido para você (nenhum e-mail foi enviado).` : `Enviei um código de 6 dígitos para ${r.email_mascarado}. Ele vale por ${r.validade_minutos} minutos.`);
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setOcupado(false);
    }
  }

  async function assinar() {
    setErro(null); setMsg(null);
    if (estado?.exige_codigo !== false && codigo.replace(/\D/g, "").length !== 6) return setErro("Digite o código de 6 dígitos que chegou no seu e-mail.");
    if (estado?.precisa_cpf && cpf.replace(/\D/g, "").length !== 11) return setErro("Informe o seu CPF para assinar.");
    if (!aceito) return setErro("Marque a declaração de que leu e concorda com o termo.");
    setOcupado(true);
    try {
      const r = await apiPost("/api/compromisso/assinar", { codigo, aceito: true, ...(estado?.precisa_cpf ? { cpf } : {}) });
      setMsg(r.aviso ?? "Termo assinado. Obrigado!");
      await carregar(true);
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setOcupado(false);
    }
  }

  async function verPdf() {
    setErro(null);
    try { await apiAbrirArquivo("/api/compromisso/arquivo"); } catch (e: any) { setErro(e.message); }
  }

  if (!estado) {
    return erro ? (
      <div className="space-y-3 text-sm text-brand-dark/80">
        <p>{erro}</p>
        <button type="button" onClick={() => carregar(true)} className="rounded-lg bg-brand-light px-4 py-2 font-semibold text-white hover:bg-brand-accent">Tentar de novo</button>
      </div>
    ) : <p className="text-sm text-brand-dark/75">Carregando...</p>;
  }
  if (estado.sem_edicao || !estado.texto) {
    return <div className="rounded-xl border border-dashed border-black/10 p-6 text-center text-sm text-brand-dark/75">Não há edição ativa no momento. Fale com o administrador.</div>;
  }
  const t = estado.texto;

  return (
    <div className="space-y-4">
      <article className="rounded-2xl border border-black/10 bg-[#FBFAF3] p-5">
        <div className="flex items-center justify-between gap-4 border-b-2 border-brand-light pb-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-valores-termo.png" alt="Projeto Valores — Brincando e cultivando os valores humanos" width={298} height={136} className="h-10 w-auto" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-senar-termo.png" alt="SENAR" width={370} height={140} className="h-12 w-auto" />
        </div>
        <h2 className="mt-4 text-lg font-bold text-brand-dark">{t.titulo ?? "Termo de compromisso"}</h2>
        <dl className="mt-3 grid gap-x-6 gap-y-1 rounded-lg border border-black/5 bg-white p-3 text-sm sm:grid-cols-2">
          {(Array.isArray(t.identificacao) ? t.identificacao : []).map(([rotulo, valor]) => (
            <div key={rotulo}><dt className="inline font-bold text-brand-dark">{rotulo}: </dt><dd className="inline text-brand-dark/90">{valor}</dd></div>
          ))}
        </dl>
        {Array.isArray(t.escolas) && t.escolas.length > 0 ? (
          <div className="mt-3 rounded-lg border border-black/5 bg-[#F3FAF6] p-3 text-sm">
            <p className="font-bold text-brand-dark">Escolas sob a sua coordenação ({t.escolas.length})</p>
            <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-brand-dark/90 sm:columns-2">
              {t.escolas.map((nome) => <li key={nome}>{nome}</li>)}
            </ol>
          </div>
        ) : (
          estado.assinado ? (
          <p className="mt-3 rounded-lg bg-[#EEF1EE] px-3 py-2 text-sm text-brand-dark/80">Quando este termo foi assinado, ainda não havia escolas marcadas na ficha de adesão. O termo assinado não muda; as escolas atuais ficam na ficha de adesão (aba 4 · Escolas).</p>
        ) : (
          <p className="mt-3 rounded-lg bg-[#FFF3CC] px-3 py-2 text-sm text-[#6E4B00]">As escolas aparecem aqui depois que você marcá-las na ficha de adesão (aba 4 · Escolas) e salvar o rascunho.</p>
        )
        )}
        <div className="mt-4 space-y-3 text-justify text-sm leading-relaxed text-brand-dark">
          {(Array.isArray(t.paragrafos) ? t.paragrafos : []).map((par, i) => (
            <p key={i}>{(Array.isArray(par) ? par : []).map(([texto, negrito], k) => (negrito ? <strong key={k}>{texto}</strong> : <span key={k}>{texto}</span>))}</p>
          ))}
        </div>
      </article>

      {erro && <div className="rounded-lg bg-status-pendente/10 px-4 py-2.5 text-sm text-status-pendente" role="alert">{erro}</div>}
      {msg && <div className="rounded-lg bg-status-completo/10 px-4 py-2.5 text-sm font-medium text-status-completo">{msg}</div>}

      {estado.assinado ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl bg-[#E3F4EA] px-4 py-3 text-sm text-[#17613B]">
          <span>✅ Termo assinado{estado.assinado_em ? ` em ${new Date(estado.assinado_em).toLocaleDateString("pt-BR")}` : ""}.</span>
          <button type="button" onClick={verPdf} className="inline-flex items-center gap-1.5 rounded-lg bg-brand-light px-3 py-1.5 font-semibold text-white hover:bg-brand-accent">
            <FileTextIcon className="h-4 w-4" /> Ver termo assinado (PDF)
          </button>
        </div>
      ) : (
        <div className="space-y-3 rounded-2xl border border-black/10 bg-white p-4">
          <h3 className="text-base font-bold text-brand-dark">Assinar</h3>
          {estado.sem_escolas && (
            <p className="rounded-lg bg-[#FFF3CC] px-3 py-2 text-sm font-semibold text-[#6E4B00]">Para assinar, primeiro marque as escolas na ficha de adesão (aba 4 · Escolas) e salve o rascunho.</p>
          )}
          {estado.exige_codigo === false ? (
            <p className="text-sm text-brand-dark">Leia o termo, marque a declaração abaixo e clique em assinar. Não precisa de código por e-mail.</p>
          ) : (
            <p className="text-sm text-brand-dark">
              Enviamos um código de 6 dígitos para o e-mail {estado.email_mascarado ? <strong>{estado.email_mascarado}</strong> : "do seu cadastro"}.
              Digite o código abaixo, marque que leu e clique em assinar.{" "}
              <button type="button" disabled={ocupado || !!estado.sem_escolas} onClick={pedirCodigo} className="font-semibold text-brand-light underline disabled:opacity-50">
                Não chegou? Enviar de novo
              </button>
            </p>
          )}
          <div className="grid gap-2 sm:max-w-md sm:grid-cols-2">
            {estado.exige_codigo !== false && (
              <input inputMode="numeric" maxLength={6} placeholder="Código de 6 dígitos" value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ""))} className={CAMPO} aria-label="Código" />
            )}
            {estado.precisa_cpf && (
              <input inputMode="numeric" placeholder="Seu CPF" value={cpf} onChange={(e) => setCpf(mascaraCpf(e.target.value))} className={CAMPO} aria-label="CPF" />
            )}
          </div>
          <label className="flex items-start gap-2 text-sm text-brand-dark">
            <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={aceito} onChange={(e) => setAceito(e.target.checked)} />
            <span>Li o termo de compromisso e concordo com todas as cláusulas.</span>
          </label>
          <button type="button" disabled={ocupado || !!estado.sem_escolas || (estado.exige_codigo !== false && codigo.replace(/\D/g, "").length !== 6)} onClick={assinar}
            className="rounded-lg bg-brand-light px-5 py-2 font-semibold text-white shadow-sm hover:bg-brand-accent disabled:opacity-50"
            title={estado.exige_codigo !== false && codigo.replace(/\D/g, "").length !== 6 ? "Digite o código de 6 dígitos que chegou no e-mail" : undefined}>
            {ocupado ? "Aguarde..." : "Assinar termo"}
          </button>
        </div>
      )}
    </div>
  );
}
