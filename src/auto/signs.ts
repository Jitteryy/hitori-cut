/** What the small sign between the two names says: a gravestone or a cross-hair stands for an elimination, a crawling man for a knock. */
export type Sign = 'dead' | 'down';

/** Each picture of a block: 16×12 cells. */
const COLUMNS = 16, ROWS = 12, CELLS = COLUMNS * ROWS, FINE = 4;
/**
 * How much each cell speaks for a gravestone, a cross-hair or a crawling man, and not for letters or a weapon.
 * Learnt from the marked lines of 53 recordings in nine languages; the numbers of the check are in QA.md.
 * Two pictures for each sign: the first as tall as the line, the second fitted to the block itself.
 */
const WEIGHTS = Int8Array.from(atob(
  '4AonGwkGFCouNCcVEwMF+t4LJg/6Aw0mKh8F9Q8JBefpCAv97/8DJBwgBvf09wLt3/7n3vUYMEYsKy8S7Nzv5azVwMbpISsjCSA6GtvG0rGdzs/b+xQV6uYCISbXyNuUqN7d7REkJP4KCBYZ5OT6sMX8CAAaJBD6'
  + 'DSUSEOsBFNe49QYGDBUF6xEdFCYM/vvUueXr8Q4iGvwSIypCLRMC4b3l9wIqKRELBQIaOSMSDP/f+Q4bIv7q7tO20QERDw8VDgn64NLj/R4YBOTeyb7X+BkM9uDW2gE0OA/t18/g9R09I/72+wIeQjIYDvzR5Pwh'
  + 'Pi331v4QJj02PCERzvT+EB0b58ALGyg5IBocHtcBBvn/CNS88vYIE/Do4vW9+AHv8vHMqOX08SUbDu7XlusQEwP44NkDEeMEBwsD5prsCRoVEvP/MjEM+P8cB/m32eL9EQjr6yslA9oAOCUP4u/c1wsC9gArHv34'
  + 'EEA6JhIY//f/BQoRIPzV1+UHER8kJCknCxkaC/L/FC84Lw7u4NDAuRoqKxkC+P4XGATv6wQL8d8DDvvw29Xa/ffu2dLiBQTxFyfs4eHf+SkPAgQE/fr77O4O3Orv6vwL8QIjMAzs267R6NYQNCga8eIOQ1kT8OSp'
  + 'pbvBD1l/Zi0IDjdEGPvyw7XT2glKVUBGOTwSFPgABO7W9fD25vIAGzEU4Ojh5/D46gn92sLT8wIVIPrv/AMTGuwYGPvr3PQ0TlA/GBUJER3R5/Tpz8LkLysE+Ozz59jW6ebn3tLd8BIXA+XjwMPJwwMI++nS0Pw0'
  + 'Mw/s29v5BQgmHQsB7vccWVo6IADcAywhLTIJ7Obt/yk3Nx0O8ChAIxMzCeX89+f61+MLH/Y7RhXpGQLj+9q9wpqy5BTfIUoU4RgL/i4Z1PPb4fYP1hxSNN0ICyRNN+H/+v0E+LMMQSXxEwEgKwri2OkN8eGt0PD6'
  + 'CxDr7Q4QAfAiURHwzcTW2xkWAvL/DPISNE8oCd/U2vcLFRYD8ujY/QoOAv7l0/IJ+xAdEPwADBkbEggDAgMF+gUWJQ//+fMG++33BSQpHwD2APv++/nvCPfx/QsNDhEA2dm8yPD8GTsQ8hMdAfMECqSkj5/T5hMy'
  + '/PglMfzd48i6wsjT9wkqIwEONzz50NmezujyEzFCRDk9NjgsEAH0tN7/GzJFLA0bISYFBPwSEN7b+wsZIhX37PLkx+Hv+fzp6Ab/BhgjCODX6fP9CAD/+uMICxAvNxgI/QEXHxH/Af7i/AMLFQoFA/Td4fH59fTv'
  + '////8NzM2f342NPu8Ov3CBgaEP/jzdsEAMu+3vkADSInKQ7w4czb/e7Czebw+xAmPlAWxcbA6xkWCwwXByElGxk9/Yev2BxWGxU7TyxUPAL5LgqTn8QNSA/7ECr4LDHm5iYcr+oRHXRUIADwtg86DdkXLQsyPQkp'
  + 'Df3w1Z4URSLcDyQtSTMU8Njn0bqjBB4f9/7x9i4gC9TeCuvDv/8XESAH8/8kHfPZ3/r05eQOHicZ//kCEfbMtLbP3vcEGzg8'
), c => c.charCodeAt(0));
const SCALE = 0.03484, BIAS = [-6.517, -5.579, -6.016] as const;

/** Brightness of one part of the picture in 16×12 cells, with mean 0 and length 1, so light and contrast do not matter. */
function picture(light: (x: number, y: number) => number, centreX: number, centreY: number, across: number, down: number): Float32Array {
  const cells = new Float32Array(CELLS), stepX = 2 * across / COLUMNS, stepY = 2 * down / ROWS;
  let mean = 0, length = 0;
  for (let row = 0, i = 0; row < ROWS; row++) for (let column = 0; column < COLUMNS; column++, i++) {
    let sum = 0;
    for (let v = 0; v < FINE; v++) {
      const y = centreY - down + (row + (v + .5) / FINE) * stepY - .5, y0 = Math.floor(y), fy = y - y0;
      for (let u = 0; u < FINE; u++) {
        const x = centreX - across + (column + (u + .5) / FINE) * stepX - .5, x0 = Math.floor(x), fx = x - x0;
        sum += (light(x0, y0) * (1 - fx) + light(x0 + 1, y0) * fx) * (1 - fy) + (light(x0, y0 + 1) * (1 - fx) + light(x0 + 1, y0 + 1) * fx) * fy;
      }
    }
    cells[i] = sum; mean += sum / CELLS;
  }
  for (let i = 0; i < CELLS; i++) { cells[i] -= mean; length += cells[i] * cells[i]; }
  length = Math.sqrt(length) || 1;
  for (let i = 0; i < CELLS; i++) cells[i] /= length;
  return cells;
}

/** One block of the line in pixels; the right and lower edges are not included. */
export type Block = { left: number; right: number; top: number; bottom: number };
/**
 * Looks at one lone block of the line. `light(x, y)` tells how light blue a pixel is, 0..1.
 * Returns how likely it is either sign, 0..1; both are small for letters and weapons.
 */
export function compareSign(light: (x: number, y: number) => number, block: Block, line: { top: number; height: number }): Record<Sign, number> {
  const x = (block.left + block.right) / 2, width = block.right - block.left;
  const seen = [
    picture(light, x, line.top + line.height / 2, .95 * line.height, .72 * line.height),
    picture(light, x, (block.top + block.bottom) / 2, .72 * width, .54 * width),
  ];
  const odds = BIAS.map((bias, sign) => {
    let sum = 0;
    for (const [n, cells] of seen.entries()) for (let i = 0, at = (sign * 2 + n) * CELLS; i < CELLS; i++) sum += cells[i] * WEIGHTS[at + i];
    return Math.exp(Math.min(30, bias + sum * SCALE));
  }), all = odds.reduce((a, b) => a + b, 1);
  return { dead: (odds[0] + odds[1]) / all, down: odds[2] / all };
}
