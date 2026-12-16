"use client";

import { AdminGuard } from "@/components/AdminGuard";
import { PainelDecisao } from "@/components/PainelDecisao";

// Visão geral da Pesquisa de Satisfação: coordenadores, famílias e professores juntos
export default function SatisfacaoPage() {
  return (
    <AdminGuard>
      <PainelDecisao titulo="Pesquisa de Satisfação" />
    </AdminGuard>
  );
}
