# Vozes locais do FindFlow (roda no C:\FindFlow\ia-venv, na GPU, nunca junto com o ComfyUI).
#   python scripts/voz/voz.py pedido.json
# pedido.json = { "modelos": "C:/FindFlow/ia-modelos", "tarefas": [ {...}, ... ] }
# Cada tarefa:
#   { "motor": "qwen-design",  "texto": "...", "instrucao": "descrição da voz + tom", "saida": "x.wav" }
#   { "motor": "qwen-clone",   "texto": "...", "ref_audio": "ref.wav", "ref_texto": "...", "saida": "x.wav" }
#   { "motor": "qwen-custom",  "texto": "...", "falante": "Vivian", "instrucao": "...", "saida": "x.wav" }
#   { "motor": "kokoro",       "texto": "...", "voz": "pf_dora", "velocidade": 1.0, "saida": "x.wav" }
# Carrega cada modelo uma vez (as tarefas são agrupadas por motor). Imprime 1 linha JSON por tarefa:
#   {"saida": "...", "ok": true, "segundos": 1.2, "duracao": 13.4}  ou  {"saida": "...", "ok": false, "erro": "..."}
import json, os, sys, time

def log(obj):
    print(json.dumps(obj, ensure_ascii=False), flush=True)

def salvar(wav, sr, saida):
    import soundfile as sf
    os.makedirs(os.path.dirname(os.path.abspath(saida)), exist_ok=True)
    sf.write(saida, wav, sr)
    return len(wav) / sr

REPO_QWEN = {
    "qwen-design": "Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign",
    "qwen-clone": "Qwen/Qwen3-TTS-12Hz-1.7B-Base",
    "qwen-custom": "Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice",
}

def carregar_qwen(motor):
    import torch
    from qwen_tts import Qwen3TTSModel
    return Qwen3TTSModel.from_pretrained(REPO_QWEN[motor], device_map="cuda:0", dtype=torch.bfloat16, attn_implementation="sdpa")

def rodar_qwen(motor, modelo, t):
    lingua = t.get("lingua", "Portuguese")
    extra = {k: t[k] for k in ("temperature", "top_p", "top_k") if k in t}
    if motor == "qwen-design":
        wavs, sr = modelo.generate_voice_design(text=t["texto"], instruct=t.get("instrucao", ""), language=lingua, **extra)
    elif motor == "qwen-clone":
        wavs, sr = modelo.generate_voice_clone(text=t["texto"], language=lingua, ref_audio=t["ref_audio"], ref_text=t.get("ref_texto"), **extra)
    else:
        wavs, sr = modelo.generate_custom_voice(text=t["texto"], speaker=t["falante"], language=lingua, instruct=t.get("instrucao") or None, **extra)
    return wavs[0], sr

def carregar_kokoro(pasta):
    from kokoro_onnx import Kokoro
    return Kokoro(os.path.join(pasta, "kokoro", "kokoro-v1.0.onnx"), os.path.join(pasta, "kokoro", "voices-v1.0.bin"))

def rodar_kokoro(modelo, t):
    wav, sr = modelo.create(t["texto"], voice=t.get("voz", "pf_dora"), speed=float(t.get("velocidade", 1.0)), lang="pt-br")
    return wav, sr

def main():
    pedido = json.load(open(sys.argv[1], encoding="utf-8"))
    pasta = pedido.get("modelos", "C:/FindFlow/ia-modelos")
    os.environ.setdefault("HF_HOME", os.path.join(pasta, "hf"))
    tarefas = pedido["tarefas"]
    for motor in dict.fromkeys(t["motor"] for t in tarefas):
        grupo = [t for t in tarefas if t["motor"] == motor]
        try:
            modelo = carregar_kokoro(pasta) if motor == "kokoro" else carregar_qwen(motor)
        except Exception as e:
            for t in grupo: log({"saida": t["saida"], "ok": False, "erro": f"modelo {motor}: {e}"})
            continue
        for t in grupo:
            try:
                t0 = time.time()
                wav, sr = rodar_kokoro(modelo, t) if motor == "kokoro" else rodar_qwen(motor, modelo, t)
                dur = salvar(wav, sr, t["saida"])
                log({"saida": t["saida"], "ok": True, "segundos": round(time.time() - t0, 1), "duracao": round(dur, 2)})
            except Exception as e:
                log({"saida": t["saida"], "ok": False, "erro": str(e)[:400]})
        del modelo
        try:
            import torch, gc
            gc.collect(); torch.cuda.empty_cache()
        except Exception:
            pass

if __name__ == "__main__":
    main()
