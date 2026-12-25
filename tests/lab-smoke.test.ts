import test from 'node:test';
import assert from 'node:assert/strict';
import { announce, occupied } from '../src/one-job';
test('lab works', () => { announce('reel', () => true); assert.ok(occupied('film')); assert.equal(occupied('reel'), null); });
