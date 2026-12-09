// Perguntas da Avaliação do Projeto Valores respondida pelas FAMÍLIAS (formulário público, sem login).
// A pergunta 1 (escola) é a escolha de município + escola feita pela própria página.
// Se acrescentar uma pergunta obrigatória, inclua o id também em _FAM_OBRIGATORIAS no app.py.
import type { Bloco, Opcao } from "@/lib/avaliacaoPerguntas";

const op = (...rotulos: string[]): Opcao[] => rotulos.map((r, i) => ({ valor: String(i + 1), rotulo: r }));

const ESCALA_MUDANCA: Opcao[] = [
  { valor: "1", rotulo: "Piorou muito" },
  { valor: "2", rotulo: "Piorou um pouco" },
  { valor: "3", rotulo: "Permaneceu igual" },
  { valor: "4", rotulo: "Melhorou um pouco" },
  { valor: "5", rotulo: "Melhorou significativamente" },
  { valor: "6", rotulo: "Não consigo avaliar" },
];

export const BLOCOS_FAMILIAS: Bloco[] = [
  {
    id: "f1",
    titulo: "Bloco 1 — Conhecimento e participação",
    apresentacao:
      "Olá, famílias! Queremos saber como vocês perceberam o Projeto Valores, realizado na escola da sua criança. Se ela comentou em casa sobre alguma atividade ou se vocês perceberam algo diferente no jeito dela de conversar, brincar ou conviver com outras pessoas, contem para nós. Também queremos ouvir suas sugestões. Respondam com base no que vocês acompanharam ou observaram. A opinião de cada família ajudará o SENAR Ceará a melhorar o projeto. Obrigada pela participação!",
    perguntas: [
      {
        id: "q2", tipo: "unica", texto: "Você conhece ou já ouviu falar das atividades do Projeto Valores realizadas na escola?",
        opcoes: op("Sim, conheço bem", "Sim, conheço pouco", "Já ouvi falar, mas não conheço as atividades", "Não conheço o projeto"),
      },
      {
        id: "q3", tipo: "unica", texto: "Você participou de alguma atividade ou ação da escola relacionada ao Projeto Valores?",
        opcoes: op("Sim, participei de algumas", "Sim, participei de uma", "Ainda não participei", "Não sei se a atividade estava relacionada ao projeto"),
      },
    ],
  },
  {
    id: "f2",
    titulo: "Bloco 2 — Mudanças percebidas na criança",
    apresentacao: "Se você conhece o projeto ou percebeu mudanças durante o período em que ele vem sendo aplicado, responda às questões seguintes.",
    perguntas: [
      {
        id: "q4", tipo: "unica", texto: "Em comparação com o período anterior, você percebeu mudanças nas atitudes da criança em casa?",
        opcoes: op("Pioraram muito", "Pioraram um pouco", "Permaneceram iguais", "Melhoraram um pouco", "Melhoraram significativamente", "Não consigo avaliar"),
      },
      {
        id: "q5", tipo: "grade", texto: "Você percebeu mudanças nos seguintes comportamentos?",
        itens: [
          { id: "respeito", rotulo: "Demonstração de respeito pelas outras pessoas" },
          { id: "cooperacao", rotulo: "Compartilhamento e cooperação" },
          { id: "carinho", rotulo: "Demonstração de carinho e consideração pelos sentimentos dos outros" },
          { id: "sentimentos", rotulo: "Capacidade de expressar sentimentos" },
          { id: "autonomia", rotulo: "Autonomia nas pequenas atividades do dia a dia" },
          { id: "responsabilidade", rotulo: "Responsabilidade adequada à idade" },
        ],
        escala: ESCALA_MUDANCA,
      },
      {
        id: "q6", tipo: "unica", texto: "A criança comenta em casa sobre atividades, histórias ou aprendizados relacionados a valores, respeito e convivência realizados na escola?",
        opcoes: op("Nunca", "Raramente", "Às vezes", "Sempre", "Não consigo avaliar"),
      },
    ],
  },
  {
    id: "f3",
    titulo: "Bloco 3 — Relação entre escola e família",
    perguntas: [
      {
        id: "q7", tipo: "unica", texto: "Você percebeu alguma mudança na comunicação ou na aproximação entre a escola e a família?",
        opcoes: op("Piorou", "Permaneceu igual", "Melhorou um pouco", "Melhorou significativamente", "Não consigo avaliar"),
      },
      {
        id: "q8", tipo: "nota", texto: "Em uma escala de 0 a 10, quanto você considera importante a continuidade de iniciativas como o Projeto Valores na escola da criança?",
        de: 0, ate: 10, pontaMin: "0 — Nada importante", pontaMax: "10 — Extremamente importante",
      },
    ],
  },
];

export const TODAS_PERGUNTAS_FAMILIAS = BLOCOS_FAMILIAS.flatMap((b) => b.perguntas);
