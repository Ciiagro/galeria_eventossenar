"use client";

import "./globals.css";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Sidebar } from "@/components/Sidebar";
import { AuthGuard } from "@/components/AuthGuard";
import { FundoSistema } from "@/components/FundoSistema";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const semSidebar = pathname?.startsWith("/galeria") || pathname === "/login" || pathname === "/redefinir-senha" || pathname === "/adesao" || pathname === "/adesao/termo" || pathname === "/assinar" || pathname === "/familias" || pathname === "/professores" || pathname === "/declaracao" || pathname === "/conferir" || pathname === "/privacidade" || pathname === "/admin/equipe/documento" || pathname?.startsWith("/admin/termo-adesao/");

  // páginas públicas sem menu lateral: a política de privacidade fica no rodapé, centralizada
  // (login e famílias já trazem o link no próprio formulário; documentos de impressão não têm rodapé)
  const rodapePrivacidade = pathname?.startsWith("/galeria") || pathname === "/redefinir-senha" || pathname === "/adesao" || pathname === "/adesao/termo" || pathname === "/assinar";

  return (
    <html lang="pt-BR">
      <head>
        <title>Projeto Valores Humanos — FAEC SENAR Ceará</title>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
        <meta
          name="description"
          content="Acompanhe os trabalhos do Projeto Valores Humanos nos municípios: paz, amor, verdade, ação correta e não violência."
        />
      </head>
      <body className="font-sans text-brand-dark">
        <AuthGuard>
          {semSidebar ? (
            <>
              <main className="min-h-screen">{children}</main>
              {rodapePrivacidade && (
                <p className="bg-white/60 py-4 text-center text-xs">
                  <Link href="/privacidade" className="font-semibold text-slate-500 underline-offset-2 hover:text-slate-700 hover:underline">Política de privacidade</Link>
                </p>
              )}
            </>
          ) : (
            <div className="flex">
              <Sidebar />
              <FundoSistema>{children}</FundoSistema>
            </div>
          )}
        </AuthGuard>
      </body>
    </html>
  );
}
