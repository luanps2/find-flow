// Executa o Claude Code em modo não interativo (claude -p) para "gerar roteiros do dia".
// Permissões mínimas: ler o projeto, escrever/editar só na pasta de trabalho, e rodar só o validar.js.
import { existsSync, readdirSync, statSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { RAIZ, pastaSaida } from './config.js';
import { textoFolhas, textoRodizio } from './modelos.js';
import { lerDados, gravarDados } from './dados.js';

export const FERRAMENTAS_PERMITIDAS = [
  'Read',
  'Glob',
  'Grep',
  'Write(saida/**)',
  'Edit(saida/**)',
  'Bash(node src/validar.js:*)',
];

/**
 * Regra de gravação para uma pasta FORA do projeto (ex.: C:\FindFlow\trabalho, no SSD):
 * o Claude Code só aceita no formato "Edit(//c/FindFlow/trabalho/**)" (testado em 2026-11-28),
 * junto com --add-dir. Dentro do projeto, a regra relativa "Write(saida/**)" já basta.
 */
/** Texto do pedido "gerar roteiros do dia" com a pasta dos produtos (pode estar no SSD, fora do projeto). */
export function pedidoRoteiros(cfg, dia, versoes = null) {
  const pasta = path.join(pastaSaida(cfg), dia);
  return `gerar roteiros do dia ${dia} (${versoes ?? cfg.produzir?.versoes ?? 2} versões por produto, formato storyboard; pasta dos produtos: ${pasta}). ` +
    `Siga a skill .claude/skills/findflow-storyboard/SKILL.md. Folhas de modelo disponíveis: ${textoFolhas(cfg)}. ${textoRodizio(cfg)}`.trim();
}

export function regraPastaExterna(pasta) {
  const p = path.resolve(pasta).replace(/\\/g, '/');
  const m = p.match(/^([A-Za-z]):\/(.*)$/);
  return m ? `Edit(//${m[1].toLowerCase()}/${m[2].replace(/\/+$/, '')}/**)` : `Edit(/${p}/**)`;
}

/**
 * Onde está o claude? 1) config.json → claude.caminho  2) PATH  3) extensão do VS Code (mais nova).
 * Retorna o caminho ou null.
 */
export function localizarClaude(cfg) {
  const configurado = cfg?.claude?.caminho;
  if (configurado && existsSync(configurado)) return configurado;

  const noPath = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['claude'], { encoding: 'utf8' });
  const primeiro = noPath.status === 0 ? noPath.stdout.split(/\r?\n/).find((l) => l.trim()) : null;
  if (primeiro && existsSync(primeiro.trim())) return primeiro.trim();

  const pastaExt = path.join(os.homedir(), '.vscode', 'extensions');
  if (existsSync(pastaExt)) {
    const candidatos = readdirSync(pastaExt)
      .filter((n) => n.startsWith('anthropic.claude-code-'))
      .map((n) => path.join(pastaExt, n, 'resources', 'native-binary', process.platform === 'win32' ? 'claude.exe' : 'claude'))
      .filter((p) => existsSync(p))
      .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
    if (candidatos[0]) return candidatos[0];
  }
  return null;
}

/** Transforma uma linha do stream-json em texto legível para o log (ou null para ignorar). */
export function descreverEvento(ev) {
  if (ev.type === 'system' && ev.subtype === 'init') return `Claude iniciado (modelo ${ev.model ?? '?'})`;
  if (ev.type === 'assistant') {
    return (ev.message?.content ?? []).map((c) => {
      if (c.type === 'text' && c.text?.trim()) return c.text.trim();
      if (c.type === 'tool_use') {
        const i = c.input ?? {};
        const alvo = i.file_path ?? i.path ?? i.pattern ?? i.command ?? '';
        return `→ ${c.name}${alvo ? `: ${String(alvo).replace(RAIZ, '.')}` : ''}`;
      }
      return null;
    }).filter(Boolean).join('\n') || null;
  }
  if (ev.type === 'user') {
    const erros = (ev.message?.content ?? []).filter((c) => c.type === 'tool_result' && c.is_error);
    return erros.length ? erros.map((e) => `  ✘ ${String(typeof e.content === 'string' ? e.content : JSON.stringify(e.content)).slice(0, 300)}`).join('\n') : null;
  }
  if (ev.type === 'result') {
    return `${ev.is_error ? '✘ Terminou com erro' : '✔ Terminou'} (${Math.round((ev.duration_ms ?? 0) / 1000)}s)`;
  }
  return null;
}

/**
 * Pergunta simples ao Claude (sem ferramentas, fora do projeto — não carrega o CLAUDE.md).
 * Retorna o texto da resposta. Usado pela mineração (nota de potencial de vídeo).
 */
/**
 * A mensagem é de LIMITE DE USO do Claude ("You've hit your 5-hour limit · resets 4am (America/Sao_Paulo)")?
 * Retorna { reset: Date|null } (hora local de volta; se já passou hoje, é amanhã) ou null.
 * Em 2026-12-01 o limite estourou às 03:38 e as 40 chamadas da nota falharam em 65 s — o ranking saiu vazio.
 */
export function limiteDoClaude(mensagem, agora = new Date()) {
  const m = String(mensagem ?? '');
  if (!/hit your [\w\s-]*limit|usage limit|limite de uso|rate[_ -]?limit/i.test(m)) return null;
  const r = m.match(/resets?\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (!r) return { reset: null };
  let h = Number(r[1]);
  const min = Number(r[2] ?? 0);
  const ap = (r[3] ?? '').toLowerCase();
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  const reset = new Date(agora);
  reset.setHours(h, min, 0, 0);
  if (reset <= agora) reset.setDate(reset.getDate() + 1);
  return { reset };
}

/** Limites de uso do Claude vistos nesta execução (para o relatório da produção). */
const LIMITES = [];
export const limitesVistos = () => [...LIMITES];
const hora = (d) => (d ? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : '?');

/**
 * Limite de uso do Claude no meio da produção (decisão de 2026-12-02): registra; se cfg.claude.esperar_limite_ate
 * (fim da janela da noite) deixa, espera a volta + 2 min e devolve true (tentar de novo uma vez); senão false.
 */
async function tratarLimite(cfg, mensagem, { esperarMs = (ms) => new Promise((r) => setTimeout(r, ms)), agora = () => new Date() } = {}) {
  const l = limiteDoClaude(mensagem, agora());
  if (!l) return false;
  const ate = Number(cfg?.claude?.esperar_limite_ate) || 0;
  const volta = l.reset ? l.reset.getTime() + 2 * 60000 : null;
  const espera = !!(volta && ate && volta < ate);
  LIMITES.push({ quando: agora(), reset: l.reset, esperou: espera });
  // guardado para o Painel (Saúde do sistema), que roda em outro processo
  try { gravarDados('claude_limite.json', { quando: agora().toISOString(), reset: l.reset ? l.reset.toISOString() : null }); } catch { /* sem disco: só o relatório */ }
  if (!espera) return false;
  await esperarMs(Math.max(0, volta - agora().getTime()));
  return true;
}
/** Último limite de uso guardado: { quando, reset } (ISO) ou null. */
export const ultimoLimite = () => lerDados('claude_limite.json', null);

/** Texto do relatório para um limite registrado. */
export const textoLimite = (x) => `Limite de uso do Claude atingido às ${hora(x.quando)}${x.reset ? ` (volta às ${hora(x.reset)})` : ''} — ${x.esperou ? 'a produção esperou e continuou' : 'as etapas com o Claude seguiram sem ele (fim da janela antes da volta)'}`;

/** Pergunta ao Claude; no LIMITE de uso, espera a volta (se couber na janela) e tenta mais uma vez. */
export async function perguntarClaude(o) {
  try {
    return await perguntarUmaVez(o);
  } catch (e) {
    if (await tratarLimite(o.cfg, e.message)) return perguntarUmaVez(o);
    throw e;
  }
}

function perguntarUmaVez({ cfg, pedido, timeoutMs = 600000, ferramentas = [], pastas = [] }) {
  const exe = localizarClaude(cfg);
  if (!exe) return Promise.reject(new Error('Claude Code não encontrado. Instale a CLI ou defina "claude.caminho" no config.json.'));
  // ferramentas: ex. ['Read'] para o juiz ver as imagens; pastas: liberadas com --add-dir (só leitura com Read)
  const extras = [
    ...pastas.flatMap((p) => ['--add-dir', p]),
    ...(ferramentas.length ? ['--allowedTools', ...ferramentas] : []),
  ];
  return new Promise((resolve, reject) => {
    const proc = spawn(exe, ['-p', pedido, '--output-format', 'json', '--permission-mode', 'default', ...extras], {
      cwd: os.tmpdir(), windowsHide: true, env: process.env, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let saida = '';
    let erroTxt = '';
    const relogio = setTimeout(() => { proc.kill(); reject(new Error('Claude demorou demais (tempo esgotado)')); }, timeoutMs);
    proc.stdout.on('data', (d) => { saida += d.toString('utf8'); });
    proc.stderr.on('data', (d) => { erroTxt += d.toString('utf8'); });
    proc.on('error', (e) => { clearTimeout(relogio); reject(e); });
    proc.on('close', (codigo) => {
      clearTimeout(relogio);
      try {
        const r = JSON.parse(saida);
        if (r.is_error) return reject(new Error(`Claude: ${String(r.result ?? 'erro').slice(0, 300)}`));
        resolve(String(r.result ?? ''));
      } catch {
        reject(new Error(`Claude saiu com código ${codigo}: ${(erroTxt || saida).slice(0, 300)}`));
      }
    });
  });
}

/**
 * Roda `claude -p <pedido>` na raiz do projeto (para carregar o CLAUDE.md).
 * aoLinha(texto) recebe o andamento. Retorna { ok, codigo, resultado }.
 */
export async function executarClaude(o) {
  const r = await executarUmaVez(o);
  if (!r.ok && (await tratarLimite(o.cfg, String(r.resultado ?? '')))) {
    o.aoLinha?.('Limite de uso do Claude: esperei a volta e estou tentando de novo…');
    return executarUmaVez(o);
  }
  return r;
}

function executarUmaVez({ cfg, pedido, aoLinha = () => {} }) {
  const exe = localizarClaude(cfg);
  if (!exe) {
    return Promise.reject(new Error('Claude Code não encontrado. Instale a CLI ou defina "claude.caminho" no config.json.'));
  }
  // a pasta de trabalho pode estar fora do projeto (SSD): libera gravar só nela
  const trabalho = pastaSaida(cfg);
  const fora = path.relative(RAIZ, trabalho).startsWith('..') || path.isAbsolute(path.relative(RAIZ, trabalho));
  const args = [
    '-p', pedido,
    '--output-format', 'stream-json', '--verbose',
    '--permission-mode', 'default',
    ...(fora ? ['--add-dir', trabalho] : []),
    '--allowedTools', ...FERRAMENTAS_PERMITIDAS, ...(fora ? [regraPastaExterna(trabalho)] : []),
  ];
  return new Promise((resolve, reject) => {
    // stdin fechado: sem isso o claude espera 3 s por uma entrada que nunca vem
    const proc = spawn(exe, args, { cwd: RAIZ, windowsHide: true, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
    let resto = '';
    let resultado = null;
    let erroTxt = '';
    proc.stdout.on('data', (d) => {
      resto += d.toString('utf8');
      const linhas = resto.split('\n');
      resto = linhas.pop();
      for (const l of linhas) {
        if (!l.trim()) continue;
        try {
          const ev = JSON.parse(l);
          if (ev.type === 'result') resultado = ev;
          const txt = descreverEvento(ev);
          if (txt) aoLinha(txt);
        } catch {
          aoLinha(l);
        }
      }
    });
    proc.stderr.on('data', (d) => { erroTxt += d.toString('utf8'); });
    proc.on('error', reject);
    proc.on('close', (codigo) => {
      if (erroTxt.trim()) aoLinha(erroTxt.trim().split('\n').slice(-5).join('\n'));
      resolve({ ok: codigo === 0 && !resultado?.is_error, codigo, resultado: resultado?.result ?? null });
    });
  });
}
