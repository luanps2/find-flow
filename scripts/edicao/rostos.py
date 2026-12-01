# Rostos nos quadros de cada cena (Parte A3): o título não pode cobrir o rosto (skill findflow-edicao 5).
# Detector YuNet (OpenCV, assets/modelos-visao/face_detection_yunet_2023mar.onnx, licença MIT), na CPU.
#   python scripts/edicao/rostos.py pedido.json
# pedido.json = { "modelo": ".../face_detection_yunet_2023mar.onnx", "cenas": [ { "video": "cena_01.mp4", "duracao": 2.1 }, ... ] }
# Saída (stdout, JSON): [ [ [x0, y0, x1, y1], ... ], ... ]  — caixas dos rostos em 1080x1920, uma lista por cena
# (união de 3 quadros: 15 %, 50 % e 85 % da cena).
import json, sys
import cv2
import numpy as np

def quadros(video, duracao):
    # imagem parada (cena do storyboard): lê direto — o VideoCapture abre "cena1.png" como SEQUÊNCIA de imagens
    # (o número vira contador) e devolvia sempre o mesmo quadro
    if video.lower().endswith((".png", ".jpg", ".jpeg", ".webp")):
        img = cv2.imdecode(np.fromfile(video, dtype=np.uint8), cv2.IMREAD_COLOR)
        return [] if img is None else [img]
    cap = cv2.VideoCapture(video)
    out = []
    for f in (0.15, 0.5, 0.85):
        cap.set(cv2.CAP_PROP_POS_MSEC, max(0.0, duracao * f) * 1000)
        ok, img = cap.read()
        if ok:
            out.append(img)
    cap.release()
    return out

def main():
    pedido = json.load(open(sys.argv[1], encoding="utf-8"))
    det = None
    resultado = []
    for cena in pedido["cenas"]:
        caixas = []
        for img in quadros(cena["video"], float(cena.get("duracao", 2))):
            h, w = img.shape[:2]
            escala = 640 / max(w, h)
            peq = cv2.resize(img, (int(w * escala), int(h * escala)))
            if det is None:
                det = cv2.FaceDetectorYN.create(pedido["modelo"], "", (peq.shape[1], peq.shape[0]), 0.7, 0.3, 50)
            det.setInputSize((peq.shape[1], peq.shape[0]))
            _, faces = det.detect(peq)
            for f in faces if faces is not None else []:
                x, y, fw, fh = (float(v) / escala for v in f[:4])
                # amplia a caixa: testa e cabelo em cima, queixo embaixo (o título não pode encostar)
                caixas.append([round(x - fw * 0.15), round(y - fh * 0.35), round(x + fw * 1.15), round(y + fh * 1.15)])
        resultado.append(caixas)
    print(json.dumps(resultado))

if __name__ == "__main__":
    main()
