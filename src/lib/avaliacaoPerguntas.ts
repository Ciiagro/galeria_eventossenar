// Perguntas da Avaliação do Projeto Valores (coordenador). Para acrescentar uma pergunta, é só incluir
// um item na lista do bloco; o número que aparece na tela é sempre sequencial. Se ela for obrigatória,
// inclua o id também em _AVAL_OBRIGATORIAS no app.py.

export type Opcao = { valor: string; rotulo: string };
export type Pergunta =
  | { id: string; tipo: "unica"; texto: string; opcoes: Opcao[] }
  | { id: string; tipo: "grade"; texto: string; itens: { id: string; rotulo: string }[]; escala: Opcao[] }
  | { id: string; tipo: "texto"; texto: string }
  | { id: string; tipo: "multipla"; texto: string; opcoes: Opcao[]; exclusiva?: string } // exclusiva: opção que desmarca as outras
  | { id: string; tipo: "nota"; texto: string; de: number; ate: number; pontaMin: string; pontaMax: string };
export type Bloco = { id: string; titulo: string; apresentacao?: string; perguntas: Pergunta[] };

const op = (...rotulos: string[]): Opcao[] => rotulos.map((r, i) => ({ valor: String(i + 1), rotulo: r }));

const ESCALA_MUDANCA: Opcao[] = [
  { valor: "1", rotulo: "Piorou muito" },
  { valor: "2", rotulo: "Piorou um pouco" },
  { valor: "3", rotulo: "Permaneceu igual" },
  { valor: "4", rotulo: "Melhorou um pouco" },
  { valor: "5", rotulo: "Melhorou significativamente" },
  { valor: "6", rotulo: "Não consigo avaliar" },
];

export const BLOCOS: Bloco[] = [
  {
    id: "b1",
    titulo: "Bloco 1 — Implementação",
    apresentacao:
      "Prezada equipe de coordenação. O SENAR Ceará está realizando esta pesquisa para conhecer a percepção da coordenação sobre a implementação do Projeto Valores na escola. Queremos entender como as atividades foram incorporadas à rotina escolar, quais mudanças a equipe percebeu na convivência e quais desafios surgiram durante a execução. Suas respostas ajudarão a aprimorar o projeto e o apoio oferecido às escolas nas próximas edições.",
    perguntas: [
      {
        id: "q2", tipo: "unica", texto: "Em que medida o Projeto Valores está incorporado à rotina pedagógica da escola?",
        opcoes: op("Não está incorporado", "Está incorporado em poucas turmas ou situações", "Está parcialmente incorporado", "Está amplamente incorporado", "Está incorporado de forma consistente em toda a escola"),
      },
      {
        id: "q3", tipo: "unica", texto: "Qual é a frequência de realização das práticas propostas pelo projeto?",
        opcoes: op("Nunca", "Raramente", "Frequentemente", "Diariamente"),
      },
      {
        id: "q4", tipo: "unica", texto: "Como você avalia o envolvimento dos professores com a metodologia do Projeto Valores?",
        opcoes: op("Muito baixo", "Baixo", "Moderado", "Alto", "Muito alto"),
      },
    ],
  },
  {
    id: "b2",
    titulo: "Bloco 2 — Resultados observados",
    apresentacao: "Para as questões 5 a 7, compare a situação atual com o período anterior à implantação do projeto.",
    perguntas: [
      {
        id: "q5", tipo: "grade", texto: "Como você avalia as mudanças nos seguintes aspectos?",
        itens: [
          { id: "respeito", rotulo: "Respeito e empatia entre as crianças" },
          { id: "cooperacao", rotulo: "Cooperação e convivência" },
          { id: "autonomia", rotulo: "Autonomia e protagonismo infantil" },
          { id: "conflitos", rotulo: "Ocorrência de conflitos" },
          { id: "clima", rotulo: "Clima escolar" },
          { id: "professores", rotulo: "Envolvimento dos professores nas práticas pedagógicas" },
        ],
        escala: ESCALA_MUDANCA,
      },
      {
        id: "q6", tipo: "unica", texto: "Como você avalia a participação das famílias nas ações escolares relacionadas ao projeto?",
        opcoes: op("Diminuiu significativamente", "Diminuiu um pouco", "Permaneceu igual", "Aumentou um pouco", "Aumentou significativamente", "Não consigo avaliar"),
      },
      {
        id: "q7", tipo: "unica", texto: "Há registros ou evidências que ajudem a demonstrar as mudanças observadas?",
        opcoes: op("Sim, registros sistemáticos anteriores e posteriores à implantação", "Sim, registros pontuais", "Apenas observações dos profissionais", "Não existem evidências registradas", "Não sei informar"),
      },
    ],
  },
  {
    id: "b3",
    titulo: "Bloco 3 — Continuidade e melhoria",
    perguntas: [
      {
        id: "q8", tipo: "unica", texto: "Na sua avaliação, em que medida o projeto está alcançando seus objetivos?",
        opcoes: op("Não está alcançando os objetivos", "Está alcançando poucos objetivos", "Está alcançando parte dos objetivos", "Está alcançando a maioria dos objetivos", "Está alcançando todos os objetivos"),
      },
      { id: "q9", tipo: "texto", texto: "Qual é o principal resultado positivo observado na escola após a implantação do Projeto Valores?" },
      { id: "q10", tipo: "texto", texto: "Quais são os principais desafios para manter a metodologia e garantir a qualidade da execução?" },
      {
        id: "q11", tipo: "nota", texto: "Em uma escala de 0 a 10, quanto você recomendaria a continuidade do Projeto Valores na escola, considerando os resultados observados?",
        de: 0, ate: 10, pontaMin: "0 — Não recomendaria", pontaMax: "10 — Recomendaria plenamente",
      },
    ],
  },
];

export const TODAS_PERGUNTAS: Pergunta[] = BLOCOS.flatMap((b) => b.perguntas);
