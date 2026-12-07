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
  notas: string;
  historico: { quando: string; texto: string }[];
  usuario_origem: string;
  info: Record<string, string>;
  info_quando: string;
  oculto: boolean;
  remocao: Remocao | null;
};

export type Terceiro = { nome: string; desc: string; url: string };

export type Resolvido = { url: string; nome: string; desc: string; origem: string };

export type ItemConfig = { nome: string; ok: boolean; valor: string };
