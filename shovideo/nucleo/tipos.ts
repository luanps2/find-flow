// Tipos do núcleo do ShoVideo (compartilhado entre o desktop e o Android). Só sintaxe "apagável" (o Node 24 e o
// Electron rodam este arquivo direto, sem compilar; no Android ele vai num pacote feito pelo esbuild).

export type Nicho = 'casa' | 'beleza' | 'moda' | 'tech' | 'pet' | 'infantil' | 'papelaria' | 'fitness' | 'alimentos' | 'organizacao';

export type OrigemCena = 'vendedor' | 'avaliacao' | 'foto' | 'ia' | 'minha'; // ia = foto do produto animada com IA (Wan, só no PC)

/** Um trecho que pode entrar no vídeo (clipe de um vídeo, ou uma foto com movimento). */
export interface Cena {
  id: string;
  origem: OrigemCena;
  tipo: 'clipe' | 'foto';
  arquivo: string; // vídeo de onde sai o trecho (ou a foto)
  inicio: number; // s (clipe)
  duracao: number; // s
  miniatura?: string;
  nota?: number; // qualidade do trecho (maior = melhor): bem iluminado e estável
  descartada?: string | null; // motivo (curta, escura, tela preta, tremida): fica fora da grade
}

export interface ProdutoSv {
  itemId: string;
  nome: string;
  nicho?: Nicho | string | null;
  loja?: string | null;
  loja_tipo?: string | null;
  link?: string; // o SEU link de afiliado curto
}

export type Papel = 'gancho' | 'detalhe' | 'beneficio' | 'prova' | 'cta';

export interface CenaRoteiro {
  papel: Papel;
  narracao: string;
  titulo: string; // texto na tela (palavra-chave em CAIXA ALTA)
}

export interface Roteiro {
  texto: string; // narração inteira (o que aparece na caixa "O roteiro")
  cenas: CenaRoteiro[];
  emojis: [string, string];
  hashtags: string[];
}

/** Anti-ban: foto real do produto em tela cheia nos primeiros 0,5 s, figurinha no canto inferior esquerdo, ou as duas. */
export type AntiBan = 'foto_inicio' | 'figurinha' | 'as_duas' | 'nenhum';

/** De onde saíram as cenas do vídeo (mostrado na tela). */
export type Fonte = 'videos' | 'ia' | 'fotos' | 'minhas';

export interface Opcoes {
  quantidade: number; // 1–6
  qualidade: 'padrao' | 'hd'; // 720p | 1080p
  antiBan: AntiBan;
  narracao: boolean;
  vozGenero: 'feminina' | 'masculina';
  voz?: string | null;
  gancho: { ativo: boolean; arquivo?: string | null };
  textos: { ativo: boolean; estilo: 'sem_fundo' | 'com_fundo' };
  legendas: boolean;
  musica: { modo: 'nenhuma' | 'biblioteca' | 'arquivo'; arquivo?: string | null; volume: number; abaixar: boolean };
  duracao: 12 | 15 | 20;
}

/** Plano de uma variação: cada vídeo sai diferente (ordem, gancho, roteiro, voz; um "só música"). */
export interface Variacao {
  numero: number;
  ordem: string[]; // ids das cenas, na ordem
  gancho: string | null; // id da cena (ou arquivo de gancho) que abre o vídeo
  voz: string | null; // null = só música
  roteiro: number; // índice da variante de roteiro
  soMusica: boolean;
}
