import { describe, expect, it } from 'vitest';
import { buildPlotIndex, filesOfUnit, unitIndex, unitsOfPlot } from '../src/plotSearch.js';

describe('plot index', () => {
  it('finds a unit exactly as written; ids with letters and commas', () => {
    const index = buildPlotIndex([{ id: 'f1', filename: 'a.csv', units: ['Plot-A', 'plot-b', 'X,1', 'x,2'] }], null);
    expect(index.units[unitIndex(index, 'X,1')]).toBe('X,1');
    expect(index.units[unitIndex(index, 'plot-b')]).toBe('plot-b');
    expect(unitIndex(index, 'x,1')).toBe(-1);
  });

  it('the id the collector sees (the keys hidden from the record list left out)', () => {
    // An own round hidden from the record list: the unit "17,2025" is "17" for the collector.
    const index = buildPlotIndex([{ id: 'f1', filename: 'a.csv', units: ['17,2025', '17,2026', '170,2025', '7,2025'] }], [false, true]);
    expect(index.names[unitIndex(index, '17,2026')]).toBe('17');
    expect(index.names[unitIndex(index, '170,2025')]).toBe('170');
  });

  it('every file holding a plot, in the files\' order', () => {
    const index = buildPlotIndex(
      [
        { id: 'f1', filename: 'north.csv', units: ['1', '2', '2'] },
        { id: 'f2', filename: 'south.csv', units: ['3', '1'] },
        { id: 'f3', filename: 'checks.csv', units: ['1'] },
      ],
      null,
    );
    expect(filesOfUnit(index, unitIndex(index, '1'))).toEqual([
      { id: 'f1', filename: 'north.csv' },
      { id: 'f2', filename: 'south.csv' },
      { id: 'f3', filename: 'checks.csv' },
    ]);
    expect(filesOfUnit(index, unitIndex(index, '2'))).toEqual([{ id: 'f1', filename: 'north.csv' }]);
    expect(index.units).toEqual(['1', '2', '3']);
  });

  it('an own round: the units of each plot kept with the index (its other rounds)', () => {
    const files = [{ id: 'f1', filename: 'a.csv', units: ['17,2025', '170,2025', '17,2026'] }, { id: 'f2', filename: 'b.csv', units: ['17,2027'] }];
    const own = buildPlotIndex(files, null, { count: 2, roundIndex: 1 });
    expect(unitsOfPlot(own, '17,2026')).toEqual(['17,2025', '17,2026', '17,2027']);
    expect(unitsOfPlot(own, '170,2025')).toEqual(['170,2025']);
    // No round in the units: each unit alone.
    expect(unitsOfPlot(buildPlotIndex(files, null), '17,2026')).toEqual(['17,2026']);
  });
});
