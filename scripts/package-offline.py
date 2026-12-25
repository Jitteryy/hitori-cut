"""Package only explicitly allowed editor files. Never include recordings or secrets."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'hitori-cut-offline.zip'
FILES = ['README.md','QA.md','DESIGN.md','THIRD_PARTY_NOTICES.md','LICENSE','public/icon.svg','public/manifest.webmanifest','public/voice-capture.worklet.js','serve-local.py','serve-local.mjs','start-windows.cmd','package.json','package-lock.json','index.html','tsconfig.json','vite.config.ts']
DIRS = ['dist','src','scripts','tests','backend','deploy-media','public/licenses','public/fonts','public/sounds']
with ZipFile(OUT,'w',ZIP_DEFLATED,compresslevel=6) as archive:
    for name in FILES:
        path=ROOT/name
        if path.is_file(): archive.write(path,'hitori-cut/'+name)
    for name in DIRS:
        for path in sorted((ROOT/name).rglob('*')):
            if path.is_file() and '__pycache__' not in path.parts and 'data' not in path.relative_to(ROOT).parts and path.suffix not in ('.pyc','.mp4','.mov','.webm','.wav','.mp3','.m4a'):
                archive.write(path,'hitori-cut/'+path.relative_to(ROOT).as_posix())
print(f'Created {OUT.name}: {OUT.stat().st_size/1024**2:.1f} MiB')
