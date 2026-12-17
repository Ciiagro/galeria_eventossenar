"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Session } from "@supabase/supabase-js";
import { supabaseBrowser } from "@/lib/supabaseBrowserClient";
import { apiGet, apiGetCache } from "@/lib/api";

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [sessao, setSessao] = useState<Session | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [verificado, setVerificado] = useState<string | null>(null); // usuário cujo termo de compromisso já foi conferido

  useEffect(() => {
    let montado = true;

    supabaseBrowser.auth.getSession().then(({ data }) => {
      if (!montado) return;
      setSessao(data.session);
      setCarregando(false);
    });

    const { data } = supabaseBrowser.auth.onAuthStateChange((_event, session) => {
      if (montado) setSessao(session);
    });

    return () => {
      montado = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const publica = pathname === "/login" || pathname === "/redefinir-senha" || pathname === "/adesao" || pathname === "/assinar" || pathname === "/familias" || pathname === "/professores" || pathname === "/declaracao" || pathname === "/conferir" || pathname === "/privacidade" || pathname.startsWith("/galeria");

  useEffect(() => {
    if (carregando) return;
    if (pathname === "/login" && sessao) router.replace("/");
    if (!publica && !sessao) router.replace("/login");
  }, [carregando, pathname, router, sessao, publica]);

  // Coordenador liberado (já tem município) só usa o sistema depois de assinar o termo de compromisso.
  // Enquanto confere, a tela não aparece (evita mostrar o sistema por um instante antes de mandar para o termo).
  const usuarioId = sessao?.user?.id ?? null;
  useEffect(() => {
    if (carregando || publica || !usuarioId) return;
    let vivo = true;
    (async () => {
      try {
        const chave = `compromisso_ok:${usuarioId}`;
        let jaAssinou = false;
        try { jaAssinou = window.sessionStorage.getItem(chave) === "1"; } catch { /* ignora */ }
        const perfil = await apiGetCache("/api/perfil");
        // sem adesão aprovada na edição ativa: o termo de compromisso ainda não abre, vai para a ficha
        if (perfil?.role === "municipio" && !perfil.municipio_id) {
          try { window.sessionStorage.removeItem(chave); } catch { /* ignora */ }
          const liberadas = ["/adesao/ficha", "/adesao/termo", "/material-instrucional"];
          if (!liberadas.includes(pathname)) {
            if (vivo) { router.replace("/adesao/ficha"); setVerificado(null); }
            return;
          }
          if (vivo) setVerificado(usuarioId);
          return;
        }
        if (jaAssinou) { if (vivo) setVerificado(usuarioId); return; } // assinou antes: não precisa conferir de novo
        if (perfil?.role === "municipio" && perfil.municipio_id) {
          const c = await apiGetCache("/api/compromisso", 20_000); // mesma chamada da barra lateral e da página: só uma vai ao servidor
          if (c?.assinado) { try { window.sessionStorage.setItem(chave, "1"); } catch { /* ignora */ } }
          if (c && c.sem_edicao === false && c.assinado === false) {
            if (vivo && pathname !== "/compromisso") router.replace("/compromisso");
            if (vivo) setVerificado(null);
            return;
          }
          // depois do termo: o coordenador precisa ter a foto (página "Meus dados"). Se não der para conferir, não bloqueia.
          if (c?.assinado) {
            const chaveFoto = `foto_ok:${usuarioId}`;
            let temFoto = false;
            try { temFoto = window.sessionStorage.getItem(chaveFoto) === "1"; } catch { /* ignora */ }
            if (!temFoto) {
              const d = await apiGet("/api/meus-dados").catch(() => null);
              if (d && d.tem_foto === false) {
                if (vivo && pathname !== "/meus-dados") router.replace("/meus-dados");
                if (vivo) setVerificado(null);
                return;
              }
              if (d && d.tem_foto === true) { try { window.sessionStorage.setItem(chaveFoto, "1"); } catch { /* ignora */ } }
            }
          }
        }
      } catch {
        // sem resposta agora: não bloqueia
      }
      if (vivo) setVerificado(usuarioId);
    })();
    return () => { vivo = false; };
  }, [carregando, publica, usuarioId, pathname, router]);

  if (carregando) return null;
  if (publica) return <>{children}</>;
  if (sessao) return verificado === usuarioId || (pathname === "/compromisso" || pathname === "/meus-dados") ? <>{children}</> : null;
  return null;
}