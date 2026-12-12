// A record's XML that declares a DOCTYPE. Collect Earth and Collect read records with a parser that resolves what a
// DOCTYPE declares, external entities included (fetching any address, putting a file of the computer in an answer), and
// no record they write has one. The server takes none in (a sync, a correction, a backup) and hands none on (a record
// to correct, a backup), whatever it stored before it checked.

/** The XML declares a DOCTYPE (a record arrives as characters, in a JSON string: no encoding hides it) */
export function declaresDoctype(xml: string): boolean {
  return /<!DOCTYPE/i.test(xml);
}
