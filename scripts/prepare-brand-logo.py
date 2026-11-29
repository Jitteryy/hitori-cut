"""Prepare the user-supplied transparent artwork; never erase its dark outline.
Usage: python scripts/prepare-brand-logo.py <source-image>
Only needed when replacing the artwork, not during normal builds.
"""
from pathlib import Path
import sys
from PIL import Image

image = Image.open(sys.argv[1]).convert('RGBA')
alpha = image.getchannel('A')
# Discard near-invisible stray pixels when measuring the transparent outer margin.
bounds = alpha.point(lambda value: 255 if value >= 16 else 0).getbbox()
if not bounds:
    raise ValueError('The artwork is transparent.')
left, top, right, bottom = bounds
padding = 12
image = image.crop((max(0, left-padding), max(0, top-padding), min(image.width, right+padding), min(image.height, bottom+padding)))
image.thumbnail((1024, 1024), Image.Resampling.LANCZOS)
target = Path(__file__).resolve().parents[1] / 'public' / 'branding' / 'hsoftt.png'
target.parent.mkdir(parents=True, exist_ok=True)
image.save(target, optimize=True)
print(f'{target}: {image.width}x{image.height}, transparent RGBA PNG')
