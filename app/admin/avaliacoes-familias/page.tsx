"use client";

import { AdminGuard } from "@/components/AdminGuard";
import { PainelAvaliacoes } from "@/components/PainelAvaliacoes";
import { BLOCOS_FAMILIAS } from "@/lib/avaliacaoFamiliasPerguntas";

export default function AvaliacoesFamiliasAdminPage() {
  return (
    <AdminGuard>
      <PainelAvaliacoes familias blocos={BLOCOS_FAMILIAS} endpoint="/api/admin/avaliacoes-familias" titulo="Pesquisa de Satisfação Famílias" descricao="Respostas enviadas pelas famílias pelo link do formulário." chaveNota="q8" arquivoCsv="avaliacoes-familias-projeto-valores.csv" />
    </AdminGuard>
  );
}
