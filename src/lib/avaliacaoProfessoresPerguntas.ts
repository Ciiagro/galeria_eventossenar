// Perguntas da Pesquisa de Satisfação dos PROFESSORES (formulário público, sem login).
// A pergunta 1 (escola) é a escolha de município + escola feita pela própria página.
// Se acrescentar uma pergunta obrigatória, inclua o id também em _PROF_OBRIGATORIAS no app.py.
import type { Bloco, Opcao } from "@/lib/avaliacaoPerguntas";

const op = (...rotulos: string[]): Opcao[] => rotulos.map((r, i) => ({ valor: String(i + 1), rotulo: r }));

const ESCALA_MUDANCA = op("Piorou muito", "Piorou um pouco", "Permaneceu igual", "Melhorou um pouco", "Melhorou significativamente", "Não consigo avaliar");

export const BLOCOS_PROFESSORES: Bloco[] = [
  {
    id: "p1",
    titulo: "Bloco 1 — Aplicação do projeto",
    apresentacao:
      "Prezados(as) professores(as). Queremos conhecer a experiência de vocês com o Projeto Valores. Nesta pesquisa, convidamos cada professor a compartilhar como foi realizar as atividades com as crianças, o que observou na convivência da turma e quais práticas, materiais ou orientações poderiam ser aprimorados. Sua contribuição ajudará o SENAR Ceará a planejar as próximas edições do projeto. Agradecemos pela participação!",
    perguntas: [
      {
        id: "q2", tipo: "unica", texto: "Com que frequência você realiza práticas relacionadas ao Projeto Valores?",
        opcoes: op("Nunca", "Raramente", "Às vezes", "Frequentemente", "Diariamente"),
      },
      {
        id: "q3", tipo: "multipla", texto: "Quais práticas do projeto você utiliza na rotina escolar?",
        opcoes: op("Hora do conto", "Acolhida", "Momento cívico", "Prática compartilhada", "Família na escola", "Meditação", "Cultura e meio ambiente", "Círculo do amor", "Outras", "Não, não realizo essas práticas"),
        exclusiva: "10",
      },
    ],
  },
  {
    id: "p2",
    titulo: "Bloco 2 — Mudanças observadas nas crianças",
    perguntas: [
      {
        id: "q4", tipo: "grade", texto: "Como você avalia a evolução das crianças em relação a:",
        itens: [
          { id: "respeito", rotulo: "Respeito aos colegas e aos adultos" },
          { id: "empatia", rotulo: "Empatia e consideração pelos sentimentos dos outros" },
          { id: "cooperacao", rotulo: "Cooperação e compartilhamento" },
          { id: "autonomia", rotulo: "Autonomia e iniciativa" },
          { id: "emocoes", rotulo: "Expressão e reconhecimento das emoções" },
          { id: "responsabilidade", rotulo: "Responsabilidade nas atividades e nos combinados" },
        ],
        escala: ESCALA_MUDANCA,
      },
      {
        id: "q5", tipo: "unica", texto: "Como você avalia a ocorrência de conflitos entre as crianças desde a implantação do projeto?",
        opcoes: op("Aumentou significativamente", "Aumentou um pouco", "Permaneceu igual", "Diminuiu um pouco", "Diminuiu significativamente", "Não consigo avaliar"),
      },
      {
        id: "q6", tipo: "unica", texto: "Como você avalia a participação e o envolvimento das crianças nas atividades coletivas?",
        opcoes: ESCALA_MUDANCA,
      },
    ],
  },
  {
    id: "p3",
    titulo: "Bloco 3 — Prática pedagógica e convivência",
    perguntas: [
      {
        id: "q7", tipo: "unica", texto: "O Projeto Valores contribuiu para enriquecer suas práticas pedagógicas?",
        opcoes: op("Não contribuiu", "Contribuiu pouco", "Contribuiu moderadamente", "Contribuiu", "Contribuiu muito"),
      },
      {
        id: "q8", tipo: "unica", texto: "Você percebeu mudanças positivas na convivência e no ambiente da sala de aula?",
        opcoes: op("Nenhuma mudança", "Poucas mudanças", "Mudanças moderadas", "Mudanças significativas", "Mudanças muito significativas", "Não consigo avaliar"),
      },
    ],
  },
  {
    id: "p4",
    titulo: "Bloco 4 — Avaliação geral",
    perguntas: [
      {
        id: "q9", tipo: "nota", texto: "Em uma escala de 0 a 10, quanto você considera que o Projeto Valores está contribuindo para o desenvolvimento integral das crianças?",
        de: 0, ate: 10, pontaMin: "0 — Não está contribuindo", pontaMax: "10 — Está contribuindo plenamente",
      },
      { id: "q10", tipo: "texto", texto: "Cite uma mudança concreta que você observou nas crianças após a implantação do projeto." },
      { id: "q11", tipo: "texto", texto: "Quais dificuldades você encontra na aplicação do projeto e o que poderia ser melhorado?" },
    ],
  },
];

export const TODAS_PERGUNTAS_PROFESSORES = BLOCOS_PROFESSORES.flatMap((b) => b.perguntas);
