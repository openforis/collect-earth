# Collect's survey schemas

The XML Schemas a Collect survey (IDML 3) is checked against, copied unchanged from
`openforis/collect`, branch `master` (commit `4ac9a6ec78c5`, 8 December 2026),
`collect-core/src/main/resources/`:

- `idml3.xsd`: the survey (`http://www.openforis.org/idml/3.0`);
- `idml3-ui.xsd`: Collect's form options (`http://www.openforis.org/collect/3.0/ui`), which imports `idml3.xsd`
  by its GitHub address;
- `xml.xsd`: `xml:lang`, which `idml3.xsd` imports beside itself.

`src/survey/xsd.ts` serves the imports from these files (no network), and checks every survey the designer saves
against both: a save that brings a new error is refused, as one the survey check refuses.

Collect's own templates, as Collect writes them, differ from these schemas in three ways, which are not counted
(`KNOWN_GAPS` in `src/survey/xsd.ts`):

1. `<survey>` has the attributes `created` and `modified`;
2. `<survey>` has attributes of other namespaces (`collect:target`, `collect:collectVersion`,
   `collectearth:plotarea`...), which `idml3.xsd` does not allow on it (it does on attributes and entities);
3. `<referenceDataSchema>` (Collect's lookup tables), which `idml3.xsd` does not have.

To update: copy the three files again from Collect, and run `npx vitest run test/surveyXsd.test.ts`.
