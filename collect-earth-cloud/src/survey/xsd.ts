// A survey checked against Collect's XML Schemas (schemas/README.md): idml3.xsd (the survey) and idml3-ui.xsd (the
// form's options), with xmllint (libxml2 built to WebAssembly, run in a worker thread: a check of a large survey takes
// about 100 ms and leaves the server's thread free). Their imports are served from the files of schemas/, never the
// network. What Collect itself writes beyond these schemas is not counted (KNOWN_GAPS). Local mode has a stand-in
// (src/localBuild/xsd.ts): the designer does not save there.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { validateXML } from 'xmllint-wasm';

const SCHEMAS = fileURLToPath(new URL('../../schemas/', import.meta.url));
/** Where idml3-ui.xsd imports idml3.xsd from, and idml3.xsd its xml.xsd beside it */
const COLLECT = 'https://raw.github.com/openforis/collect/master/collect-core/src/main/resources/';

/** An error of the schemas: its line in the survey, and libxml2's words */
export interface XsdError {
  line: number | null;
  message: string;
}

/**
 * What Collect writes in its own surveys and templates beyond the schemas (schemas/README.md): the survey's dates and
 * its attributes of other namespaces, and the lookup tables' element.
 */
export const KNOWN_GAPS: readonly RegExp[] = [
  /Element '\{http:\/\/www\.openforis\.org\/idml\/3\.0\}survey', attribute '(created|modified)': The attribute '\1' is not allowed\./,
  /Element '\{http:\/\/www\.openforis\.org\/idml\/3\.0\}survey', attribute '\{[^}]+\}\w+': The attribute '\{[^}]+\}\w+' is not allowed\./,
  /Element '\{http:\/\/www\.openforis\.org\/idml\/3\.0\}referenceDataSchema': This element is not expected\./,
];

let files: { main: string; preload: Array<{ fileName: string; contents: string }> } | null = null;
function schemaFiles() {
  if (!files) {
    const read = (name: string) => readFileSync(`${SCHEMAS}${name}`, 'utf8');
    files = {
      main: [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:collect-earth-cloud:idml">',
        `  <xs:import namespace="http://www.openforis.org/idml/3.0" schemaLocation="${COLLECT}idml3.xsd"/>`,
        '  <xs:import namespace="http://www.openforis.org/collect/3.0/ui" schemaLocation="idml3-ui.xsd"/>',
        '</xs:schema>',
      ].join('\n'),
      preload: [
        { fileName: `${COLLECT}idml3.xsd`, contents: read('idml3.xsd') },
        { fileName: `${COLLECT}xml.xsd`, contents: read('xml.xsd') },
        { fileName: 'idml3-ui.xsd', contents: read('idml3-ui.xsd') },
      ],
    };
  }
  return files;
}

/** The survey's errors against Collect's schemas, the known gaps left out: none for a survey Collect writes */
export async function xsdErrors(survey: Uint8Array): Promise<XsdError[]> {
  const { main, preload } = schemaFiles();
  const result = await validateXML({
    xml: { fileName: 'survey.idm.xml', contents: Buffer.from(survey).toString('utf8') },
    schema: [{ fileName: 'collect.xsd', contents: main }],
    preload,
  });
  return result.errors
    .map((e) => ({ line: e.loc?.lineNumber ?? null, message: e.message.replace(/^Schemas validity error : /, '').trim() }))
    .filter((e) => !KNOWN_GAPS.some((gap) => gap.test(e.message)));
}

/** The errors `after` has that `before` had not (by their words: a change moves the lines of the errors it leaves) */
export function newXsdErrors(before: readonly XsdError[], after: readonly XsdError[]): XsdError[] {
  const left = new Map<string, number>();
  for (const e of before) left.set(e.message, (left.get(e.message) ?? 0) + 1);
  return after.filter((e) => {
    const n = left.get(e.message) ?? 0;
    if (n === 0) return true;
    left.set(e.message, n - 1);
    return false;
  });
}
