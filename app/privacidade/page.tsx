import Link from "next/link";

export const metadata = { title: "Política de privacidade e segurança — Projeto Valores" };

const SECOES: { titulo: string; itens: string[] }[] = [
  {
    titulo: "1. Quem somos e para que serve este sistema",
    itens: [
      "Este sistema é usado pelo SENAR Ceará (Sistema FAEC/SENAR Ceará — Sindicato Rural) para acompanhar o Projeto Valores nos municípios e nas escolas participantes: adesão, termo de compromisso, envio de relatórios e ações, avaliações, certificados e galeria pública.",
    ],
  },
  {
    titulo: "2. Quais dados são tratados",
    itens: [
      "Coordenadores e apoiadores: nome, CPF, e-mail, telefone, município de atuação, função e as informações que a própria pessoa preenche nas fichas, termos e avaliações.",
      "Assinatura do termo de compromisso: data e hora, endereço de acesso (IP) e tipo de navegador, para comprovar a assinatura.",
      "Relatórios, listas de presença, fotos e vídeos de ações realizadas nas escolas, enviados pelos coordenadores.",
      "Escolas: nome, endereço, localização e números do programa (professores e matrículas informados na ficha de adesão).",
      "Famílias: o formulário de avaliação é anônimo. Não pedimos nome, CPF nem qualquer dado pessoal. Registramos apenas o município, a escola e as respostas.",
    ],
  },
  {
    titulo: "3. Para que usamos os dados",
    itens: [
      "Cadastrar e identificar quem participa do projeto e controlar o acesso ao sistema.",
      "Registrar a adesão e a assinatura dos termos.",
      "Acompanhar a execução do projeto, validar os materiais enviados e emitir certificados.",
      "Medir os resultados e apoiar decisões sobre o projeto, por meio das avaliações e dos painéis.",
      "Divulgar, na galeria pública, resultados e ações do projeto.",
    ],
  },
  {
    titulo: "4. Imagens de crianças",
    itens: [
      "O Termo de Adesão assinado pelo município trata da captação e do uso de imagem e voz. Nele, o município se compromete a obter previamente as autorizações necessárias, especialmente dos pais ou responsáveis legais dos alunos menores de idade.",
      "Por isso, fotos e vídeos com crianças só devem ser enviados ao sistema quando essas autorizações já tiverem sido obtidas.",
      "Parte do material enviado pode ser exibida na galeria pública. Se um responsável pedir a retirada de uma imagem, o pedido deve ser feito pelos canais indicados no item 8, e o material será avaliado para retirada.",
    ],
  },
  {
    titulo: "5. Com quem os dados são compartilhados",
    itens: [
      "Os dados são acessados pela equipe do SENAR Ceará e, no que lhes cabe, pelos coordenadores e apoiadores do projeto, conforme o perfil de cada um.",
      "Para o sistema funcionar, usamos serviços de hospedagem, banco de dados, armazenamento de arquivos e envio de e-mails. Esses serviços tratam os dados apenas para operar o sistema.",
      "Não vendemos dados pessoais.",
    ],
  },
  {
    titulo: "6. Como protegemos os dados",
    itens: [
      "O acesso ao sistema exige login, e cada perfil enxerga somente o que precisa para o seu trabalho.",
      "A comunicação com o sistema é feita por conexão segura (HTTPS).",
      "A assinatura do termo de compromisso usa um código enviado ao e-mail da pessoa.",
      "O acesso administrativo é restrito à equipe responsável.",
      "Nenhum sistema é totalmente livre de riscos. Se houver um incidente que possa afetar os seus dados, as pessoas envolvidas serão avisadas, conforme a lei.",
    ],
  },
  {
    titulo: "7. Por quanto tempo guardamos os dados",
    itens: [
      "Guardamos os dados pelo tempo necessário para executar o projeto e cumprir obrigações legais e de prestação de contas. Depois disso, os dados são eliminados ou anonimizados.",
    ],
  },
  {
    titulo: "8. Seus direitos",
    itens: [
      "Conforme a Lei Geral de Proteção de Dados (Lei nº 13.709/2018), você pode pedir: confirmação de que tratamos seus dados, acesso, correção de dados incorretos, anonimização ou eliminação quando cabível, e informações sobre o compartilhamento.",
      "Para fazer um pedido, procure o SENAR Ceará pelos canais oficiais de atendimento ou fale com a coordenação do projeto no seu município.",
    ],
  },
  {
    titulo: "9. Mudanças nesta política",
    itens: ["Podemos atualizar esta política quando o sistema mudar. A versão mais recente fica sempre nesta página."],
  },
];

export default function PrivacidadePage() {
  return (
    <div className="min-h-screen bg-[#f3f7f2] text-brand-dark">
      <header className="bg-white shadow-sm">
        <div className="h-1 w-full" style={{ background: "linear-gradient(90deg, #0f4a35 0%, #2f9e62 55%, #a3e635 100%)" }} aria-hidden />
        <div className="mx-auto flex w-full max-w-[120rem] items-center justify-between gap-4 px-4 py-3 sm:px-8 2xl:px-12">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-sistema-header.png" alt="Sistema FAEC SENAR Ceará — Sindicato Rural" width={800} height={294} className="h-10 w-auto sm:h-12" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-valores-hd.png" alt="Projeto Valores" className="h-12 w-auto sm:h-14" />
        </div>
      </header>

      <main className="mx-auto w-full max-w-[120rem] space-y-4 px-4 py-4 sm:px-8 2xl:px-12">
        {/* abertura, no mesmo padrão das páginas da galeria */}
        <section className="rounded-2xl border border-black/5 bg-white px-5 py-5 shadow-sm sm:px-8">
          <h1 className="text-2xl font-extrabold leading-tight sm:text-3xl">
            Política de <span className="bg-[linear-gradient(transparent_65%,#81B61E66_65%)] px-0.5">privacidade e segurança</span>
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-brand-dark/90 sm:text-base">
            Projeto Valores · Sistema FAEC/SENAR Ceará. Explicamos de forma simples quais dados usamos e como cuidamos deles.
          </p>
        </section>

        <div className="grid gap-4 lg:grid-cols-2">
          {SECOES.map((s) => (
            <section key={s.titulo} className="rounded-2xl border border-black/5 bg-white p-5 shadow-sm sm:p-7">
              <h2 className="text-xl font-extrabold leading-tight sm:text-2xl">{s.titulo}</h2>
              <span className="mb-3 mt-1 block h-1 w-10 rounded-full bg-[#2F9E62]" aria-hidden="true" />
              <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-brand-dark/85 marker:text-[#2F9E62] sm:text-base">
                {s.itens.map((t) => <li key={t}>{t}</li>)}
              </ul>
            </section>
          ))}
        </div>

        <p className="pt-2 text-center text-sm">
          <Link href="/login" className="font-semibold text-brand-light underline">Voltar ao sistema</Link>
        </p>
      </main>
    </div>
  );
}
