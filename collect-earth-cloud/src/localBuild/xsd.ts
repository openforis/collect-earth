// Local mode's stand-in for src/survey/xsd.ts (scripts/build-local.mjs): the WebAssembly xmllint and Collect's
// schemas are not in the bundle. The designer does not save surveys in local mode, so nothing is checked there.
import type { XsdError } from '../survey/xsd.js';

export type { XsdError };
export const KNOWN_GAPS: readonly RegExp[] = [];

export async function xsdErrors(): Promise<XsdError[]> {
  return [];
}

export function newXsdErrors(): XsdError[] {
  return [];
}
