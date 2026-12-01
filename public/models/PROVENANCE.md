# Russian offline speech recognition model

Alpha Cephei's [Vosk model catalog](https://alphacephei.com/vosk/models) explicitly lists `vosk-model-small-ru-0.22` as Apache 2.0. See `LICENSE` (from https://www.apache.org/licenses/LICENSE-2.0.txt). The upstream ZIP contains a model README and no separate license or NOTICE. All 14 regular files, including the README, are preserved byte-for-byte. Only the container, enclosing directory name and filesystem metadata changed.

| Artifact | SHA-256 |
| --- | --- |
| [Upstream ZIP](https://alphacephei.com/vosk/models/vosk-model-small-ru-0.22.zip) | `961d5ff98a17f4aa6de69864d0aa71fa5bac682301d2b5d17a3f24c5c99a46d4` |
| `vosk-small-ru-0.22.tar.gz` (46,105,759 bytes) | `6bae1af60dc1901ba3aecc25cafbf9afa103d6278c67762dce2ffff579fe2a79` |

## Runtime and layout

The installed `vosk-browser@0.0.8` worker in `dist/vosk.js` calls `extract(archivePath, localPath, true)` (strip first component), then constructs `new this.Vosk.Model(modelPath)` at that extraction directory. The tar therefore contains exactly one `model/` wrapper; paths such as `model/am/final.mdl`, `model/conf/mfcc.conf`, `model/conf/model.conf`, `model/graph/` and `model/ivector/` become direct children of the loaded model directory after stripping.

The browser runtime is separate from the model. `vosk-browser-NOTICE.txt` is the [upstream runtime NOTICE](https://github.com/ccoreilly/vosk-browser/blob/adf09505c686e1be31dd3bcf1e1ab7604c27b4b9/NOTICE) at the npm release's git revision. It credits the wrapper, WASM bindings, Vosk API, Kaldi and native dependencies and includes their notices. The wrapper is Apache-2.0 (`LICENSE`); its `uuid@9.0.0` dependency is MIT (`uuid-LICENSE.md`, copied from the installed npm package). Keep these notices with redistributed assets.

## Reproduce

Download the upstream ZIP as `vosk-ru.zip` and check its SHA-256 above. Run the following with CPython 3.11.4 and zlib 1.2.13 (the versions used here), then compare the output hash. Fixed gzip headers and normalized USTAR metadata avoid host filenames, ownership and timestamps.

```python
import gzip, tarfile, zipfile
from hashlib import sha256
from pathlib import Path

out = Path('vosk-small-ru-0.22.tar.gz')
with (zipfile.ZipFile('vosk-ru.zip') as z, out.open('wb') as f,
      gzip.GzipFile(filename='', fileobj=f, mode='wb', compresslevel=9, mtime=0) as gz,
      tarfile.open(fileobj=gz, mode='w|', format=tarfile.USTAR_FORMAT) as t):
    for path in sorted(z.namelist()):
        root, rel = path.split('/', 1)
        assert root == 'vosk-model-small-ru-0.22'
        info = tarfile.TarInfo(('model/' + rel).rstrip('/'))
        if path.endswith('/'):
            info.type, info.mode = tarfile.DIRTYPE, 0o755
            t.addfile(info)
        else:
            info.size = z.getinfo(path).file_size
            with z.open(path) as src:
                t.addfile(info, src)
print(sha256(out.read_bytes()).hexdigest())
```
