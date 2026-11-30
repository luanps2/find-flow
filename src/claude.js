// Executa o Claude Code em modo não interativo (claude -p) para "gerar roteiros do dia".
// Permissões mínimas: ler o projeto, escrever/editar só na pasta de trabalho, e rodar só o validar.js.
import { existsSync, readdirSync, statSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { RAIZ, pastaSaida } from './config.js';
import { textoFolhas, textoRodizio } from './modelos.js';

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
export function perguntarClaude({ cfg, pedido, timeoutMs = 600000, ferramentas = [], pastas = [] }) {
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
export function executarClaude({ cfg, pedido, aoLinha = () => {} }) {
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
