import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

// Canvas text needs a font that the page has declared. Without it the quick exporter gives up and the slow one takes minutes.
test('every font that is burnt into a video is declared for the page, Cyrillic and Latin', () => {
  const css = readFileSync('src/ui/tokens.css', 'utf8'), faces = css.match(/@font-face\s*{[^}]*}/g) ?? [], source = readFileSync('src/subtitle-font.ts', 'utf8');
  const families = [...source.matchAll(/'\d+ 16px ("?)([^"']+)\1'/g)].map(m => m[2]);
  assert.deepEqual(families, ['Unbounded Captions', 'Manrope']);
  for (const family of families) {
    const mine = faces.filter(face => new RegExp(`font-family:\\s*"?${family}"?;`).test(face));
    assert.equal(mine.length, 2, family);
    for (const face of mine) assert.ok(existsSync('public' + /url\('?([^')]+)/.exec(face)![1]), face);
  }
});
