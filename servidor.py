"""Servidor local de VirtualBuilder para desarrollo.

Uso (dentro de la carpeta VirtualBuilder-Frontend):
    python servidor.py          -> http://localhost:8080
    python servidor.py 9000     -> otro puerto

Diferencias con "python -m http.server":
  * Le dice a Chrome que NO guarde los archivos en caché: cada recarga trae la versión más nueva
    (si no, Chrome a veces mezcla archivos viejos y nuevos y la página falla de formas raras).
  * Sirve los .js con el tipo correcto (text/javascript). En algunos Windows el registro dice otra cosa
    y entonces los módulos de JavaScript no cargan.
  * Solo acepta conexiones de esta misma computadora (127.0.0.1).
"""
import functools
import http.server
import os
import sys

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
FOLDER = os.path.dirname(os.path.abspath(__file__))


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".css": "text/css",
        ".task": "application/octet-stream",
    }

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, must-revalidate")
        self.send_header("Expires", "0")
        super().end_headers()


if __name__ == "__main__":
    handler = functools.partial(NoCacheHandler, directory=FOLDER)
    with http.server.ThreadingHTTPServer(("127.0.0.1", PORT), handler) as server:
        print(f"VirtualBuilder listo en http://localhost:{PORT}  (Ctrl + C para detener)")
        server.serve_forever()
