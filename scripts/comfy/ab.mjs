// A/B de modelos de vídeo (Parte C4): a MESMA imagem e o MESMO prompt em 3 variantes →
// mp4 de cada uma + lado a lado + folha de contato + tempos (ab.json).
//   node scripts/comfy/ab.mjs <imagem> <pasta_saida> <arquivo_prompt.txt> [variantes=a,b,c] [segundos=3]
// a = LTX-2.3 como hoje (comfy/ltx_i2v_api.json pelo mapa)
// b = LTX-2.3 "qualidade": LoRA distilled 0,3, 16 passos na 1ª passada, cfg 2,5 (com negativo de verdade)
// c = Wan 2.2 14B I2V fp8 + Lightning (4 passos), 480x832, 16 fps
// d = LTX-2.3 first/last frame (C1): quadro final = a imagem da cena editada pelo Qwen (variável AB_FIM = imagem final)
import fs from 'node:fs';
import path from 'node:path';
import { carregarConfig, RAIZ } from '../../src/config.js';
import { enviarImagem, executarWorkflow, baixarSaida, apagarDoComfy, liberarVram, SUBPASTA_UPLOAD } from '../../src/provedores/comfy/cliente.js';
import { workflowVideo, workflowVideoFLF, novaSeed } from '../../src/provedores/comfy/workflows.js';
import { ffmpeg } from '../../src/exec.js';

export const NEGATIVO_REALISMO = 'CGI, 3D render, plastic skin, morphing, warping, frozen person, static hands, floating objects, '
  + 'sliding without wheels turning, extra limbs, text, captions, subtitles, letters, watermark';

const SIGMAS_16 = '1.0, 0.996, 0.993, 0.99, 0.986, 0.981, 0.975, 0.965, 0.95, 0.925, 0.89, 0.84, 0.76, 0.64, 0.47, 0.25, 0.0';

const lerWf = (arq) => JSON.parse(fs.readFileSync(path.join(RAIZ, 'comfy', arq), 'utf8'));

export function variante(letra, { imagem, imagemFinal, prompt, segundos, seed }) {
  if (letra === 'd') {
    const { workflow: wf, no_saida } = workflowVideoFLF({ imagem, imagemFinal, prompt, largura: 704, altura: 1216, duracao: segundos, fps: 25, seed });
    return { wf, no_saida };
  }
  if (letra === 'a' || letra === 'b') {
    const { workflow: wf, no_saida } = workflowVideo({ imagem, prompt, largura: 704, altura: 1216, duracao: segundos, fps: 25, seed });
    // o negativo de realismo (C3) já vem do mapa.json
    if (letra === 'b') {
      wf['320:285'].inputs.strength_model = 0.3;
      wf['320:306'].inputs.sigmas = SIGMAS_16;
      wf['320:314'].inputs.cfg = 2.5;
    }
    return { wf, no_saida };
  }
  if (letra === 'c') {
    const wf = lerWf('wan22_i2v_api.json');
    wf['97'].inputs.image = imagem;
    wf['129:93'].inputs.text = prompt;
    wf['129:89'].inputs.text = `${wf['129:89'].inputs.text}, ${NEGATIVO_REALISMO}`;
    wf['129:98'].inputs.width = 480;
    wf['129:98'].inputs.height = 832;
    wf['129:161'].inputs.value = segundos;
    wf['129:131'].inputs.value = true; // Lightning (4 passos)
    wf['129:86'].inputs.noise_seed = seed;
    return { wf, no_saida: '108' };
  }
  throw new Error(`variante desconhecida: ${letra}`);
}

export const NOMES = { a: 'LTX-2.3 atual', b: 'LTX-2.3 qualidade', c: 'Wan 2.2 + Lightning', d: 'LTX-2.3 FLF2V' };

async function folhaDeContato(videos, saida) {
  // 6 quadros de cada variante numa linha; uma linha por variante
  const linhas = [];
  for (const [i, v] of videos.entries()) {
    const l = `${saida}.l${i}.jpg`;
    await ffmpeg(['-i', v.arquivo, '-vf', `fps=6/${v.segundos},scale=300:520,setsar=1,tile=6x1:padding=4,drawtext=fontfile='C\\:/Windows/Fonts/arialbd.ttf':text='${v.rotulo}':x=10:y=10:fontsize=28:fontcolor=white:box=1:boxcolor=black@0.6`, '-frames:v', '1', l]);
    linhas.push(l);
  }
  await ffmpeg([...linhas.flatMap((l) => ['-i', l]), '-filter_complex', `${linhas.map((_, i) => `[${i}]scale=1800:-2[s${i}]`).join(';')};${linhas.map((_, i) => `[s${i}]`).join('')}vstack=${linhas.length}`, '-frames:v', '1', saida]);
  linhas.forEach((l) => fs.unlinkSync(l));
}

async function ladoALado(videos, saida) {
  const ins = videos.flatMap((v) => ['-i', v.arquivo]);
  const f = videos.map((v, i) => `[${i}:v]fps=25,scale=-2:960,drawtext=fontfile='C\\:/Windows/Fonts/arialbd.ttf':text='${v.rotulo}':x=10:y=10:fontsize=30:fontcolor=white:box=1:boxcolor=black@0.6[v${i}]`).join(';');
  await ffmpeg([...ins, '-filter_complex', `${f};${videos.map((_, i) => `[v${i}]`).join('')}hstack=${videos.length}`, '-an', '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', saida]);
}

if (process.argv[1]?.endsWith('ab.mjs')) {
  const [, , img, pasta, arqPrompt, quais = 'a,b,c', seg = '3'] = process.argv;
  const cfg = carregarConfig();
  const prompt = fs.readFileSync(arqPrompt, 'utf8').trim();
  const segundos = Number(seg);
  fs.mkdirSync(pasta, { recursive: true });
  const seed = novaSeed();
  const nomeUp = `ab_${path.basename(pasta)}${path.extname(img)}`;
  const enviada = await enviarImagem(cfg, img, nomeUp);
  const imagemFinal = process.env.AB_FIM ? await enviarImagem(cfg, process.env.AB_FIM, `fim_${nomeUp}`) : null;
  const anterior = fs.existsSync(path.join(pasta, 'ab.json')) ? JSON.parse(fs.readFileSync(path.join(pasta, 'ab.json'), 'utf8')) : null;
  const res = { imagem: img, prompt, segundos, seed, variantes: { ...(anterior?.variantes ?? {}) } };
  const videos = [];
  for (const letra of quais.split(',').filter((x) => x && x !== 'nenhuma')) {
    const { wf, no_saida } = variante(letra, { imagem: enviada, imagemFinal, prompt, segundos, seed });
    const destino = path.join(pasta, `${letra}.mp4`);
    try {
      await liberarVram(cfg); // troca de modelo: começa com a VRAM vazia (tempo justo)
      const r = await executarWorkflow(cfg, wf, { tipo: 'video', aoLinha: (l) => console.log(`[${letra}] ${l}`) });
      const s = r.saidas.find((x) => x.no === no_saida) ?? r.saidas[0];
      await baixarSaida(cfg, s, destino);
      apagarDoComfy(cfg, s);
      res.variantes[letra] = { nome: NOMES[letra], segundos_gpu: r.segundos, arquivo: destino };
      videos.push({ arquivo: destino, rotulo: `${letra}) ${NOMES[letra]} ${r.segundos}s`, segundos });
      console.log(`${letra}: ${r.segundos}s → ${destino}`);
    } catch (e) {
      res.variantes[letra] = { nome: NOMES[letra], erro: e.message };
      console.log(`${letra}: FALHOU ${e.message}`);
    }
    fs.writeFileSync(path.join(pasta, 'ab.json'), JSON.stringify(res, null, 2));
  }
  apagarDoComfy(cfg, { filename: nomeUp, subfolder: SUBPASTA_UPLOAD, type: 'input' });
  // folha e lado a lado com TODAS as variantes já feitas nesta pasta
  videos.length = 0;
  for (const [l, v] of Object.entries(res.variantes).sort()) if (v.arquivo && fs.existsSync(v.arquivo)) videos.push({ arquivo: v.arquivo, rotulo: `${l}) ${v.nome} ${v.segundos_gpu}s`, segundos });
  if (videos.length) {
    await folhaDeContato(videos, path.join(pasta, 'folha_contato.jpg'));
    await ladoALado(videos, path.join(pasta, 'lado_a_lado.mp4'));
  }
  console.log(JSON.stringify(res.variantes, null, 2));
}
