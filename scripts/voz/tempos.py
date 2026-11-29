# Tempos de cada palavra da narração (faster-whisper com word timestamps), para a legenda karaokê
# e para cortar as cenas no ponto certo da fala.
#   python scripts/voz/tempos.py narracao.wav saida.json [texto_esperado.txt]
# saida.json = { "palavras": [ { "ini": 0.12, "fim": 0.40, "texto": "Olha" }, ... ], "duracao": 13.2 }
# Com o texto esperado, o Whisper recebe a frase como "initial_prompt" (acerta marcas e nomes).
import json, os, sys

def main():
    wav, saida = sys.argv[1], sys.argv[2]
    esperado = open(sys.argv[3], encoding="utf-8").read().strip() if len(sys.argv) > 3 else None
    pasta = os.environ.get("FINDFLOW_MODELOS", "C:/FindFlow/ia-modelos")
    os.environ.setdefault("HF_HOME", os.path.join(pasta, "hf"))
    from faster_whisper import WhisperModel
    # CPU por padrão: o CTranslate2 pede a cuBLAS do CUDA 12 (o venv tem a do 13) e 15 s de áudio levam poucos segundos na CPU
    dispositivo = os.environ.get("FINDFLOW_WHISPER_DISPOSITIVO", "cpu")
    try:
        modelo = WhisperModel("small", device=dispositivo, compute_type="float16" if dispositivo == "cuda" else "int8")
    except Exception:
        modelo = WhisperModel("small", device="cpu", compute_type="int8")
    # decodifica com o ffmpeg (o PyAV do faster-whisper falha neste ambiente): 16 kHz mono float32
    import subprocess, numpy as np
    bruto = subprocess.run(["ffmpeg", "-v", "error", "-i", wav, "-ac", "1", "-ar", "16000", "-f", "f32le", "-"], capture_output=True, check=True).stdout
    audio = np.frombuffer(bruto, dtype=np.float32)
    segs, info = modelo.transcribe(audio, language="pt", word_timestamps=True, initial_prompt=esperado, vad_filter=False, beam_size=5)
    palavras = [{"ini": round(w.start, 3), "fim": round(w.end, 3), "texto": w.word.strip()} for s in segs for w in (s.words or []) if w.word.strip()]
    json.dump({"palavras": palavras, "duracao": round(info.duration, 3)}, open(saida, "w", encoding="utf-8"), ensure_ascii=False)
    print(json.dumps({"ok": True, "palavras": len(palavras)}))

if __name__ == "__main__":
    main()
