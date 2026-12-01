// Nicho do produto → cor de destaque dos títulos/legendas, look de cor e estilo da trilha
// (skill findflow-edicao, seções 4, 5 e trilha; tabelas do editor-video-vendas 10, 11.0 e 15.1).

// look: filtros ffmpeg suaves, iguais em todas as cenas (vídeo de IA: quase nada + nitidez leve)
const LOOK_CASA = 'eq=brightness=0.03:contrast=1.05,vibrance=intensity=0.1';
const LOOK_MODA = 'colortemperature=temperature=6100:mix=0.5,eq=contrast=1.05';
const LOOK_TECH = 'eq=contrast=1.08,vibrance=intensity=0.15,colortemperature=temperature=6700:mix=0.5';
const LOOK_ALIMENTO = 'colortemperature=temperature=6000:mix=0.5,vibrance=intensity=0.2';

export const NICHOS = {
  papelaria: { cor: '#F06EA9', look: LOOK_CASA, musica: 'fofo' },
  infantil: { cor: '#F06EA9', look: LOOK_CASA, musica: 'fofo' },
  beleza: { cor: '#B57EDC', look: LOOK_CASA, musica: 'beleza' },
  moda: { cor: '#FF6B9A', look: LOOK_MODA, musica: 'moda' },
  casa: { cor: '#2BB673', look: LOOK_CASA, musica: 'casa' },
  organizacao: { cor: '#3B82F6', look: LOOK_CASA, musica: 'casa' },
  tech: { cor: '#22C3EE', look: LOOK_TECH, musica: 'tech' },
  fitness: { cor: '#FF7A1A', look: LOOK_CASA, musica: 'fitness' },
  pet: { cor: '#F59E0B', look: LOOK_CASA, musica: 'fofo' },
  alimentos: { cor: '#F97316', look: LOOK_ALIMENTO, musica: 'sabor' },
};

/** Estilos de trilha (seção 15.1): descrição em inglês para o gerador (ACE-Step) + BPM. */
export const ESTILOS_MUSICA = {
  casa: { nome: 'Casa (acústico alegre)', bpm: 108, tags: 'upbeat acoustic pop, fingerpicked acoustic guitar, light claps, shaker, bright major key, happy, clean, instrumental' },
  tech: { nome: 'Tecnologia (eletrônica moderna)', bpm: 124, tags: 'modern electronic, synth arpeggio, deep bass, soft pad, minor key, sleek, instrumental' },
  cinema: { nome: 'Cinema (épica)', bpm: 96, tags: 'cinematic epic, strings, warm pad, timpani, minor key, inspiring, instrumental' },
  moda: { nome: 'Moda (pop dançante)', bpm: 112, tags: 'dance pop, light funk groove, plucked synth, syncopated bass, minor key, stylish, instrumental' },
  beleza: { nome: 'Beleza (lo-fi chill)', bpm: 86, tags: 'lofi chill, electric piano, soft mellow beat, major key, dreamy, relaxing, instrumental' },
  fofo: { nome: 'Fofo (brincalhão)', bpm: 116, tags: 'playful cute, glockenspiel, ukulele, light beat, major key, cheerful, instrumental' },
  fitness: { nome: 'Fitness (energética)', bpm: 128, tags: 'energetic electronic workout, arpeggio, synth stabs, strong kick, minor key, motivating, instrumental' },
  sabor: { nome: 'Sabor (bossa leve)', bpm: 96, tags: 'light bossa nova, nylon guitar, electric piano, shaker, major key, warm, instrumental' },
};

/** Look extra de todo clipe de IA (seção 10: "quase nada" + nitidez leve). */
// todos os clipes com o MESMO tratamento: leve nitidez + grão fino de câmera (o clipe falado não destoa dos do Wan)
export const LOOK_IA = 'eq=contrast=1.03,cas=strength=0.3,noise=c0s=4:c0f=t+u';

export const dadosNicho = (nicho) => NICHOS[nicho] ?? NICHOS.casa;
