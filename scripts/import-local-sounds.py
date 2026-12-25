"""Open a private .hitori-sounds pack in the default browser's Hitori library."""
import argparse
import json
import secrets
import shutil
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

LOCAL = 'http://127.0.0.1:18789'
EDITOR = 'https://jitteryy.github.io'
RECEIVER = EDITOR + '/hitori-cut/receive-sounds.html'
LIMIT = 500 * 1024**2 + 256 * 1024 + 18


def serve(pack):
    if pack.suffix != '.hitori-sounds' or not pack.is_file() or not 0 < pack.stat().st_size <= LIMIT:
        raise ValueError('Expected a local .hitori-sounds backup (up to 500 MiB of audio).')
    token = secrets.token_hex(32)
    start, popup, backup, result = (f'/{part}/{token}' for part in ('start', 'pack', 'backup', 'result'))
    target = RECEIVER + '#' + token
    start_html = f'''<!doctype html><meta charset="utf-8"><meta name="referrer" content="origin"><title>Hitori Cut</title><a href="{target}">Открыть Hitori Cut</a><script>location.replace({json.dumps(target)})</script>'''.encode()
    popup_html = f'''<!doctype html><meta charset="utf-8"><title>Hitori Cut</title><p id="status">Передаю звуки в Hitori Cut…</p><script>
const token={json.dumps(token)}, editor={json.dumps(EDITOR)}, receiver=window.opener;
const text=document.querySelector('#status');
window.addEventListener('message', async e=>{{const d=e.data;if(!receiver||e.source!==receiver||e.origin!==editor||d?.type!=='hitori-local-sound-pack-result-v1'||d.token!==token)return;
text.textContent=d.ok?'Звуки добавлены. Можно вернуться в редактор.':'Не удалось завершить импорт.';
if(d.ok){{await fetch({json.dumps(result)},{{method:'POST',headers:{{'Content-Type':'application/json'}},body:JSON.stringify(d)}});window.close();}} }});
(async()=>{{if(!receiver)throw Error();const r=await fetch({json.dumps(backup)});if(!r.ok)throw Error();const file=await r.blob();receiver.postMessage({{type:'hitori-local-sound-pack-v1',token,backup:file}},editor);}})().catch(()=>text.textContent='Не удалось передать звуки. Запусти импорт ещё раз.');
</script>'''.encode()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):  # Do not log private links or track names.
            pass

        def allowed(self):
            return self.headers.get('Host') == '127.0.0.1:18789'

        def respond(self, status, size, mime='text/plain', cors=False, ref='no-referrer'):
            self.send_response(status)
            self.send_header('Content-Type', mime)
            self.send_header('Content-Length', str(size))
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Referrer-Policy', ref)
            self.send_header('X-Frame-Options', 'DENY')
            self.send_header('X-Content-Type-Options', 'nosniff')
            if cors and self.headers.get('Origin') == EDITOR:
                self.send_header('Access-Control-Allow-Origin', EDITOR)
                self.send_header('Vary', 'Origin')
                self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
                self.send_header('Access-Control-Allow-Headers', 'Content-Type')
                self.send_header('Access-Control-Allow-Private-Network', 'true')
            self.end_headers()

        def do_OPTIONS(self):
            if not self.allowed() or self.path not in (backup, result) or self.headers.get('Origin') != EDITOR:
                return self.respond(403, 0)
            self.respond(204, 0, cors=True)

        def do_GET(self):
            if not self.allowed():
                return self.respond(403, 0)
            if self.path in (start, popup):
                page = start_html if self.path == start else popup_html
                self.respond(200, len(page), 'text/html; charset=utf-8', ref='origin')
                self.wfile.write(page)
            elif self.path == backup and (self.headers.get('Origin') == EDITOR or self.headers.get('Sec-Fetch-Site') == 'same-origin'):
                with pack.open('rb') as src:
                    self.respond(200, pack.stat().st_size, 'application/octet-stream', cors=True)
                    shutil.copyfileobj(src, self.wfile)
            else:
                self.respond(404, 0)

        def do_POST(self):
            if not self.allowed() or self.path != result or self.headers.get('Origin') not in (EDITOR, LOCAL):
                return self.respond(403, 0)
            try:
                n = int(self.headers.get('Content-Length', '0'))
                if not 0 < n <= 1024:
                    raise ValueError('size')
                data = json.loads(self.rfile.read(n))
                if data['token'] != token or data['type'] != 'hitori-local-sound-pack-result-v1' or data['ok'] is not True:
                    raise ValueError('result')
                added, duplicates = data['added'], data['duplicates']
                if not all(type(x) is int and 0 <= x <= 100 for x in (added, duplicates)) or not 0 < added + duplicates <= 100:
                    raise ValueError('count')
            except (KeyError, ValueError, TypeError):
                return self.respond(400, 0, cors=True)
            self.respond(204, 0, cors=True)
            print(f'Imported: {added}; already present: {duplicates}.', flush=True)
            self.server.finished = True

    with ThreadingHTTPServer(('127.0.0.1', 18789), Handler) as server:
        server.timeout = 0.5
        server.finished = False
        webbrowser.open(LOCAL + start, new=2)
        deadline = time.monotonic() + 600
        while not server.finished and time.monotonic() < deadline:
            server.handle_request()
        if not server.finished:
            raise SystemExit('Import not confirmed. Run again to retry.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pack', type=Path)
    serve(parser.parse_args().pack)
