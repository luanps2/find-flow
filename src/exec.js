// Execução de programas externos (ffmpeg, ffprobe, python).
// Usa spawn SEM shell: cada argumento vai intacto, então caminhos com
// espaços, acentos e aspas não precisam de escape.
import { spawn } from 'node:child_process';

function ultimasLinhas(txt, n = 12) {
  return txt.trim().split(/\r?\n/).slice(-n).join('\n');
}

export function executar(cmd, args, { cwd, env } = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, {
      cwd,
      windowsHide: true,
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', ...env },
    });
    const out = [];
    const err = [];
    proc.stdout.on('data', (d) => out.push(d));
    proc.stderr.on('data', (d) => err.push(d));
    proc.on('error', (e) => {
      reject(e.code === 'ENOENT' ? new Error(`Programa "${cmd}" não encontrado no PATH`) : e);
    });
    proc.on('close', (code) => {
      const stdout = Buffer.concat(out).toString('utf8');
      const stderr = Buffer.concat(err).toString('utf8');
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${cmd} terminou com código ${code}:\n${ultimasLinhas(stderr || stdout)}`));
    });
  });
}

export function ffmpeg(args, opts) {
  return executar('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...args], opts);
}

export async function duracaoMidia(arquivo) {
  const { stdout } = await executar('ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', arquivo,
  ]);
  const d = parseFloat(stdout.trim());
  if (!Number.isFinite(d)) throw new Error(`Não consegui ler a duração de ${arquivo}`);
  return d;
}

export async function infoVideo(arquivo) {
  const { stdout } = await executar('ffprobe', [
    '-v', 'error', '-show_entries',
    'stream=codec_type,codec_name,profile,width,height,r_frame_rate,color_primaries,duration:format=duration',
    '-of', 'json', arquivo,
  ]);
  return JSON.parse(stdout);
}
