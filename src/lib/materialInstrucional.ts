// Links do "Material Pedagógico" (Google Drive), organizados por categoria.
// Para incluir/trocar um material, é só editar esta lista.

export type MaterialLink = { titulo: string; url: string };

export type CategoriaMaterial = {
  id: string;
  titulo: string;
  descricao: string;
  links: MaterialLink[];
};

export const MATERIAL_INSTRUCIONAL: CategoriaMaterial[] = [
  {
    id: "apresentacao",
    titulo: "Apresentação do Projeto",
    descricao: "Apresentação para conhecer o projeto.",
    links: [
      { titulo: "Apresentação do Projeto", url: "https://drive.google.com/file/d/1ufgEgDi_u38sfCgME91Osr6TOxz_zp3J/view" },
    ],
  },
  {
    id: "formacao",
    titulo: "Formação de Professores",
    descricao: "Materiais das quatro formações.",
    links: [
      { titulo: "1ª Formação", url: "https://drive.google.com/file/d/1Uf6Keo3k-51En0NFVheQ8DaCPl_DUwRH/view" },
      { titulo: "2ª Formação", url: "https://drive.google.com/file/d/1MILsUoNDn-HTl56jibAIXvqRtrI2GCRM/view" },
      { titulo: "3ª Formação", url: "https://drive.google.com/file/d/1ceRMjipLsHBFX-ckC4TcNsCjoEc3IxNh/view" },
      { titulo: "4ª Formação", url: "https://drive.google.com/file/d/1L72F7aP1a7g3Bx3JCCbzuL-gY-IYC1JD/view" },
    ],
  },
  {
    id: "cartilha",
    titulo: "Guia do Professor",
    descricao: "Material de apoio ao professor.",
    links: [
      { titulo: "Guia do Professor", url: "https://drive.google.com/file/d/1-H_X1BG7o7XQdfcATjcbCDkOeSkjqBO-/view" },
    ],
  },
  {
    id: "norteador",
    titulo: "Documento Norteador",
    descricao: "Documento de referência do projeto.",
    links: [
      { titulo: "Documento Norteador", url: "https://drive.google.com/file/d/1mM5NEkf-zepGDVr1wKMshBHlTVA9bP__/view" },
    ],
  },
];
