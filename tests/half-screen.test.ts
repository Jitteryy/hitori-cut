import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const css = readFileSync(new URL('../src/ui/desk.css', import.meta.url), 'utf8');
test('half of a wide screen keeps the panel with the main button and the finished videos', () => {
  assert.match(css, /@media\(max-width:1000px\) and \(min-width:861px\)\{\.desk\{grid-template-columns:184px minmax\(0,1fr\) 300px\}\}/);
  assert.doesNotMatch(css, /\.bin\{display:none\}/);
});
