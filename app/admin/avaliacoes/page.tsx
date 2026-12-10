"use client";

import { AdminGuard } from "@/components/AdminGuard";
import { PainelAvaliacoes } from "@/components/PainelAvaliacoes";
import { BLOCOS } from "@/lib/avaliacaoPerguntas";

export default function AvaliacoesAdminPage() {
  return (
    <AdminGuard>
      <PainelAvaliacoes blocos={BLOCOS} endpoint="/api/admin/avaliacoes" titulo="Pesquisa de Satisfação Coordenador" descricao="Respostas dos coordenadores, uma por escola, depois das 4 formações." chaveNota="q11" arquivoCsv="avaliacoes-projeto-valores.csv" />
    </AdminGuard>
  );
}
