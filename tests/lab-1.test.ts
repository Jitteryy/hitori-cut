import assert from 'node:assert/strict';
import test from 'node:test';
import { lab, source } from './lab.ts';
test('lab', async () => { assert.fail('LAB ' + JSON.stringify(await lab([
  { name: 'empty.mp4', probe: true, make: source(6) + ' -c:v libx264 -preset ultrafast -g 30 -pix_fmt yuv420p -c:a aac -movflags +faststart' },
]), null, 1)); });
