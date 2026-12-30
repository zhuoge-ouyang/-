"""Local workbench preview. Run python -I -X utf8 preview.py; no login or generation service is started."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, unquote
import argparse
import mimetypes
import shutil
import webbrowser

BASE = Path(__file__).resolve().parent
MIME = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8'}


class Preview(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        pass

    def do_GET(self):
        if self.headers.get('Host') not in {f'127.0.0.1:{self.server.server_port}', f'localhost:{self.server.server_port}'}:
            self.send_error(403)
            return
        name = unquote(urlsplit(self.path).path).lstrip('/')
        if not name:
            self.send_response(302)
            self.send_header('Location', '/enhanced.html')
            self.end_headers()
            return
        if any(c in name for c in ('\\', ':', '\x00')) or any(p in ('', '.', '..') for p in name.split('/')):
            self.send_error(404)
            return
        if name not in ('enhanced.html', 'guide.html') and not name.startswith(('samples/', 'vendor/', 'skills/files/')):
            self.send_error(404)
            return
        path = (BASE / name).resolve()
        if not path.is_relative_to(BASE) or not path.is_file():
            self.send_error(404)
            return
        mime = MIME.get(path.suffix.lower()) or mimetypes.guess_type(name)[0] or 'application/octet-stream'
        self.send_response(200)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(path.stat().st_size))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
        self.send_header('X-Frame-Options', 'DENY')
        self.end_headers()
        try:
            with path.open('rb') as stream:
                shutil.copyfileobj(stream, self.wfile)
        except (ConnectionResetError, BrokenPipeError, ConnectionAbortedError):
            pass  # Browser cancelled the response.


def server(port=0):
    return ThreadingHTTPServer(('127.0.0.1', port), Preview)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=18763)
    parser.add_argument('--no-browser', action='store_true')
    args = parser.parse_args()
    with server(args.port) as httpd:
        url = f'http://127.0.0.1:{httpd.server_port}/enhanced.html'
        print(url, flush=True)
        if not args.no_browser:
            webbrowser.open(url)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print('本地预览已结束。')
