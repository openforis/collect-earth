import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { xlsxOf } from '../src/xlsx.js';

describe('xlsxOf', () => {
  it('names each sheet once whatever its case: Excel does not open a workbook with "Data" and "data"', () => {
    const workbook = strFromU8(unzipSync(xlsxOf([{ title: 'Forest', rows: [] }, { title: 'forest', rows: [] }]))['xl/workbook.xml']);
    expect([...workbook.matchAll(/<sheet name="([^"]*)"/g)].map((m) => m[1])).toEqual(['Forest', 'forest 2']);
  });
});
