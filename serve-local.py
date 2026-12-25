"""Serve the prebuilt editor locally, without pip or internet."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit
import threading
import webbrowser
import sys

ROOT = Path(__file__).resolve().parent / 'dist'
PREFIX = '/hitori-cut/'
PORT = 8789

class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self):
        if urlsplit(self.path).path == '/':
            self.send_response(302)
            self.send_header('Location', PREFIX)
            self.end_headers()
            return
        if not urlsplit(self.path).path.startswith(PREFIX):
            self.send_error(404)
            return
        super().do_GET()

    def translate_path(self, path):
        clean = unquote(urlsplit(path).path)
        if not clean.startswith(PREFIX):
            return str(ROOT / '__not_found__')
        relative = clean[len(PREFIX):]
        target = (ROOT / relative).resolve()
        if target != ROOT.resolve() and ROOT.resolve() not in target.parents:
            return str(ROOT / '__not_found__')
        return str(target)

    def end_headers(self):
        # The next version will lie at the same address: the browser has to ask every time and gets 304 for what is the same.
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def send_head(self):
        # Python answers "not modified" to every older file as well: after a step back to an older release the browser would keep the page of the newer one.
        file = Path(self.translate_path(self.path))
        try:
            date = self.date_time_string((file / 'index.html' if file.is_dir() else file).stat().st_mtime)
        except OSError:
            date = None
        if self.headers.get('If-Modified-Since') != date:
            del self.headers['If-Modified-Since']
        return super().send_head()

    def list_directory(self, path):
        self.send_error(404)
        return None

    def log_message(self, *args):
        pass

if __name__ == '__main__':
    if not (ROOT / 'index.html').is_file():
        raise SystemExit('dist/index.html is missing. Use the offline release ZIP or build the source first.')
    server = ThreadingHTTPServer(('127.0.0.1', PORT), Handler)
    url = f'http://127.0.0.1:{PORT}{PREFIX}'
    print('HITORI CUT:', url, '\nKeep this window open. Ctrl+C to stop.')
    if '--no-open' not in sys.argv:
        # A page saved from an older launcher came without the order to ask. A new version gets a new address, so that it is not shown again.
        version = int((ROOT / 'index.html').stat().st_mtime)
        threading.Timer(.6, lambda: webbrowser.open(f'{url}?v={version}')).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
