# The designer's preview shows the real form — design

Date: 4 December 2026. Branch `ce-2026-GEW`. **Status: agreed; nothing built.**

## What is asked

"Preview the form" in the dashboard's survey designer looks nothing like the form interpreters fill in Collect Earth.
It should be the same.

## Why they differ today

They are two programs.

- **The real form** is Collect Earth's own web form (`collect-earth/collect-earth-app/src/main/frontend/src/form`:
  `FormApp.tsx`, `fields.tsx`, `store.ts`, `model.ts`, `formTheme.ts`, about 4,000 lines). It is drawn from a model the
  Java side builds from the survey (`/surveyForm`, `SurveyFormModelBuilder.java`, 649 lines), and after each answer
  the Java side says what is relevant, required, wrong or calculated (`placemark-info-expanded`,
  `save-data-expanded`).
- **The preview** (`collect-earth-cloud/web/src/project/SurveyPreview.tsx`, about 300 lines) draws the survey design
  with its own layout and controls, and evaluates conditions itself (`surveyPreviewView.ts`).

## Decision

The preview draws with the real form's code. A look-alike would drift with every change of either side.

## How

1. **One form, shared.** The form's drawing code moves to the folder the two web apps already share
   (`collect-earth-cloud/web/src/shared`, imported by Collect Earth's frontend as `@shared`; it lives there because
   the dashboard's Docker build sees only `collect-earth-cloud`). What the form needs from its surroundings is handed
   to it rather than imported: where it loads and saves (the "form server"), its texts, the cloud save status,
   the error page. Collect Earth passes its own, as today; nothing changes for interpreters.
2. **The form's model in TypeScript.** The dashboard gets a builder that turns a survey design into the same model
   `SurveyFormModelBuilder.java` makes. A Java test writes the model of a few test surveys to files; a TypeScript
   test builds the model of the same surveys and compares. Neither side can change alone without a test failing.
3. **A form server in the browser.** In the preview, the form's loads and saves are answered by the dashboard with
   the evaluation it already has (`surveyPreviewView.ts`): what is shown, required, broken, and the column totals.
   Nothing is saved anywhere.
4. **The preview** becomes the shared form in a dialog, with the language switch and the pencil that opens an
   attribute in the designer (an optional extra the desktop does not use). `SurveyPreview.tsx`'s own drawing goes.

## What stays different, and is said in the preview

- **Advanced expressions.** The browser cannot run Collect's expression engine. Conditions, checks and formulas made
  with the designer's builder behave as in Collect Earth; a hand-written advanced one is not evaluated, and the
  preview says which attributes that concerns. *(Changed on 9 Dec, below: they are evaluated now, as Collect does.)*
- **No plot.** There is no imagery, no plot file values and no earlier period: values from the plot file show as
  empty or as examples.

## Stages

1. Move the form to the shared folder with its surroundings handed in. Gate: every existing test of the desktop's
   frontend passes unchanged in meaning, its type check and its Maven build pass, and the form in a running Collect
   Earth looks and behaves as before.
2. The model builder in TypeScript and the two tests that tie it to the Java one.
3. The form server in the browser and the new preview. Gate: for the test surveys, the preview and Collect Earth's
   form show the same cards, attributes, controls and texts.

No desktop release is made for this by itself; the dashboard can be deployed after stage 3.

## Risks

- The form is Collect Earth's most critical screen and 2.0.1 was just released. Stage 1 changes where its code lives
  and how it gets its surroundings, not what it does; the gate above is there for that.
- Files of the shared folder are compiled by two builds with two `node_modules`. React and MUI must resolve to each
  app's own copy (one React per page), and both apps must stay on compatible versions (today React 19.3.1 in both,
  MUI 9.6.0 and 9.5.0).

## The record settled as Collect settles it (9 Dec)

A survey whose logic is written by hand could not be tried in the preview: in the Multipurpose template's Change entity
(rows the person collecting adds) the land use and subdivision of the recent year stayed empty, and "From LU
subdivision", a sub-list under a calculated land use, never had anything to offer. The preview now evaluates Collect's
expressions and settles the record as Collect does after each answer.

- **`src/survey/evaluate.ts`**: Collect's expressions evaluated on the answers, with the parser of the survey check
  (`expression.ts`) and Collect's own rules, read from collect-core's sources
  (`org.openforis.idm.model.expression.internal`): a name is the answered attributes of that name (`NodePropertyHandler`);
  a comparison holds when any node of a side matches and is false, `!=` too, when a side has no value; two texts
  compare as texts, anything with a number as numbers (`ModelRelationalExpression`); under `and`, `or` and `not()` a
  path is "there is such a node", a yes/no attribute its answer (`ModelLocationPath`); in arithmetic nothing is 0;
  `$this`, `$context`, `parent()`, predicates by position or condition, JXPath's core functions and Collect's
  `idm:position`, `idm:blank`, `idm:contains`, `math:`... What it does not know (lookups in the server's tables,
  sampling point data, dates, geometry) throws, and `canEvaluate` says so beforehand: those stay "not tried", named in
  the preview's note. None of the three templates has any.
- **`web/src/project/previewRecord.ts`**, in place of the form server's own bookkeeping, follows
  `RecordDependentsUpdater` with Collect Earth's settings: what is not relevant loses its value; a calculated attribute
  takes its first formula that holds, each time; Collect looks again only at what depends on what changed (from one
  attribute to the next), so an asked attribute left empty takes its default when its row is new or something it depends
  on changed, and keeps it; a sub-list answer goes when its parent changes, or is empty and looked at again; a save's
  answers are applied one after the other, parents first. The server answers with every attribute of the record, the
  hidden ones too, as Collect Earth does: the form reads a sub-list's calculated parent from them.
- **The design** keeps what that needs: a condition the builder reads carries the expression as written (`written`:
  rows cannot say what "is not" gives on no answer, false in Collect), and an asked attribute its defaults (`defaults`).
- **Held to the real Collect Earth.** `designer/form-answers/multipurpose.json` is what Collect Earth 2.0 answered, step
  by step, to a scenario on the Multipurpose template (29 steps: changes added, answered, switched between kinds, taken
  off, the plot's land use changed under them), recorded by `scripts/record-form-answers.mts` from a running Collect
  Earth; `previewRecord.test.ts` replays it on the preview and compares every attribute's value, and for the form's
  fields whether they are shown and in error. The IPCC template was compared the same way by hand (its 105 calculated
  values, 2,000 values a run). One answer differs and is named in the test: a default that reads a value which stops
  being relevant in the same step gets it or not by the order Collect happens to visit the attributes in (hash sets);
  the preview reads the settled values.
