export type Remocao = {
  estado: 'pendente' | 'executando' | 'feito' | 'erro';
  msg: string;
  quando: string;
};

export type Cliente = {
  id: string;
  host: string;
  dns: string;
  ip: string;
  os: string;
  online: boolean;
  visto: string;
  apelido: string;
  usuario: string;
  telefone: string;
  senha: string;          // senha do Windows (tela bloqueada), so neste PC
  notas: string;
  historico: { quando: string; texto: string }[];
  usuario_origem: string;
  info: Record<string, string>;
  info_quando: string;
  oculto: boolean;
  remocao: Remocao | null;
};

export type Terceiro = { nome: string; desc: string; url: string };

export type Resolvido = { url: string; nome: string; desc: string; origem: string; opcoes?: { url: string; linha: string }[] };

export type ItemConfig = { nome: string; ok: boolean; valor: string };

// ------------------------------------------------ menu do kit (menu.json)
export type Passo = { nome: string; url?: string; script?: string };

export type ItemMenu = {
  tipo: 'interno' | 'script' | 'submenu' | 'sequencia';
  nome: string;
  desc?: string;
  oculto?: boolean;
  id?: string;            // interno
  antes?: Passo[];        // interno
  depois?: Passo[];       // interno
  url?: string;           // script
  script?: string;        // script
  janela?: boolean;       // script
  itens?: ItemMenu[];     // submenu
  passos?: Passo[];       // sequencia
};

export type MenuKit = { versao: number; itens: ItemMenu[] };

export type ScriptProprio = { nome: string; tamanho: number; usado_em: string[] };

// ------------------------------------------------ IAs
export type IA = { id: string; auto?: boolean; ativa?: boolean; grupo?: string; nome: string; tipo: 'claude-code' | 'anthropic' | 'openai'; modelo: string; conta?: string; url?: string; chave?: string };
export type ContaClaude = { dir: string; nome: string; logado: boolean };
export type ListaIAs = { padrao: string; ias: IA[]; contas: ContaClaude[]; tem_claude: boolean };

export type Analise = { ia: string; resumo: string; risco: string; faz: string[]; atencao: { trecho: string; motivo: string }[] };
export type LinhaDiff = { t: '+' | '-' | ' ' | '@'; l: string };
export type Correcao = { ia: string; explicacao: string; codigo: string; diff: LinhaDiff[] };
