// Puts together what the runners have found: node join-fights.mjs <folder with one folder for every runner> <where to>.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [from, to] = process.argv.slice(2), read = file => existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).clips : {};
const folders = readdirSync(from).map(name => path.join(from, name)), clips = {}, { items } = JSON.parse(readFileSync(path.join(folders[0], 'library.json'), 'utf8'));
// First what was known before, the same in every folder, then what every runner has found out itself.
for (const folder of folders) Object.assign(clips, read(path.join(folder, 'fights.json')));
for (const folder of folders) for (const name of readdirSync(folder).filter(n => /^part-\d+\.json$/.test(n))) Object.assign(clips, read(path.join(folder, name)));
mkdirSync(path.join(to, 'clips'), { recursive: true });
const sure = new Map(folders.flatMap(folder => existsSync(path.join(folder, 'clips')) ? readdirSync(path.join(folder, 'clips')).map(name => [name, path.join(folder, 'clips', name)]) : []));
for (const { id } of items) if (sure.has(`${id}.json`)) cpSync(sure.get(`${id}.json`), path.join(to, 'clips', `${id}.json`));
writeFileSync(path.join(to, 'fights.json'), JSON.stringify({ version: 1, updated: Math.floor(Date.now() / 1000), clips: Object.fromEntries(items.flatMap(({ id }) => clips[id] ? [[id, clips[id]]] : [])) }) + '\n');
console.log(`clips ${items.length}, counted ${Object.keys(clips).length}, known exactly ${sure.size}`);
