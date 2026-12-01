import test from 'node:test';
import assert from 'node:assert/strict';
import {sourceWordTimes} from '../src/transcribe';

test('encoder edge context does not move real captions or create out-of-file words',()=>{
  const words=sourceWordTimes([{text:'а',start:0,end:.1},{text:'б',start:.12,end:.36},
    {text:'в',start:.72,end:1.4},{text:'г',start:1.41,end:1.46}],1);
  assert.deepEqual(words,[{text:'б',start:0,end:.12},{text:'в',start:.48,end:1}]);
});
