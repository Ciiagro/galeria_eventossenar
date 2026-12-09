"use client";

import { useEffect, useState } from "react";
import { TituloPagina } from "@/components/TituloPagina";
import { FotoCoordenador, atualizarFotos } from "@/components/FotoCoordenador";
import { usePerfil } from "@/lib/usePerfil";
import { apiGet, apiPost } from "@/lib/api";
import { reduzirFoto } from "@/lib/reduzirFoto";
import { mascaraTelefone } from "@/lib/mascaras";
import { supabaseBrowser } from "@/lib/supabaseBrowserClient";

// Página do coordenador: trocar a foto, corrigir os telefones e mudar a senha.
// Nome, CPF e e-mail ficam com a administração (aparecem nos termos assinados e o e-mail é o login).
export default function MeusDadosPage() {
  const { perfil, carregando } = usePerfil();
  const [dados, setDados] = useState<{ nome: string | null; cpf?: string | null; email: string | null; tem_foto: boolean | null } | null>(null);
  const [tel1, setTel1] = useState("");
  const [tel2, setTel2] = useState("");
  const [fotoNova, setFotoNova] = useState("");
  const [fotoSalva, setFotoSalva] = useState(false);
  const [senha, setSenha] = useState("");
  const [senha2, setSenha2] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [meuId, setMeuId] = useState<string | null>(null);
  useEffect(() => { supabaseBrowser.auth.getSession().then(({ data }) => setMeuId(data.session?.user?.id ?? null)); }, []);

  useEffect(() => {
    apiGet("/api/meus-dados")
      .then((d) => { setDados(d); setTel1(mascaraTelefone(d.telefone1 ?? "")); setTel2(mascaraTelefone(d.telefone2 ?? "")); setFotoSalva(d.tem_foto === true); })
      .catch((e) => setErro(e instanceof Error ? e.message : "Não consegui carregar seus dados."));
  }, []);

  async function escolherFoto(arquivo: File | null) {
    if (!arquivo) return;
    setErro(null);
    try { setFotoNova(await reduzirFoto(arquivo)); } catch (e) { setErro(e instanceof Error ? e.message : "Foto inválida."); }
  }

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    setOk(null);
    if (!fotoSalva && !fotoNova) { setErro("Escolha a sua foto (rosto bem visível)."); return; }
    if (senha && senha.length < 6) { setErro("A senha deve ter pelo menos 6 caracteres."); return; }
    if (senha && senha !== senha2) { setErro("As duas senhas não são iguais."); return; }
    setSalvando(true);
    try {
      if (fotoNova) {
        await apiPost("/api/coordenador-foto", { foto: fotoNova });
        atualizarFotos();
        setFotoSalva(true);
        try { if (meuId) window.sessionStorage.setItem(`foto_ok:${meuId}`, "1"); } catch { /* ignora */ }
      }
      await apiPost("/api/meus-dados", { telefone1: tel1, telefone2: tel2 });
      if (senha) {
        const { error } = await supabaseBrowser.auth.updateUser({ password: senha });
        if (error && !/same_password|different from the old/i.test(`${error.message} ${(error as { code?: string }).code ?? ""}`)) throw new Error(error.message);
        setSenha(""); setSenha2("");
      }
      setOk("Dados salvos.");
      if (fotoNova) { setFotoNova(""); window.location.href = "/"; }
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Não foi possível salvar.");
    } finally {
      setSalvando(false);
    }
  }

  const cpfFmt = dados?.cpf ? String(dados.cpf).replace(/\D/g, "").replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : "";
  const ROTULO = "flex items-center gap-2 text-sm font-bold text-[#0E5B4A]";
  const ENTRADA = "mt-1.5 w-full rounded-xl border border-[#CFE6DC] bg-white px-4 py-3 text-base font-normal text-brand-dark shadow-sm placeholder:text-brand-dark/45 focus:border-[#0FA678] focus:outline-none focus:ring-4 focus:ring-[#0FA678]/15";
  const ico = "h-5 w-5 text-[#0B8F6A]";

  return (
    <div className="max-w-[112.5rem] p-4 sm:p-8">
      <div className="rounded-2xl border border-black/5 bg-white p-4 shadow-sm sm:p-5">
        <TituloPagina descricao="Coloque a sua foto e mantenha seus telefones e sua senha em dia.">Meus dados</TituloPagina>
      </div>

      {carregando ? null : perfil?.role !== "municipio" ? (
        <p className="mt-4 text-sm text-brand-dark/75">Esta página é só para coordenadores.</p>
      ) : (
        <div className="relative mt-5 overflow-hidden rounded-3xl bg-gradient-to-b from-[#F1FAF6] to-[#FFF7EA]">
          <form onSubmit={salvar} className="relative space-y-5 p-4 sm:p-6">
            {!fotoSalva && (
              <p className="rounded-xl bg-[#FFF3CC] px-4 py-3 text-sm font-semibold text-[#6E4B00]">
                Falta só a sua foto para usar o sistema. Escolha uma foto com o rosto bem visível.
              </p>
            )}

            <div className="rounded-3xl bg-white p-5 shadow-md ring-1 ring-black/5 sm:p-6">
              <div className="flex flex-wrap items-center gap-4">
                <div className="rounded-full p-1 ring-4 ring-[#BFE8D2]">
                  {fotoNova ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={fotoNova} alt="Foto escolhida" className="h-28 w-28 rounded-full object-cover" />
                  ) : (
                    <FotoCoordenador userId={fotoSalva ? meuId : null} nome={dados?.nome ?? perfil?.nome} tamanho={112} />
                  )}
                </div>
                <div>
                  <label htmlFor="foto" className="inline-flex cursor-pointer items-center gap-2 rounded-full border-2 border-[#0B8F6A] bg-white px-5 py-2.5 text-base font-bold text-[#0B6F55] transition hover:bg-[#E8F7F0]">
                    <svg viewBox="0 0 24 24" fill="currentColor" className="h-5 w-5" aria-hidden><path d="M9 3 7.2 5H4a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3.2L15 3H9zm3 5.5A4.5 4.5 0 1 1 7.5 13 4.5 4.5 0 0 1 12 8.5zm0 2A2.5 2.5 0 1 0 14.5 13 2.5 2.5 0 0 0 12 10.5z" /></svg>
                    {fotoNova || fotoSalva ? "Trocar foto" : "Escolher foto"}
                  </label>
                  <input id="foto" type="file" accept="image/*" className="sr-only" onChange={(ev) => { escolherFoto(ev.target.files?.[0] ?? null); ev.target.value = ""; }} />
                  <p className="mt-1.5 pl-1 text-sm text-brand-dark/65">JPG ou PNG.</p>
                </div>
              </div>

              <div className="mt-4">
                <p className="text-2xl font-extrabold text-[#0B5A4A]">{dados?.nome ?? perfil?.nome ?? ""}</p>
                <p className="mt-1 text-sm text-brand-dark/70">
                  {cpfFmt && <><span className="font-semibold">CPF {cpfFmt}</span> – </>}
                  <span className="font-semibold">{dados?.email ?? perfil?.email ?? ""}</span> – nome, CPF e e-mail só a administração altera.
                </p>
              </div>
              <hr className="my-5 border-[#E3EFE8]" />

              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <label className={ROTULO}>
                  <span className="w-full">
                    <span className="flex items-center gap-2">
                      <svg viewBox="0 0 24 24" fill="currentColor" className={ico} aria-hidden><path d="M6.6 10.8a15 15 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" /></svg>
                      Telefone principal
                    </span>
                    <input required inputMode="tel" value={tel1} onChange={(e) => setTel1(mascaraTelefone(e.target.value))} placeholder="(00) 00000-0000" className={ENTRADA} />
                  </span>
                </label>
                <label className={ROTULO}>
                  <span className="w-full">
                    <span className="flex items-center gap-2">
                      <svg viewBox="0 0 24 24" fill="currentColor" className={ico} aria-hidden><path d="M6.6 10.8a15 15 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" /></svg>
                      Outro telefone (opcional)
                    </span>
                    <input inputMode="tel" value={tel2} onChange={(e) => setTel2(mascaraTelefone(e.target.value))} placeholder="(00) 00000-0000" className={ENTRADA} />
                  </span>
                </label>
                <label className={ROTULO}>
                  <span className="w-full">
                    <span className="flex items-center gap-2">
                      <svg viewBox="0 0 24 24" fill="currentColor" className={ico} aria-hidden><path d="M17 9V7a5 5 0 0 0-10 0v2a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2zM9 7a3 3 0 0 1 6 0v2H9z" /></svg>
                      Nova senha (opcional)
                    </span>
                    <input type="password" autoComplete="new-password" value={senha} onChange={(e) => setSenha(e.target.value)} placeholder="Mínimo de 6 caracteres" className={ENTRADA} />
                  </span>
                </label>
                <label className={ROTULO}>
                  <span className="w-full">
                    <span className="flex items-center gap-2">
                      <svg viewBox="0 0 24 24" fill="currentColor" className={ico} aria-hidden><path d="M17 9V7a5 5 0 0 0-10 0v2a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2zM9 7a3 3 0 0 1 6 0v2H9z" /></svg>
                      Repita a nova senha
                    </span>
                    <input type="password" autoComplete="new-password" value={senha2} onChange={(e) => setSenha2(e.target.value)} className={ENTRADA} />
                  </span>
                </label>
              </div>

              {erro && <p className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{erro}</p>}
              {ok && <p className="mt-4 rounded-xl bg-[#E3F4EA] px-4 py-3 text-sm font-semibold text-[#17613B]">{ok}</p>}

              <button type="submit" disabled={salvando} className="mt-5 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#0B7A55] to-[#0E9A63] px-7 py-3 text-base font-bold text-white shadow-md transition hover:brightness-110 disabled:opacity-60">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden><path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" /><path d="M7 3v6h8V3" /><rect x="7" y="13" width="10" height="7" rx="1" /></svg>
                {salvando ? "Salvando..." : "Salvar"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
