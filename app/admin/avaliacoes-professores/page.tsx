"use client";

import { AdminGuard } from "@/components/AdminGuard";
import { PainelAvaliacoes } from "@/components/PainelAvaliacoes";
import { BLOCOS_PROFESSORES } from "@/lib/avaliacaoProfessoresPerguntas";

export default function AvaliacoesProfessoresAdminPage() {
  return (
    <AdminGuard>
      <PainelAvaliacoes professores blocos={BLOCOS_PROFESSORES} endpoint="/api/admin/avaliacoes-professores" titulo="Pesquisa de Satisfação Professores" descricao="Respostas enviadas pelos professores pelo link do formulário." chaveNota="q9" arquivoCsv="avaliacoes-professores-projeto-valores.csv" />
    </AdminGuard>
  );
}
