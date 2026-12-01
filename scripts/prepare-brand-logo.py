"""Prepare the editor's own transparent hsoftt lettering (never input footage).
Usage: python scripts/prepare-brand-logo.py wordmark.png
For the legacy 1024x305 composite only, append: --crop 301 0 1024 305
Review the result, update BRAND_LOGO_PATH and remove the previous bundled asset.
"""
import argparse
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from PIL import Image

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('source', type=Path)
parser.add_argument('--crop', type=int, nargs=4, metavar=('LEFT', 'TOP', 'RIGHT', 'BOTTOM'))
args = parser.parse_args()
with Image.open(args.source) as source:
    image = source.convert('RGBA')
if args.crop:
    image = image.crop(args.crop)
alpha = image.getchannel('A')
if alpha.getextrema()[0] == 255:
    raise ValueError('Expected transparent wordmark artwork.')
bounds = alpha.point(lambda value: 255 if value >= 8 else 0).getbbox()
if not bounds:
    raise ValueError('The artwork is transparent.')
# Keep antialiased edges and dark outlines, with clear space on all sides.
left, top, right, bottom = bounds
image = image.crop((left-2, top-2, right+2, bottom+2))
image.thumbnail((720, 220), Image.Resampling.LANCZOS)
canvas = Image.new('RGBA', (744, 244))
canvas.paste(image, ((744-image.width)//2, (244-image.height)//2))
buffer = BytesIO()
canvas.save(buffer, format='PNG', optimize=True)
data = buffer.getvalue()
target = Path(__file__).resolve().parents[1] / 'public' / 'branding' / f'hsoftt-{sha256(data).hexdigest()[:12]}.png'
target.parent.mkdir(parents=True, exist_ok=True)
target.write_bytes(data)
print(f'{target}: {canvas.width}x{canvas.height}, transparent RGBA PNG')
