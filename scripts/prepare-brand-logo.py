"""Prepare the editor's own transparent Telegram + hsoftt artwork (never input footage).
Usage: python scripts/prepare-brand-logo.py artwork.png
Keep both the Telegram icon and lettering in the source artwork.
Review the result, update BRAND_LOGO_PATH and dimensions, and remove the previous asset.
"""
import argparse
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from PIL import Image, ImageCms

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('source', type=Path)
parser.add_argument('--crop', type=int, nargs=4, metavar=('LEFT', 'TOP', 'RIGHT', 'BOTTOM'))
args = parser.parse_args()
with Image.open(args.source) as source:
    image = source.convert('RGBA')
    profile = source.info.get('icc_profile')
# Every logo gets ordinary sRGB colours.
if profile and ImageCms.getOpenProfile(BytesIO(profile)).profile.xcolor_space.strip() == 'RGB':
    image = ImageCms.profileToProfile(image, BytesIO(profile), ImageCms.createProfile('sRGB'), outputMode='RGBA')
if args.crop:
    image = image.crop(args.crop)
alpha = image.getchannel('A')
if alpha.getextrema()[0] == 255:
    raise ValueError('Expected transparent logo artwork.')
bounds = alpha.point(lambda value: 255 if value >= 8 else 0).getbbox()
if not bounds:
    raise ValueError('The artwork is transparent.')
# Keep antialiased edges and dark outlines, with clear space on all sides.
left, top, right, bottom = bounds
image = image.crop((left-2, top-2, right+2, bottom+2))
image.thumbnail((1024, 1024), Image.Resampling.LANCZOS)
# A fresh picture of the seen pixels.
seen = image.getchannel('A').point(lambda value: 255 if value >= 8 else 0)
image = Image.composite(image, Image.new('RGBA', image.size), seen)
buffer = BytesIO()
image.save(buffer, format='PNG', optimize=True)
data = buffer.getvalue()
target = Path(__file__).resolve().parents[1] / 'public' / 'branding' / f'hsoftt-{sha256(data).hexdigest()[:12]}.png'
target.parent.mkdir(parents=True, exist_ok=True)
target.write_bytes(data)
print(f'{target}: {image.width}x{image.height}, transparent RGBA PNG')
