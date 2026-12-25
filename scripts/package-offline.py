"""Package only committed files and the built site. Never include recordings or secrets."""
from pathlib import Path
from subprocess import check_output
from zipfile import ZipFile, ZIP_DEFLATED
import re
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'hitori-cut-offline.zip'
FILES = ['README.md','DESIGN.md','THIRD_PARTY_NOTICES.md','LICENSE','public/icon.svg','public/manifest.webmanifest','public/voice-capture.worklet.js','public/licenses','public/fonts','public/sounds','serve-local.py','serve-local.mjs','start-windows.cmd','package.json','package-lock.json','index.html','receive-sounds.html','tsconfig.json','vite.config.ts','src','scripts',':!scripts/metro']
# What the build itself makes. The rest of dist comes from public/ and is under git.
BUILT = re.compile(r'(index|receive-sounds)\.html|sw\.js|(assets|ffmpeg|models/(gigaam|ort|voice|cutout)-[^/]+)/.+')
def git(*command): return check_output(['git',*command],cwd=ROOT,encoding='utf-8')
known = set(git('ls-files','-z','public').split('\0'))
dist = {path.relative_to(ROOT/'dist').as_posix(): path for path in sorted((ROOT/'dist').rglob('*')) if path.is_file()}
extra = [name for name in dist if 'public/'+name not in known and not BUILT.fullmatch(name)]
if 'index.html' not in dist: raise SystemExit('dist/index.html is missing. Run npm run build first.')
if extra: raise SystemExit('Not under git, remove from public/ and build again: '+', '.join(extra))
git('archive','--prefix=hitori-cut/','-o',str(OUT),'HEAD','--',*FILES)
with ZipFile(OUT,'a',ZIP_DEFLATED,compresslevel=6) as archive:
    for name,path in dist.items(): archive.write(path,'hitori-cut/dist/'+name)
print(f'Created {OUT.name}: {OUT.stat().st_size/1024**2:.1f} MiB')
