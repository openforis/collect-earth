import { describe, expect, it } from 'vitest';
import { buildPlotFile, copyPlotsWithNewIds, MAX_NOTE_LENGTH, noteText, parsePlotFile, type NoteColumn, type RoundColumn } from '../src/plots.js';
import { IdsCache, PARSED_OVERHEAD, ParsedCache, parsedFileCount, plotFileOf, plotIdsOf } from '../src/plotFileCache.js';
import { unitOfRecord } from '../src/rounds.js';

// The look-alikes noteText writes, by code point (single and fullwidth angle quotes and ampersand).
const LT = String.fromCharCode(0x2039);
const GT = String.fromCharCode(0x203a);
const AMP = String.fromCharCode(0xff06);
const ELLIPSIS = String.fromCharCode(0x2026);
const BOM = String.fromCharCode(0xfeff);
const BACKSLASH = String.fromCharCode(0xff3c);

const parse = (text: string | Buffer) => parsePlotFile(Buffer.isBuffer(text) ? text : Buffer.from(text, 'utf8'));
const build = (text: string | Buffer, keys: string[]) =>
  buildPlotFile(parse(text), new Set(keys)).toString('utf8');

describe('plot file parser', () => {
  it('detects the separator: the first of , ; tab | giving at least 3 columns', () => {
    expect(parse('id,lat,lon\n1,0,0\n').separator).toBe(',');
    expect(parse('id;lat;lon\n1;0,5;0,5\n').separator).toBe(';');
    expect(parse('id\tlat\tlon\n1\t0\t0\n').separator).toBe('\t');
    expect(parse('id|lat|lon\n1|0|0\n').separator).toBe('|');
    // A ; file whose first line has two commas is still not comma separated: 2 columns.
    expect(parse('id;x,y;lon\n1;0;0\n').separator).toBe(';');
  });

  it('reads quoted fields holding the separator, quotes and line breaks', () => {
    const text = 'id,lat,lon,wkt\n1,0,0,"POLYGON((0 0, 1 1,\n 2 2))"\n2,1,1,"say ""hi"""\n';
    const file = parse(text);
    expect(file.rows).toHaveLength(2);
    expect(file.rows[0].fields[3]).toBe('POLYGON((0 0, 1 1,\n 2 2))');
    expect(file.rows[1].fields[3]).toBe('say "hi"');
    expect(file.plotIds).toEqual(['1', '2']);
  });

  it('treats the first line as a header only when none of its fields is a number', () => {
    expect(parse('id,lat,lon\n1,0,0\n').header?.fields).toEqual(['id', 'lat', 'lon']);
    expect(parse('1,0,0\n2,1,1\n').header).toBeNull();
    expect(parse('1,0,0\n2,1,1\n').plotIds).toEqual(['1', '2']);
    expect(parse('plot,-12.5,1e3\n').header).toBeNull();
  });

  it('keeps a BOM, CRLF line breaks and skips empty lines', () => {
    const text = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('id,lat,lon\r\n\r\n1,0,0\r\n  \r\n2,1,1\r\n,,\r\n3,2,2')]);
    const file = parse(text);
    expect(file.bom).toBe(true);
    expect(file.lineEnding).toBe('\r\n');
    expect(file.header?.fields[0]).toBe('id');
    expect(file.plotIds).toEqual(['1', '2', '3']);
    const own = buildPlotFile(file, new Set(['1', '3']));
    expect(own.subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
    expect(own.subarray(3).toString('utf8')).toBe('id,lat,lon\r\n1,0,0\r\n3,2,2');
    // The last row of the original has no line break: one is added when rows follow it.
    expect(buildPlotFile(parse('1,0,0\n2,1,1'), new Set(['2', '1'])).toString('utf8')).toBe('1,0,0\n2,1,1');
  });

  it('builds a file of only the given plots, rows byte for byte, rows sharing an id together', () => {
    const text = 'id;lat;lon;wkt\n1;0;0;"A;B\nC"\n2;1;1;x\n1;5;5;second row of 1\n3;2;2;"é"\n';
    expect(build(text, ['1'])).toBe('id;lat;lon;wkt\n1;0;0;"A;B\nC"\n1;5;5;second row of 1\n');
    expect(build(text, ['3'])).toBe('id;lat;lon;wkt\n3;2;2;"é"\n');
    expect(build(text, [])).toBe('id;lat;lon;wkt\n');
    expect(parse(text).plotIds).toEqual(['1', '2', '3']);
  });

  it('keeps bytes that are not UTF-8 (a Latin-1 file) exactly', () => {
    const latin1 = Buffer.from('id,lat,lon,name\n1,0,0,Pe\xf1a\n2,1,1,x\n', 'latin1');
    const own = buildPlotFile(parse(latin1), new Set(['1']));
    expect(own).toEqual(Buffer.from('id,lat,lon,name\n1,0,0,Pe\xf1a\n', 'latin1'));
  });

  it('counts the widest row as the columns', () => {
    expect(parse('id,lat,lon\n1,0,0,extra,more\n').columnCount).toBe(5);
  });
});

describe('plot files with a round column', () => {
  const BOM = Buffer.from([0xef, 0xbb, 0xbf]);
  /** Round 2 on the plots in `copies`, 1 elsewhere. */
  const insert = (copies: string[]): RoundColumn => ({ kind: 'insert', value: (id) => (copies.includes(id) ? '2' : '1') });

  it('inserts round after the first column, with a header, for every separator', () => {
    for (const sep of [',', ';', '\t', '|']) {
      const j = (...fields: string[]) => fields.join(sep);
      const text = `${j('id', 'lat', 'lon', 'wkt')}\n${j('1', '0', '0', `"POLYGON((0 0${sep} 1 1,\n 2 2))"`)}\n${j('2', '1', '1', 'x')}\n`;
      const file = parse(text);
      expect(file.separator).toBe(sep);
      expect(buildPlotFile(file, null, insert(['2'])).toString('utf8')).toBe(
        `${j('id', 'round', 'lat', 'lon', 'wkt')}\n${j('1', '1', '0', '0', `"POLYGON((0 0${sep} 1 1,\n 2 2))"`)}\n${j('2', '2', '1', '1', 'x')}\n`,
      );
      expect(buildPlotFile(file, new Set(['2']), insert(['2'])).toString('utf8')).toBe(
        `${j('id', 'round', 'lat', 'lon', 'wkt')}\n${j('2', '2', '1', '1', 'x')}\n`,
      );
    }
  });

  it('inserts round without a header, after a quoted id, keeping a BOM, CRLF and a last row without a line break', () => {
    const text = Buffer.concat([BOM, Buffer.from('"1",0,0\r\n\r\n2,1,1\r\n1,5,5')]);
    const built = buildPlotFile(parse(text), null, insert(['1']));
    expect(built.subarray(0, 3)).toEqual(BOM);
    expect(built.subarray(3).toString('utf8')).toBe('"1",2,0,0\r\n2,1,1,1\r\n1,2,5,5');
    // Only plot 1: its last row gets no line break, the one before keeps its own.
    expect(buildPlotFile(parse(text), new Set(['1']), insert([])).subarray(3).toString('utf8')).toBe('"1",1,0,0\r\n1,1,5,5');
    // With a header, the header gets the column too; the last row stays without a break.
    const last = parse('id,lat,lon\r\n2,0,0\r\n1,1,1');
    expect(buildPlotFile(last, null, insert([])).toString('utf8')).toBe('id,round,lat,lon\r\n2,1,0,0\r\n1,1,1,1');
  });

  it('keeps the other bytes of a row exactly (Latin-1, spaces, quotes)', () => {
    const latin1 = Buffer.from('id,lat,lon,name\n 1 ,0,0,"Pe\xf1a ""x"""\n', 'latin1');
    expect(buildPlotFile(parse(latin1), null, insert([]))).toEqual(
      Buffer.from('id,round,lat,lon,name\n 1 ,1,0,0,"Pe\xf1a ""x"""\n', 'latin1'),
    );
  });

  it('replaces a column, quoting the value when it needs it, and leaves other rows and the header alone', () => {
    const text = 'id;round;lat;lon\n17;1;0;0\n17;"1";5;5\n18; 3 ;0;0\n19;1;0;0';
    const file = parsePlotFile(Buffer.from(text), 2);
    const replace = (value: string): RoundColumn => ({
      kind: 'replace',
      index: 1,
      value: (id, current) => (id === '17,1' ? value : current),
    });
    expect(buildPlotFile(file, null, replace('2')).toString('utf8')).toBe('id;round;lat;lon\n17;2;0;0\n17;2;5;5\n18; 3 ;0;0\n19;1;0;0');
    expect(buildPlotFile(file, null, replace('a;b')).toString('utf8')).toBe(
      'id;round;lat;lon\n17;"a;b";0;0\n17;"a;b";5;5\n18; 3 ;0;0\n19;1;0;0',
    );
    expect(buildPlotFile(file, new Set(['17,1']), replace('say "x"\n')).toString('utf8')).toBe(
      'id;round;lat;lon\n17;"say ""x""\n";0;0\n17;"say ""x""\n";5;5\n',
    );
    // A row too short for the column is left as it is.
    const short = parsePlotFile(Buffer.from('1;0;0\n2\n'), 1);
    expect(buildPlotFile(short, null, { kind: 'replace', index: 3, value: () => 'x' }).toString('utf8')).toBe('1;0;0\n2\n');
  });

  it('keeps CR-only line breaks, and adds one after a last row that had none', () => {
    const file = parse('id,lat,lon\r1,0,0\r2,1,1');
    expect(file.lineEnding).toBe('\r');
    expect(file.plotIds).toEqual(['1', '2']);
    expect(buildPlotFile(file, null, insert(['2'])).toString('utf8')).toBe('id,round,lat,lon\r1,1,0,0\r2,2,1,1');
    expect(buildPlotFile(file, new Set(['2']), insert([])).toString('utf8')).toBe('id,round,lat,lon\r2,1,1,1');
    // A one-row file without a break after its header row: the header gets the file's break.
    expect(buildPlotFile(parse('1,0,0\r'), null).toString('utf8')).toBe('1,0,0\r');
  });

  it('builds 100k rows with the round column quickly', () => {
    const lines = ['id,lat,lon,wkt'];
    for (let i = 1; i <= 100_000; i += 1) {
      lines.push(`${i},${i / 1000},-${i / 1000},"POLYGON((0 0, 1 1, 2 2))"`);
    }
    const file = parse(lines.join('\n') + '\n');
    const copies = new Set(file.plotIds.filter((_, i) => i % 10 === 0));
    const round: RoundColumn = { kind: 'insert', value: (id) => (copies.has(id) ? '2' : '1') };
    buildPlotFile(file, null, round); // warm up
    const started = performance.now();
    const built = buildPlotFile(file, new Set(file.plotIds), round);
    const elapsed = performance.now() - started;
    expect(built.length).toBe(file.data.length + 2 * 100_001 + 4);
    expect(elapsed).toBeLessThan(5000); // catches a hang, not a speed
  }, 30_000);

  it('records where each field starts and ends', () => {
    const row = parse('id,lat,lon\n"1,2" , 0,0\n').rows[0];
    expect(row.fields).toEqual(['1,2', '0', '0']);
    expect(row.fieldStarts).toEqual([11, 18, 21]);
    expect(row.fieldEnds).toEqual([17, 20, 22]);
  });
});

describe("plot files with the coordinator's note column (Task 16)", () => {
  const note = (column: number, notes: Record<string, string> = {}, keyFields = 1): NoteColumn => ({
    keyFields,
    column,
    value: (id) => notes[id] ?? '',
  });
  const insert: RoundColumn = { kind: 'insert', value: () => '1' };

  it('puts the note at its extra column: padding a row with fewer, inserting into one with more', () => {
    // Column 2: after 2 extra columns. Plot 1 has 1 (padded), 2 has 2 (appended), 3 has 3 (inserted).
    const file = parse('id,lat,lon,a\n1,0,0,x\n2,0,0,x,y\n3,0,0,x,y,z\n');
    expect(buildPlotFile(file, null, undefined, undefined, note(2, { 1: 'one', 3: 'three' })).toString()).toBe(
      'id,lat,lon,a,,coordinator_note\n1,0,0,x,,one\n2,0,0,x,y,\n3,0,0,x,y,three,z\n',
    );
    // Read back as Collect Earth reads a row: extra column 2 is the note, the others where they were.
    const back = parse(buildPlotFile(file, null, undefined, undefined, note(2, { 3: 'three' })));
    expect(back.rows.map((r) => r.fields[3 + 2])).toEqual(['', '', 'three']);
    expect(back.rows[2].fields).toEqual(['3', '0', '0', 'x', 'y', 'three', 'z']);
  });

  it('goes after the round the server inserts, and counts the keys of the file as uploaded', () => {
    const file = parse('id;lat;lon\r\n1;0;0\r\n2;1;1');
    expect(buildPlotFile(file, null, insert, undefined, note(0, { 2: 'a; b "c"' })).toString()).toBe(
      'id;round;lat;lon;coordinator_note\r\n1;1;0;0;\r\n2;1;1;1;"a; b ""c"""',
    );
    // A survey with its own round: two key columns, the round replaced in place.
    const own = parsePlotFile(Buffer.from('id,round,lat,lon,e\n17,1,0,0,5\n'), 2);
    const replace: RoundColumn = { kind: 'replace', index: 1, value: () => '2' };
    expect(buildPlotFile(own, null, replace, undefined, note(1, { '17,1': 'n' }, 2)).toString()).toBe(
      'id,round,lat,lon,e,coordinator_note\n17,2,0,0,5,n\n',
    );
  });

  it('counts the latitude and longitude only when they are numbers (decimal commas too), as Collect Earth does', () => {
    const file = parse('id;lat;lon;a\n1;0,5;-3,25;x\n2;POLYGON;-;x\n');
    // Plot 1: coordinates, the note after a (column 1); plot 2: none, extra columns from the second.
    expect(buildPlotFile(file, null, undefined, undefined, note(1, { 1: 'n1', 2: 'n2' })).toString()).toBe(
      'id;lat;lon;a;coordinator_note\n1;0,5;-3,25;x;n1\n2;POLYGON;n2;-;x\n',
    );
  });

  it('a file without a header row gets it in its data rows only; rank and plot choice as before', () => {
    const file = parse('1,0,0\n2,1,1\n3,2,2');
    expect(file.header).toBeNull();
    const rank = new Map([['3', 0], ['1', 1]]);
    expect(buildPlotFile(file, new Set(['1', '3']), insert, rank, note(1, { 3: 'x' })).toString()).toBe('3,1,2,2,,x\n1,1,0,0,,\n');
  });

  it('quotes a note holding any separator Collect Earth tries, so a file without a header keeps its own', () => {
    // A ; file without a header: a note with commas unquoted would make "," the separator Collect
    // Earth (and parsePlotFile) detect on its first line.
    const file = parse('2;-10.5;20.5;b\n');
    expect(file.separator).toBe(';');
    const built = buildPlotFile(file, null, insert, undefined, note(1, { 2: 'trees, grass, bare' }));
    expect(built.toString()).toBe('2;1;-10.5;20.5;b;"trees, grass, bare"\n');
    const back = parsePlotFile(built, 2);
    expect(back.separator).toBe(';');
    expect(back.rows[0].fields).toEqual(['2', '1', '-10.5', '20.5', 'b', 'trees, grass, bare']);
    for (const s of [',', ';', '|']) {
      expect(buildPlotFile(parse('1,0,0\n'), null, undefined, undefined, note(0, { 1: `a${s}b` })).toString()).toBe(`1,0,0,"a${s}b"\n`);
    }
  });

  it('a BOM and a quoted field with a line break keep their bytes', () => {
    const text = `${BOM}id,lat,lon,wkt\n1,0,0,"POLYGON((0 0,\n 1 1))"\n`;
    expect(buildPlotFile(parse(text), null, undefined, undefined, note(1, { 1: 'n' })).toString()).toBe(
      `${BOM}id,lat,lon,wkt,coordinator_note\n1,0,0,"POLYGON((0 0,\n 1 1))",n\n`,
    );
  });
});

describe("noteText: a comment as the plot file carries it (Task 16)", () => {
  it('leaves plain text alone and gives nothing for no comment', () => {
    expect(noteText('Look at the trees in the north corner')).toBe('Look at the trees in the north corner');
    expect(noteText('Árbol, ñandú')).toBe('Árbol, ñandú');
    expect(noteText(null)).toBe('');
    expect(noteText('   ')).toBe('');
  });

  it('puts it on one line, with nothing a balloon reads as HTML or as a value to fill', () => {
    const text = noteText('Trees <b>here</b>\r\n\n  & "there"\tnow $[EXTRA_id] ${x}');
    expect(text).not.toMatch(/[<>&"\r\n\t]|\$\[/);
    expect(text).toBe(`Trees ${LT}b${GT}here${LT}/b${GT} / ${AMP} 'there' now $ [EXTRA_id] \${x}`);
    expect(noteText(`a${String.fromCharCode(0x2028)}b${String.fromCharCode(0)}c`)).toBe('a / b c');
  });

  it("has no backslash, opencsv's escape character (a comment ending in a backslash and a quote broke the whole file)", () => {
    const text = noteText('see C:\\maps\\"north"\\');
    expect(text).not.toContain('\\');
    expect(text).toBe(`see C:${BACKSLASH}maps${BACKSLASH}'north'${BACKSLASH}`);
  });

  it('replaces the C1 control characters too (next line as a line break)', () => {
    const c1 = (code: number) => String.fromCharCode(code);
    expect(noteText(`a${c1(0x80)}b${c1(0x9f)}c${c1(0x85)}d`)).toBe('a b c / d');
  });

  it('cuts a long comment at MAX_NOTE_LENGTH characters, ending with an ellipsis, without splitting a character', () => {
    const long = noteText('x'.repeat(MAX_NOTE_LENGTH + 50));
    expect([...long]).toHaveLength(MAX_NOTE_LENGTH);
    expect(long.endsWith(ELLIPSIS)).toBe(true);
    const emoji = noteText(String.fromCodePoint(0x1f333).repeat(MAX_NOTE_LENGTH + 1));
    expect([...emoji]).toHaveLength(MAX_NOTE_LENGTH);
    expect(emoji).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/);
    expect(noteText('y'.repeat(MAX_NOTE_LENGTH))).toBe('y'.repeat(MAX_NOTE_LENGTH));
  });
});

describe('buildPlotFile safety', () => {
  it('throws rather than serve a buffer it did not fill', () => {
    const file = parse('id,lat,lon\n1,0,0\n2,1,1\n');
    // A row reaching past the content (it cannot, from the parser): fewer bytes copied.
    const broken = { ...file, rows: [file.rows[0], { ...file.rows[1], next: file.rows[1].next + 5 }] };
    expect(() => buildPlotFile(broken, null)).toThrow(/wrote/);
  });
});

describe('plotFileOf cache', () => {
  it('keeps one entry per checksum and key count', () => {
    const file = { checksum: 'cache-test-checksum', data: Buffer.from('id,year,lat,lon\n17,2020,0,0\n17,2021,1,1\n') };
    const one = plotFileOf(file, 1);
    const two = plotFileOf(file, 2);
    expect(one.plotIds).toEqual(['17']);
    expect(two.plotIds).toEqual(['17,2020', '17,2021']);
    expect(plotFileOf(file, 1)).toBe(one);
    expect(plotFileOf(file, 2)).toBe(two);
  });

  it('plotIdsOf keeps only the ids, never adding the parsed file to the shared cache', () => {
    const file = { checksum: 'ids-only-checksum', data: Buffer.from('id,lat,lon\n7,0,0\n8,1,1\n') };
    const before = parsedFileCount();
    expect(plotIdsOf(file, 1)).toEqual(['7', '8']);
    expect(parsedFileCount()).toBe(before);
    // Once the division parsed it, the ids come from that parse.
    const cached = { checksum: 'ids-from-parsed', data: Buffer.from('id,lat,lon\n9,0,0\n') };
    const parsed = plotFileOf(cached, 1);
    expect(plotIdsOf(cached, 1)).toBe(parsed.plotIds);
  });

  it('keeps plot id lists bounded by their total number of ids, besides their number', () => {
    const cache = new IdsCache(8, 10);
    const four = () => ['1', '2', '3', '4'];
    const a = cache.get('a', four);
    cache.get('b', four);
    expect(cache.get('a', four)).toBe(a);
    expect(cache.ids).toBe(8);
    cache.get('c', four); // 12 ids: b, the least recently used, goes
    expect(cache.size).toBe(2);
    expect(cache.ids).toBe(8);
    expect(cache.get('a', four)).toBe(a);
    // A list over half the ids is given but not kept.
    cache.get('big', () => ['1', '2', '3', '4', '5', '6']);
    expect(cache.size).toBe(2);
    const entries = new IdsCache(2, 100);
    entries.get('x', four);
    entries.get('y', four);
    entries.get('z', four);
    expect(entries.size).toBe(2);
  });

  it('is bounded by the estimated memory of the parsed files, besides their number', () => {
    const data = Buffer.from('id,lat,lon\n1,0,0\n'); // 17 bytes
    const estimate = data.length * PARSED_OVERHEAD;
    const cache = new ParsedCache(8, estimate * 2);
    const a = cache.get('a', data, () => parse(data));
    cache.get('b', data, () => parse(data));
    expect(cache.get('a', data, () => parse(data))).toBe(a);
    expect(cache.bytes).toBe(estimate * 2);
    // A third pushes out the least recently used (b).
    cache.get('c', data, () => parse(data));
    expect(cache.size).toBe(2);
    expect(cache.bytes).toBe(estimate * 2);
    expect(cache.get('a', data, () => parse(data))).toBe(a);
    let parsed = 0;
    cache.get('b', data, () => (parsed += 1, parse(data)));
    expect(parsed).toBe(1);
    // A file estimated over half the bytes is not kept.
    const big = Buffer.concat([data, data, data]);
    const first = cache.get('big', big, () => parse(big));
    expect(cache.get('big', big, () => parse(big))).not.toBe(first);
    expect(cache.size).toBe(2);
  });
});

describe('unitOfRecord (id-only survey)', () => {
  const ids = new Set(['17', '17a', '2']);
  it('matches the id, or the id followed by more key values', () => {
    expect(unitOfRecord('17', ids, null)).toBe('17');
    expect(unitOfRecord('17,2020', ids, null)).toBe('17');
    expect(unitOfRecord('17a,x,y', ids, null)).toBe('17a');
    expect(unitOfRecord('171', ids, null)).toBeNull();
    expect(unitOfRecord('3,17', ids, null)).toBeNull();
  });
});

describe('copyPlotsWithNewIds', () => {
  it("renames the plot id, not the round, when the survey's own round is the first key", () => {
    const file = parsePlotFile(Buffer.from('round,id,lat\n2024,17,1.5\n2024,18,2.5\n'), 2);
    const copy = copyPlotsWithNewIds(file, 1, 2, (id) => `T-${id}`, new Set(), 1)!;
    expect(copy.plotIds).toEqual(['2024,T-17']);
    expect(copy.data.toString()).toBe('round,id,lat\n2024,T-17,1.5\n');
  });
});
