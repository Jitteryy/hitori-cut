import test from 'node:test';
import assert from 'node:assert/strict';
import {fragmentToken, incomingPack, restoreLocalPack, savingOrder, senderOrigin} from '../src/local-sound-pack';
import {createSoundBackup, SOUND_BACKUP_LIMIT} from '../src/sound-backup';
import {boundedBackup, trustedNavigation} from '../src/local-sound-transfer';

test('auto intake requires a trusted top-level navigation', () => {
  for (const path of ['/', '/start/abc']) {
    assert.equal(trustedNavigation(senderOrigin + path, true), true);
    assert.equal(trustedNavigation(senderOrigin + path, false), false);
  }
  for (const ref of ['', senderOrigin + '/pack/abc', senderOrigin + '/?x', 'http://localhost:18789/', 'https://public.example/start/']) {
    assert.equal(trustedNavigation(ref, true), false);
  }
});

test('local GET requires a bounded exact Content-Length', async () => {
  const response = (length?:string) => new Response('abc', {headers:length ? {'Content-Length':length} : {}});
  assert.equal(await (await boundedBackup(response('3'))).text(), 'abc');
  for (const bad of [undefined, '2', '4', '0', '3e0', String(SOUND_BACKUP_LIMIT+1)]) await assert.rejects(boundedBackup(response(bad)));
});

test('only a matching attempt can supply a Blob', () => {
  const token = 'ab'.repeat(32), opened = {} as Window;
  assert.equal(fragmentToken('#' + token), token);
  for (const bad of ['#' + token.toUpperCase(), token, '#' + token + '/']) assert.equal(fragmentToken(bad), null);
  const data = {type: 'hitori-local-sound-pack-v1', token, backup: new Blob(['pack'])};
  const event = {source: opened, origin: senderOrigin, data} as MessageEvent;
  assert.equal(incomingPack(event, opened, token)?.backup, data.backup);
  assert.equal(incomingPack(event, null, token), null);
  assert.equal(incomingPack(event, {} as Window, token), null);
  assert.equal(incomingPack(event, opened, token.slice(1)), null);
  assert.equal(incomingPack({...event, origin: senderOrigin + '.example'}, opened, token), null);
  assert.deepEqual(incomingPack({...event, data: {...data, backup: 'not bytes'}}, opened, token), {backup:null});
});

test('restored sounds stand in the library in the order they had, the newest first', async () => {
  const files = ['new', 'middle', 'old'].map(name => new File([name], name + '.wav', {type:'audio/wav'}));
  const sounds = files.map((file, i) => ({id:file.name, fileName:file.name, name:file.name, duration:5, size:file.size, createdAt:9 - i, type:file.type}));
  const pack = await createSoundBackup(sounds, async id => files.find(file => file.name === id)!);
  let saved: typeof sounds = [];
  await restoreLocalPack(pack, {readSoundDuration: async () => 5,
    // The library lists the sound that was saved last at the top.
    listSounds: async () => [...saved].sort((a, b) => b.createdAt - a.createdAt),
    saveSound: async (file: File, duration: number, name?: string) => {
      const sound = {id:'sound-' + file.name, fileName:file.name, name:name!, duration, size:file.size, createdAt:100 + saved.length, type:file.type};
      saved = [...saved, sound]; return sound;
    }});
  assert.deepEqual(saved.sort((a, b) => b.createdAt - a.createdAt).map(sound => sound.name), ['new.wav', 'middle.wav', 'old.wav']);
  assert.deepEqual(savingOrder(['new', 'middle', 'old']), ['old', 'middle', 'new']);
});

test('restore saves one copy, measures duration, and preserves existing names', async () => {
  const file = new File(['test'], 'example.wav', {type:'audio/wav'});
  const sound = {id:'example', fileName:file.name, name:'Pack name', duration:5, size:file.size, createdAt:1, type:file.type};
  const pack = await createSoundBackup([sound,sound], async () => file);
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())).toString('hex');
  const existing: (typeof sound)[] = [];
  let probes = 0;
  const library = {listSounds: async () => existing, readSoundDuration: async () => {probes++; return 2;},
    saveSound: async (_file: File, duration:number, name?:string) => {
      assert.equal(name, sound.name); assert.equal(duration, 2);
      const saved = {...sound, id:'sound-'+hash}; existing.push(saved); return saved;
    }};
  assert.deepEqual(await restoreLocalPack(pack, library), {added:1,duplicates:1});
  existing[0].name = 'Edited';
  assert.deepEqual(await restoreLocalPack(pack, library), {added:0,duplicates:2});
  assert.equal(existing[0].name, 'Edited'); assert.equal(probes, 1);
});
