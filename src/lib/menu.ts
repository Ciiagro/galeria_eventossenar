// Itens do menu lateral por perfil. Fica num arquivo só porque a barra lateral e os títulos das
// páginas usam a MESMA cor: cada página pega a cor do seu item no menu (veja TituloPagina).
import { HomeIcon, AlertIcon, UserIcon, CalendarIcon, CheckIcon, BuildingIcon, FileTextIcon, HeartIcon, ClipboardListIcon, BookOpenIcon, MegaphoneIcon, MapPinIcon, AwardIcon, ImageIcon } from "@/components/icons";
import type { Perfil } from "@/lib/api";

export type LinkMenu = { href: string; label: string; Icon: (p: { className?: string }) => JSX.Element; prefixo?: string; grupo?: string };

const linksBase: LinkMenu[] = [
  { href: "/", label: "Início", Icon: HomeIcon },
  { href: "/escolas", label: "Escolas", Icon: BuildingIcon },
];

const linksAdmin: LinkMenu[] = [
  { href: "/admin/pendencias", label: "Relatórios", Icon: AlertIcon },
  { href: "/admin/acoes-pedagogicas", label: "Ações Pedagógicas", Icon: ImageIcon },
  { href: "/admin/entregas", label: "Entregas", Icon: CheckIcon },
  { href: "/admin/responsaveis", label: "Coordenadores", Icon: UserIcon },
  { href: "/admin/certificados", label: "Certificados", Icon: AwardIcon },
  { href: "/admin/avaliacoes", label: "Pesquisa de Satisfação Coordenador", Icon: ClipboardListIcon },
  { href: "/admin/avaliacoes-familias", label: "Pesquisa de Satisfação Famílias", Icon: HeartIcon },
  { href: "/admin/avaliacoes-professores", label: "Pesquisa de Satisfação Professores", Icon: BookOpenIcon },
  { href: "/admin/sindicatos", label: "Sindicatos", Icon: MapPinIcon },
  { href: "/admin/equipe", label: "Equipe de apoio", Icon: HeartIcon },
  { href: "/admin/escolas-programa", label: "Escolas participantes", Icon: CheckIcon },
  { href: "/admin/ciclos", label: "Edições", Icon: CalendarIcon },
  { href: "/admin/auditoria", label: "Histórico do sistema", Icon: ClipboardListIcon },
];

// Material Pedagógico (apresentações, formações, cartilha...) — todos os perfis
const linkMaterial: LinkMenu = { href: "/material-instrucional", label: "Material Pedagógico", Icon: BookOpenIcon };

// Canal de Comunicação: o administrador envia comunicados; coordenadores e equipe de apoio leem (todos os perfis)
const linkComunicados: LinkMenu = { href: "/comunicados", label: "Comunicados", Icon: MegaphoneIcon };

// Termo de Adesão (documento para imprimir/assinar): só o administrador vê, logo depois do Início
const linkTermo: LinkMenu = { href: "/admin/termo-adesao", label: "Termo de Adesão", Icon: FileTextIcon, prefixo: "/admin/termo-adesao" };

// Coordenador do município: ficha de adesão ao programa
const linkAdesao: LinkMenu = { href: "/adesao/ficha", label: "Ficha de adesão", Icon: ClipboardListIcon };

// Coordenador do município: termo de compromisso (acompanhar as escolas e fazer a formação pedagógica)
const linkCompromisso: LinkMenu = { href: "/compromisso", label: "Termo de compromisso", Icon: FileTextIcon };

// Coordenador do município: certificado das 4 formações (32 horas)
const linkCertificado: LinkMenu = { href: "/certificado", label: "Certificado", Icon: AwardIcon };

// Coordenador do município: foto, telefones e senha
// Coordenador do município: avaliação do projeto (só aparece depois das 4 formações concluídas)
const linkAvaliacao: LinkMenu = { href: "/avaliacao", label: "Avaliação", Icon: ClipboardListIcon };

// Coordenador do município: lista de frequência das 4 formações
const linkFrequencia: LinkMenu = { href: "/frequencia", label: "Lista de frequência", Icon: ClipboardListIcon };

// Coordenador do município: declaração por formação e certificado dos professores
const linkDeclaracoes: LinkMenu = { href: "/declaracoes", label: "Declaração e certificado", Icon: AwardIcon };

const linkMeusDados: LinkMenu = { href: "/meus-dados", label: "Meus dados", Icon: UserIcon };

// Administrador: itens agrupados (a barra lateral mostra cada grupo recolhível; os itens de um grupo ficam juntos na lista)
function menuAdmin(): LinkMenu[] {
  const por = (href: string) => linksAdmin.find((l) => l.href === href)!;
  const g = (grupo: string, itens: LinkMenu[]) => itens.map((l) => ({ ...l, grupo }));
  return [
    linksBase[0],
    ...g("Adesão", [linkTermo, por("/admin/escolas-programa"), linksBase[1]]),
    ...g("Acompanhamento", [por("/admin/pendencias"), por("/admin/acoes-pedagogicas"), linkFrequencia, por("/admin/entregas")]),
    ...g("Coordenação", [por("/admin/responsaveis"), por("/admin/certificados")]),
    ...g("Pesquisa de Satisfação", [
      { ...por("/admin/avaliacoes"), label: "Coordenador" },
      { ...por("/admin/avaliacoes-familias"), label: "Famílias" },
      { ...por("/admin/avaliacoes-professores"), label: "Professores" },
    ]),
    linkComunicados,
    ...g("Cadastros", [por("/admin/equipe"), por("/admin/ciclos")]),
    por("/admin/sindicatos"),
    linkMaterial,
    por("/admin/auditoria"),
  ];
}

// Apoiador de Relatórios: consulta dos coordenadores dos municípios dele
const linkMeusCoordenadores: LinkMenu = { href: "/coordenadores", label: "Coordenadores", Icon: UserIcon };

export function montarLinks(perfil: Perfil | null): LinkMenu[] {
  // Responsável municipal: "Documentos" leva à lista de documentos do próprio município
  // (o admin tem o "Documentos" do Painel de Aprovação, em linksAdmin).
  const linkDocumentosMunicipio: LinkMenu[] =
    perfil?.role === "municipio" && perfil.municipio_id
      ? [
          { href: `/municipios/${perfil.municipio_id}`, label: "Relatórios", Icon: FileTextIcon },
          { href: `/municipios/${perfil.municipio_id}/acoes`, label: "Ações Pedagógicas", Icon: ImageIcon },
        ]
      : perfil?.role === "apoiador_visitas" && perfil.municipio_ids?.length
        ? [
            { href: `/municipios/${perfil.municipio_ids[0]}`, label: "Relatórios", Icon: FileTextIcon },
            { href: `/municipios/${perfil.municipio_ids[0]}/acoes`, label: "Ações Pedagógicas", Icon: ImageIcon },
          ]
        : [];
  // Apoiador de Relatórios: fila de análise dos documentos (o admin valida depois)
  const linkAnalise: LinkMenu[] =
    perfil?.role === "apoiador_relatorios"
      ? [
          { href: "/analise", label: "Relatórios", Icon: ClipboardListIcon },
          { href: "/analise/acoes", label: "Ações Pedagógicas", Icon: ImageIcon },
          { href: "/admin/certificados", label: "Certificados", Icon: AwardIcon },
        ]
      : [];
  // Coordenador que ainda aguarda a liberação do município não vê "Escolas": as escolas são escolhidas
  // e corrigidas na própria Ficha de adesão. Depois da aprovação o item aparece, para completar o cadastro.
  const aguardandoLiberacao = perfil?.role === "municipio" && !perfil.municipio_id;
  const linkEscolas: LinkMenu[] = aguardandoLiberacao ? [] : linksBase.slice(1);
  // "Início" também não aparece nesse caso: ele só levaria de volta para a Ficha de adesão.
  const linkInicio: LinkMenu[] = aguardandoLiberacao ? [] : [linksBase[0]];
  return perfil?.role === "admin"
    ? menuAdmin().filter((l) => perfil.superusuario || !["/admin/auditoria", "/admin/sindicatos", "/escolas"].includes(l.href))
    
    : perfil?.role === "municipio"
      ? (() => {
          // Coordenador: itens agrupados (seções recolhíveis) para o menu não ficar carregado
          const g = (grupo: string, itens: LinkMenu[]) => itens.map((l) => ({ ...l, grupo }));
          // antes de a adesão ser aprovada na edição: só a ficha de adesão e o material pedagógico
          if (aguardandoLiberacao) return [...g("Adesão", [linkAdesao]), linkMaterial];
          return [
            ...linkInicio,
            ...g("Adesão", [linkAdesao, linkCompromisso]),
            ...g("Acompanhamento", [...linkDocumentosMunicipio, ...linkEscolas, linkFrequencia, linkDeclaracoes]),
            linkComunicados,
            linkMaterial,
            ...g("Coordenação", [...(perfil.avaliacao_liberada ? [linkAvaliacao] : []), linkCertificado, linkMeusDados]),
          ];
        })()
      : [...linkInicio, linkComunicados, ...linkDocumentosMunicipio, ...linkAnalise, ...linkEscolas, linkMaterial, ...(perfil?.role === "apoiador_relatorios" ? [linkMeusCoordenadores, linkFrequencia] : [])];
}

// Páginas que não têm item no menu e herdam a cor/seleção de outra página
const PAGINA_PAI: Record<string, string> = { "/admin/relatorio-participantes": "/admin/escolas-programa" };

export function linkAtivo(link: LinkMenu, pathname: string | null) {
  if (pathname && PAGINA_PAI[pathname]) pathname = PAGINA_PAI[pathname];
  return pathname === link.href || Boolean(link.prefixo && pathname?.startsWith(link.prefixo));
}

// Cor de cada item = posição dele no menu (a MESMA da barra lateral, para o título da página combinar com o item escolhido)
export const CORES_ICONES = ["#8E5BB5", "#E03A3E", "#2F9E62", "#C98A00", "#2678C4", "#D6458F", "#14909E", "#E0702B", "#4F5BD5", "#6B9E1A"];

export function corDoItem(indice: number) {
  const c = CORES_ICONES[indice % CORES_ICONES.length];
  return { barra: c, fundo: `${c}44`, texto: `color-mix(in srgb, ${c} 55%, #000)`, sobre: "#FFFFFF" };
}
