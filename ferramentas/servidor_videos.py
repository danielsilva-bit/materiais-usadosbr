"""Servidor local para a ferramenta conferir-video.html.

Serve uma pasta (padrão: Downloads) em http://127.0.0.1:8092 com suporte a Range
(o navegador precisa disso para pular para outros trechos do vídeo) e CORS.

Uso: python servidor_videos.py [pasta] [porta] [pasta_quadros]
Com pasta_quadros, aceita POST /quadro?n=NNN (imagem JPEG) e salva lá: é como a
ferramenta guarda os quadros para conferência.
"""
import os
import re
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer


PASTA_QUADROS = None


class Handler(SimpleHTTPRequestHandler):
    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_POST(self):
        m = re.match(r"^/quadro\?n=(\d{1,4})$", self.path)
        if not PASTA_QUADROS or not m:
            self.send_error(404)
            return
        dados = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        with open(os.path.join(PASTA_QUADROS, f"quadro_{int(m.group(1)):03d}.jpg"), "wb") as f:
            f.write(dados)
        self.send_response(204)
        self.end_headers()

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Accept-Ranges", "bytes")
        super().end_headers()

    def send_head(self):
        caminho = self.translate_path(self.path)
        intervalo = self.headers.get("Range")
        if not intervalo or not os.path.isfile(caminho):
            return super().send_head()
        m = re.match(r"bytes=(\d*)-(\d*)", intervalo)
        tamanho = os.path.getsize(caminho)
        inicio = int(m.group(1)) if m and m.group(1) else 0
        fim = int(m.group(2)) if m and m.group(2) else tamanho - 1
        fim = min(fim, tamanho - 1)
        if inicio > fim:
            self.send_error(416)
            return None
        f = open(caminho, "rb")
        f.seek(inicio)
        self._restante = fim - inicio + 1
        self.send_response(206)
        self.send_header("Content-Type", self.guess_type(caminho))
        self.send_header("Content-Range", f"bytes {inicio}-{fim}/{tamanho}")
        self.send_header("Content-Length", str(self._restante))
        self.end_headers()
        return f

    def copyfile(self, origem, destino):
        restante = getattr(self, "_restante", None)
        if restante is None:
            return super().copyfile(origem, destino)
        while restante > 0:
            bloco = origem.read(min(64 * 1024, restante))
            if not bloco:
                break
            try:
                destino.write(bloco)
            except (BrokenPipeError, ConnectionResetError):
                break
            restante -= len(bloco)
        self._restante = None


if __name__ == "__main__":
    pasta = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser("~/Downloads")
    porta = int(sys.argv[2]) if len(sys.argv) > 2 else 8092
    if len(sys.argv) > 3:
        PASTA_QUADROS = os.path.abspath(sys.argv[3])
        os.makedirs(PASTA_QUADROS, exist_ok=True)
    os.chdir(pasta)
    print(f"Servindo {pasta} em http://127.0.0.1:{porta}")
    ThreadingHTTPServer(("127.0.0.1", porta), Handler).serve_forever()
