// AGENDA NO WINDOWS: registra/remove a tarefa da agenda noturna (scripts/agendar.ps1 -Noite) e lê o estado.
// Usado pelo painel ao salvar as Configurações (agenda.ativa / horários).
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { RAIZ } from './config.js';
import { minutosDoDia } from './noite.js';

export const NOME_TAREFA = 'FindFlow - Produzir o dia';

const powershell = (args) => spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', ...args], { encoding: 'utf8', windowsHide: true, timeout: 60000 });

/** Confere os horários (HH:MM, janelas sem sobreposição). Lança erro legível. */
export function validarAgenda(agenda) {
  const m0 = minutosDoDia(agenda.mineracao.inicio);
  const m1 = minutosDoDia(agenda.mineracao.fim);
  const p0 = minutosDoDia(agenda.producao.inicio);
  const p1 = minutosDoDia(agenda.producao.fim);
  const dur = (a, b) => (b - a + 1440) % 1440;
  if (!dur(m0, m1)) throw new Error('Agenda: a mineração precisa de início e fim diferentes');
  if (!dur(p0, p1)) throw new Error('Agenda: a produção precisa de início e fim diferentes');
  // a produção começa depois que a mineração termina (contando a partir do início da mineração)
  if (dur(m0, p0) < dur(m0, m1)) throw new Error('Agenda: a produção não pode começar antes de a mineração terminar');
  if (dur(m0, m1) + dur(m1, p0) + dur(p0, p1) > 1440) throw new Error('Agenda: as janelas passam de 24 horas');
  return true;
}

/** Registra (ativa) ou remove (desativada) a tarefa. Retorna { ok, mensagem }. */
export function aplicarAgenda(cfg) {
  if (process.platform !== 'win32') return { ok: false, mensagem: 'Agendamento só no Windows' };
  if (cfg.agenda.ativa) {
    validarAgenda(cfg.agenda);
    const r = powershell(['-File', path.join(RAIZ, 'scripts', 'agendar.ps1'), '-Noite', '-Hora', cfg.agenda.mineracao.inicio, '-Nome', NOME_TAREFA, ...(cfg.modo_teste ? ['-Teste'] : [])]);
    return r.status === 0
      ? { ok: true, mensagem: `Agenda noturna ativada: começa às ${cfg.agenda.mineracao.inicio}` }
      : { ok: false, mensagem: `Não consegui agendar: ${(r.stderr || r.stdout || '').trim().split('\n').slice(-2).join(' ')}` };
  }
  const r = powershell(['-File', path.join(RAIZ, 'scripts', 'desagendar.ps1'), '-Nome', NOME_TAREFA]);
  return r.status === 0 ? { ok: true, mensagem: 'Agenda noturna desligada' } : { ok: false, mensagem: `Não consegui remover a tarefa: ${(r.stderr || '').trim()}` };
}

/** Estado da tarefa no Windows: { existe, proxima, ultima, resultado }. */
export function estadoAgenda() {
  if (process.platform !== 'win32') return { existe: false };
  const r = powershell(['-Command', `$t = Get-ScheduledTask -TaskName '${NOME_TAREFA}' -ErrorAction SilentlyContinue; if ($t) { $i = $t | Get-ScheduledTaskInfo; @{ existe = $true; proxima = $i.NextRunTime; ultima = $i.LastRunTime; resultado = $i.LastTaskResult; acao = $t.Actions[0].Arguments } | ConvertTo-Json -Compress } else { '{"existe":false}' }`]);
  try {
    const j = JSON.parse(r.stdout.trim());
    const data = (v) => {
      const m = String(v ?? '').match(/Date\((\d+)\)/);
      const d = m ? new Date(+m[1]) : v ? new Date(v) : null;
      return d && d.getFullYear() > 2000 ? d.toISOString() : null; // 1999 = "nunca rodou"
    };
    return { existe: !!j.existe, proxima: data(j.proxima), ultima: data(j.ultima), resultado: j.resultado ?? null, noturna: /noite\.js/.test(j.acao ?? '') };
  } catch {
    return { existe: false };
  }
}
