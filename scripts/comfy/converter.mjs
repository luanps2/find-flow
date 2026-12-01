// Converte um template do ComfyUI (formato da interface, com subgrafos) para o formato API (o que o /prompt aceita).
//   node scripts/comfy/converter.mjs <template.json> <saida_api.json> [url do ComfyUI]
// Usa o /object_info do ComfyUI para saber a ordem dos widgets de cada nó. Achata os subgrafos (ids "instancia:no",
// como o próprio ComfyUI faz), segue Reroute, pula nós desativados (mode 2/4) e guarda só o que leva a um nó de saída.
import fs from 'node:fs';

const LINK_TYPES = new Set(['MODEL', 'CLIP', 'VAE', 'CONDITIONING', 'LATENT', 'IMAGE', 'MASK', 'AUDIO', 'VIDEO', 'NOISE', 'SAMPLER',
  'SIGMAS', 'GUIDER', 'LATENT_UPSCALE_MODEL', 'UPSCALE_MODEL', 'CLIP_VISION', 'CLIP_VISION_OUTPUT', 'CONTROL_NET', 'AUDIO_ENCODER',
  'AUDIO_ENCODER_OUTPUT', '*']);
const ehWidget = (def) => {
  const t = Array.isArray(def) ? def[0] : def;
  if (Array.isArray(t)) return true; // COMBO antigo (lista de opções)
  if (typeof t !== 'string') return false;
  if (t.startsWith('COMFY_AUTOGROW')) return false;
  if (t.startsWith('COMFY_DYNAMICCOMBO')) return true;
  return t.split(',').some((x) => ['INT', 'FLOAT', 'STRING', 'BOOLEAN', 'COMBO'].includes(x.trim())); // "FLOAT,INT" também
};

export function converter(template, objectInfo) {
  const subgrafos = new Map((template.definitions?.subgraphs ?? []).map((s) => [s.id, s]));
  const api = {};
  // escopo: { nos: Map(id→no), links: Map(linkId→{origem, slotOrigem, destino, slotDestino}), prefixo, pai: {escopo, instancia} }
  const linksTopo = new Map(template.links.map((l) => [l[0], { origem: l[1], slotOrigem: l[2], destino: l[3], slotDestino: l[4] }]));
  const escopoTopo = { nos: new Map(template.nodes.map((n) => [n.id, n])), links: linksTopo, prefixo: '', pai: null };

  // fonte de uma entrada: devolve [apiId, slot] ou null
  const fonteDoLink = (escopo, linkId) => {
    const l = escopo.links.get(linkId);
    if (!l) return null;
    if (l.origem === -10) { // entrada do subgrafo → sobe para o escopo pai
      const { escopo: pai, instancia } = escopo.pai;
      const entrada = (instancia.inputs ?? []).filter((x) => x.link != null || true)[l.slotOrigem];
      const sgInput = escopo.subgrafo.inputs[l.slotOrigem];
      const entradaInst = (instancia.inputs ?? []).find((x) => x.name === sgInput.name) ?? entrada;
      return entradaInst?.link != null ? fonteDoLink(pai, entradaInst.link) : null;
    }
    return fonteDaSaida(escopo, l.origem, l.slotOrigem);
  };
  const fonteDaSaida = (escopo, noId, slot) => {
    const no = escopo.nos.get(noId);
    if (!no) return null;
    if (no.type === 'Reroute') {
      const e = no.inputs?.[0];
      return e?.link != null ? fonteDoLink(escopo, e.link) : null;
    }
    if (no.mode === 4) { // nó ignorado (bypass): passa adiante a entrada do mesmo tipo
      const tipo = no.outputs?.[slot]?.type;
      const e = (no.inputs ?? []).find((x) => x.type === tipo && x.link != null);
      return e ? fonteDoLink(escopo, e.link) : null;
    }
    if (subgrafos.has(no.type)) { // saída de um subgrafo → o que liga na saída virtual (-20)
      const filho = escopoDoSubgrafo(escopo, no);
      const l = [...filho.links.values()].find((x) => x.destino === -20 && x.slotDestino === slot);
      return l ? (l.origem === -10 ? fonteDoLink(filho, [...filho.links.entries()].find(([, v]) => v === l)[0]) : fonteDaSaida(filho, l.origem, l.slotOrigem)) : null;
    }
    return [`${escopo.prefixo}${no.id}`, slot];
  };
  const cacheEscopos = new Map();
  const escopoDoSubgrafo = (escopo, instancia) => {
    const chave = `${escopo.prefixo}${instancia.id}`;
    if (cacheEscopos.has(chave)) return cacheEscopos.get(chave);
    const sg = subgrafos.get(instancia.type);
    const e = {
      nos: new Map(sg.nodes.map((n) => [n.id, n])),
      links: new Map(sg.links.map((l) => [l.id, { origem: l.origin_id, slotOrigem: l.origin_slot, destino: l.target_id, slotDestino: l.target_slot }])),
      prefixo: `${chave}:`, pai: { escopo, instancia }, subgrafo: sg,
    };
    cacheEscopos.set(chave, e);
    return e;
  };

  // gera os nós de API de um escopo (recursivo nos subgrafos)
  const emitir = (escopo) => {
    for (const no of escopo.nos.values()) {
      if (no.mode === 2 || no.mode === 4 || no.type === 'Reroute' || no.type === 'MarkdownNote' || no.type === 'Note') continue;
      if (subgrafos.has(no.type)) { emitir(escopoDoSubgrafo(escopo, no)); continue; }
      const info = objectInfo[no.type];
      if (!info) throw new Error(`nó desconhecido no ComfyUI: ${no.type}`);
      const defs = [...Object.entries(info.input?.required ?? {}), ...Object.entries(info.input?.optional ?? {})];
      const inputs = {};
      // widgets na ordem da definição (+ "control_after_generate" logo depois de seeds com controle)
      const valores = Array.isArray(no.widgets_values) ? [...no.widgets_values] : [];
      const padrao = (def) => {
        if (def[1]?.default !== undefined) return def[1].default;
        if (Array.isArray(def[0])) return def[0][0];
        const op = def[1]?.options;
        if (Array.isArray(op) && op.length) return typeof op[0] === 'object' ? op[0].key : op[0];
        return undefined;
      };
      const pegar = (nome, def) => {
        const v = valores.length ? valores.shift() : padrao(def);
        if (v !== undefined) inputs[nome] = v;
        if (def[1]?.control_after_generate && typeof valores[0] === 'string' && ['fixed', 'randomize', 'increment', 'decrement'].includes(valores[0])) valores.shift();
        return v;
      };
      for (const [nome, def] of defs) {
        if (!ehWidget(def)) continue;
        const v = pegar(nome, def);
        // dynamic combo: os sub-widgets da opção escolhida vêm em seguida ("nome.sub")
        if (String(def[0]).startsWith('COMFY_DYNAMICCOMBO')) {
          const op = (def[1]?.options ?? []).find((o) => o.key === v);
          for (const [sub, subDef] of [...Object.entries(op?.inputs?.required ?? {}), ...Object.entries(op?.inputs?.optional ?? {})]) {
            if (ehWidget(subDef)) pegar(`${nome}.${sub}`, subDef);
          }
        }
      }
      for (const e of no.inputs ?? []) {
        if (e.link == null) continue;
        const f = fonteDoLink(escopo, e.link);
        if (f) inputs[e.name] = f;
      }
      api[`${escopo.prefixo}${no.id}`] = { class_type: no.type, inputs, _meta: { title: no.title ?? no.type } };
    }
  };
  emitir(escopoTopo);

  // só o que alimenta um nó de saída (Save*)
  const saidas = Object.entries(api).filter(([, v]) => /^Save/.test(v.class_type)).map(([k]) => k);
  const vivos = new Set();
  const visitar = (id) => {
    if (vivos.has(id) || !api[id]) return;
    vivos.add(id);
    for (const v of Object.values(api[id].inputs)) if (Array.isArray(v) && typeof v[0] === 'string') visitar(v[0]);
  };
  saidas.forEach(visitar);
  return Object.fromEntries(Object.entries(api).filter(([k]) => vivos.has(k)));
}

if (process.argv[1]?.endsWith('converter.mjs')) {
  const [, , entrada, saida, url = 'http://127.0.0.1:8188'] = process.argv;
  const info = await (await fetch(`${url}/object_info`)).json();
  const api = converter(JSON.parse(fs.readFileSync(entrada, 'utf8')), info);
  fs.writeFileSync(saida, JSON.stringify(api, null, 2) + '\n', 'utf8');
  console.log(`${Object.keys(api).length} nós → ${saida}`);
}
