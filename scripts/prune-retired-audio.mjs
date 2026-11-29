// The standard editor no longer runs model-based audio cleanup.
// Do not ship/cache stale generated inference weights left by older local builds.
import {rm} from 'node:fs/promises';
for(const directory of ['audio-models','onnx'])await rm(new URL('../dist/'+directory+'/',import.meta.url),{recursive:true,force:true});
