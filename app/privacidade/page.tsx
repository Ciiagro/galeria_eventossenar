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

const ESTILOS: { cor: string; fundo: string; icone: React.ReactNode }[] = [
  { cor: "#12A04A", fundo: "#E8F5EC", icone: <path d="M3 21h18M5 21V8l7-4 7 4v13M9 21v-6h6v6" /> },
  { cor: "#7C3AED", fundo: "#F1E9FD", icone: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" /></> },
  { cor: "#1F6FB5", fundo: "#E6F0FB", icone: <><path d="M12 20v-8M12 12 7 7M12 12l5-5" /><circle cx="12" cy="4" r="1.5" /></> },
  { cor: "#E11D74", fundo: "#FCE7F1", icone: <><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="9" cy="11" r="2" /><path d="m21 16-5-5-8 8" /></> },
  { cor: "#B07A00", fundo: "#FFF3D6", icone: <><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="6" r="2.5" /><circle cx="18" cy="18" r="2.5" /><path d="m8.2 10.8 7.6-3.6M8.2 13.2l7.6 3.6" /></> },
  { cor: "#0B6B3A", fundo: "#E1F3E8", icone: <><path d="M12 3 4 6v6c0 5 3.4 8 8 9 4.6-1 8-4 8-9V6z" /><path d="m9 12 2 2 4-4" /></> },
  { cor: "#C2410C", fundo: "#FFEFE0", icone: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></> },
  { cor: "#1F6FB5", fundo: "#E6F0FB", icone: <><path d="M12 3v18M5 7h14" /><path d="M5 7 2.5 14a3 3 0 0 0 5 0zM19 7l-2.5 7a3 3 0 0 0 5 0z" /></> },
  { cor: "#475569", fundo: "#EEF1F5", icone: <><path d="M21 12a9 9 0 1 1-3-6.7M21 4v5h-5" /></> },
];

export default function PrivacidadePage() {
  return (
    <div className="min-h-screen bg-gradient-to-b from-[#f4faf6] via-[#f7fbf8] to-[#fff6e8]">
      <header className="bg-white shadow-sm">
        <div className="h-1 w-full" style={{ background: "linear-gradient(90deg, #0f4a35 0%, #2f9e62 55%, #a3e635 100%)" }} aria-hidden />
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4 px-4 py-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-sistema-header.png" alt="Sistema FAEC SENAR Ceará — Sindicato Rural" width={800} height={294} className="h-10 w-auto sm:h-12" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-valores-hd.png" alt="Projeto Valores" className="h-12 w-auto sm:h-14" />
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-3 pb-10 pt-6 sm:px-4 sm:pt-8">
        {/* faixa de abertura */}
        <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0f4a35] via-[#0B6B3A] to-[#2f9e62] p-6 text-white shadow-md sm:p-9">
          <div className="pointer-events-none absolute -right-10 -top-10 h-48 w-48 rounded-full bg-white/10" aria-hidden />
          <div className="pointer-events-none absolute -bottom-16 right-24 h-40 w-40 rounded-full bg-[#a3e635]/20" aria-hidden />
          <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6">
            <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/30">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="h-9 w-9" aria-hidden="true">
                <path d="M12 3 4 6v6c0 5 3.4 8 8 9 4.6-1 8-4 8-9V6z" />
                <path d="m9 12 2 2 4-4" />
              </svg>
            </span>
            <div>
              <h1 className="text-2xl font-extrabold leading-tight sm:text-4xl">Política de privacidade e segurança</h1>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/90 sm:text-base">
                Projeto Valores · Sistema FAEC/SENAR Ceará. Explicamos de forma simples quais dados usamos e como cuidamos deles.
              </p>
            </div>
          </div>
        </section>

        {/* atalhos para as seções */}
        <nav aria-label="Seções" className="mt-5 flex flex-wrap gap-2">
          {SECOES.map((s, i) => (
            <a key={s.titulo} href={`#secao-${i + 1}`} className="rounded-full border border-black/10 bg-white px-3 py-1.5 text-xs font-semibold text-brand-dark/80 shadow-sm transition hover:border-[#12A04A] hover:text-[#0B6B3A]">
              {s.titulo.replace(/^\d+\.\s*/, "")}
            </a>
          ))}
        </nav>

        <div className="mt-5 space-y-4">
          {SECOES.map((s, i) => {
            const e = ESTILOS[i % ESTILOS.length];
            return (
              <section key={s.titulo} id={`secao-${i + 1}`} style={{ borderLeftColor: e.cor }} className="scroll-mt-4 rounded-2xl border border-l-[6px] border-y-black/5 border-r-black/5 bg-white p-5 shadow-sm sm:p-6">
                <div className="flex items-center gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={{ background: e.fundo, color: e.cor }} aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6">{e.icone}</svg>
                  </span>
                  <h2 className="text-lg font-extrabold leading-snug text-brand-dark sm:text-xl">{s.titulo}</h2>
                </div>
                <ul className="mt-4 space-y-2.5 text-[0.9375rem] leading-relaxed text-brand-dark/85 sm:text-base">
                  {s.itens.map((t) => (
                    <li key={t} className="flex gap-3">
                      <span className="mt-[0.45rem] h-2 w-2 shrink-0 rounded-full" style={{ background: e.cor }} aria-hidden="true" />
                      <span>{t}</span>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>

        <p className="mt-8 text-center">
          <Link href="/login" className="inline-flex items-center gap-2 rounded-full bg-[#0B6B3A] px-6 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#0f4a35]">
            ← Voltar ao sistema
          </Link>
        </p>
      </main>
    </div>
  );
}
