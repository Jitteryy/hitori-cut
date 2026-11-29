// Preserve the native browser media toolkit's license in web/offline distributions.
import {mkdir,copyFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
await mkdir(root+'public/licenses',{recursive:true});
await copyFile(root+'node_modules/mediabunny/LICENSE',root+'public/licenses/mediabunny-MPL-2.0.txt');
