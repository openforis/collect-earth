# A survey designer in the dashboard

Date: 18 November 2026. Branch `ce-2026-GEW`. **A plan: nothing here is built yet.**

## Goal

Today a Collect Earth survey is made in Open Foris Collect's Survey Designer, a separate program,
and uploaded to the dashboard as a project file (`.cep`). The coordinator should be able to make
and change the survey in the dashboard itself, with a designer much simpler than Collect's,
because Collect Earth uses a small part of what Collect's designer offers.

The upper limit of what the designer must handle is set by the owner: the most complex Collect
Earth surveys are roughly Collect's own templates (basic, multipurpose, IPCC).

This plan records what was found, what to keep, what to drop, and the stages proposed. The
decisions the owner still has to take are at the end.

## What was studied

1. Collect's Survey Designer, from its source (`openforis/collect`, 4.0.112-SNAPSHOT).
2. The three Collect Earth templates Collect ships
   (`collect-server/src/main/resources/org/openforis/collect/designer/templates/`), measured
   with a script.
3. What this repository already does with surveys: the cloud server, the dashboard and the
   desktop's generated form.

## 1. What Collect's designer is

A general tool for field inventories of any shape. It is about 21,000 lines of Java and 7,300
lines of screens, on a survey model of another 17,000 lines.

| Area of Collect's designer | What it offers | Do Collect Earth surveys use it? |
| --- | --- | --- |
| Survey info | Name, title and description per language, languages, target | Yes |
| Spatial reference systems | A list of them, custom WKT | One, fixed |
| Units and precisions | Units with conversions, decimals per unit | No |
| Versions | Each question and list item valid from/until a version | No |
| Code lists | Flat or with named levels, import and export, images, "specify" items | Yes: flat, or two levels |
| Species lists | Taxonomies with import | No |
| Sampling point data | Import of sampling designs | No (one fixed lookup list) |
| Schema tree | Entities nested to any depth, single, multiple, virtual | One plot, at most two tables under it |
| Attribute types | Boolean, code, coordinate, date, time, number, range, taxon, text, file | Six of the ten (below) |
| Per-question options | About 40: keys, counts, layout columns and widths, eight kinds of label, phases... | About ten |
| Checks | Comparison, custom expression, pattern, uniqueness, distance | Comparison and custom |
| Expressions | An XPath-like language with five function libraries | Simple comparisons; one formula block |
| Lifecycle | Draft and published copies, publish with compatibility checks, clone | A project is a draft, then active |
| Export | Project file with a generated balloon, a KML template, an analysis cube, test plots, 57 assets | See section 3 |

**Collect's designer already narrows itself for Collect Earth.** When the survey's target is
Collect Earth it hides the species, sampling, versions, units and SRS screens, offers only six
attribute types, allows entities only directly under the plot, hides nearly every layout option,
and calls relevance "Visible in UI". Our designer continues in that direction.

**The rules a Collect Earth survey must meet** (`CollectEarthSurveyValidator`, `SurveyValidator`),
which the designer has to enforce because the desktop checks them when it opens the project:

- The root entity is named `plot` and holds `id` (text), `operator` (text), `location`
  (coordinate), `plot_file` (text), `actively_saved` (yes/no) and `actively_saved_on` (date).
- One to three key attributes.
- Entities only directly under the plot.
- Names are lower case letters, digits and `_`, start with a letter, and do not end in `_` or
  `_<digits>`. A name with its entity's name is at most 63 characters.
- No empty entity. A code question's list and level exist.
- Every expression parses and none refers to itself in a circle.
- Against a survey already in use: a question's type, its parent and multiple-to-single may not
  change, and an item of a list that gives a table its rows may not be removed.

## 2. What Collect Earth surveys use (measured)

| | Basic | Multipurpose | IPCC |
| --- | --- | --- | --- |
| Questions the interpreter sees | 13 | 54 | 41 |
| Hidden fields (internal, from the plot file, calculated) | 5 | 14 | 107 |
| Tables or repeated blocks | 0 | 2 | 2 |
| Pages (tabs) | 2 | 5 | 8 |
| Answer lists | 5 | 25 | 16 |
| Answer lists with two levels | 0 | 1 | 3 |
| "Show when" conditions | 3 | 30 | 26 |
| Validation rules | 2 | 4 | 15 |
| Calculated fields | 3 | 13 | 108 |
| Formulas and default values | 17 | 60 | 563 |
| Languages | 4 | 4 | 4 |

- **Question types:** choice, yes/no, number, text, date, and the plot's own coordinate. Time,
  range, species and file are never used.
- **Structure:** one plot. Under it at most two entities, always "one row per item of a list"
  (`collect:enumerate`), shown as a table or as a block of questions repeated per item. Nothing
  is nested deeper.
- **Pages:** one flat set of tabs. Some tabs are hidden ones for internal, plot-file and
  calculated fields.
- **Answer lists:** mostly flat, up to 65 items, typically 5 to 13. Items have a code, a label
  and sometimes a description. No images, no "specify" items.
- **Conditions:** every "show when" is a comparison of a question with an answer
  (`land_use_category = 'F'`), a yes/no question (`presence_trees`), or a few of those joined by
  `and`/`or`. Two use `starts-with`.
- **Validation rules:** a number between two bounds, a comparison with another question, and the
  sum of a table's column (`sum(parent()/land_cover/percentage) >= 80`).
- **Calculated fields:** the IPCC template's 563 formulas build the land-use time series. They
  are a generated block, not something a person writes question by question.
- **Never used:** units, versions, species, more than one spatial reference system, pattern,
  uniqueness and distance checks, layout columns and widths.
- **The same in all three:** `id`, `location`, `operator`, `plot_file`, `actively_saved`,
  `actively_saved_on`, and the plot-file values `elevation`, `slope`, `aspect` with
  `calculated_elevation_range`.

## 3. What this repository already has

- **Readers.** The server reads the survey three ways: `surveyInfo` (keys, lists),
  `surveyOutline` (one entry per question, for quality, training and the AI) and `analysisModel`
  (tables, columns, lists with levels, labels in every language). None reads tabs, checks,
  formulas or the content of an expression.
- **A writer.** The import from Collect Earth Online writes a whole survey (`src/ceo/idml.ts`,
  `writeIdml`) from a small model: choice, number and text questions, one language, flat lists,
  three kinds of check, one table. `madeProjectFile` wraps any survey text into a project file,
  and `acceptCep` is the one path every project file goes through.
- **Exact edits.** `addRound`, `addNote` and `addPeriodStatus` insert an attribute into an
  existing survey by editing its text in place, keeping every other byte.
- **A proven test pattern.** The surveys `writeIdml` produces are read in the desktop's tests by
  Collect's own parser, validator and expression validator, and turned into the form
  (`CeoSurveyIdmlTest`). The designer's output can be checked the same way.
- **The form is generated.** Since Collect Earth 2.0 the desktop builds the data entry form from
  the survey when the project opens (`SurveyFormModelBuilder`). The balloon HTML, the KML
  template and the analysis cube of a project file are no longer read by the desktop. The
  cloud still expects the balloon and template stubs when it adds the round and the note.
- **Rules run in Java.** Show-when, required, checks and calculated values are evaluated by
  Collect inside the desktop at every save. The Node server has no expression engine.
- **The dashboard.** Setup › Survey form is today the project file upload; no screen shows the
  questions. The Projects page already has a disabled "Design the survey here: Coming soon"
  entry.
- **A gap.** Collect Earth downloads the project file only when a person joins, or opens the
  project from their list of projects. Plot layout and imagery changes reach running desktops
  (every two minutes), a changed survey does not.

## Principles

1. **The survey stays Collect's file.** The designer edits the same `placemark.idm.xml` inside
   the project file. Everything that reads surveys today keeps working: the desktop, backups,
   the analysis, the IPCC package, Collect itself. A survey made in Collect's designer opens in
   ours, and the other way round.
2. **Nothing is lost.** The designer changes what it understands and carries everything else
   through untouched: a formula, an option it has no control for, an attribute type it does not
   offer. Opening and saving a survey without a change gives the same survey.
3. **A form builder, not a schema editor.** The words are pages, questions, answer lists,
   tables, "show when" and rules. Nobody sees entities, attributes, annotations or XPath unless
   they open the advanced part.
4. **The fixed fields are not the coordinator's concern.** The designer adds and protects the
   six required fields and the ones the server adds (`round`, the note, the period status).
5. **One path in.** A save goes through `acceptCep`, like an upload: the same checks, the same
   round, the same removal of keys and passwords.
6. **Collect's designer stays possible.** Uploading a project file made elsewhere keeps working.

## The designer

### Where

- **Setup › Survey form** shows the survey: its pages and questions, as the interpreter meets
  them. "Edit" opens the designer. "Upload a project file" stays, below.
- **Projects › New project › "Design the survey here"** starts a project from a template or a
  blank survey.

### What a coordinator works with

| In the designer | In Collect's file | Notes |
| --- | --- | --- |
| Page | Tab | Add, rename, reorder, delete when empty |
| Question | Attribute | Types below; move within and between pages |
| Answer list | Code list | Items: code, label, help text; reorder; used by several questions |
| Sub-list | Second level of a list | "Land use, then its subdivisions": the second question shows the items of the first's answer |
| Table | Enumerated entity, table layout | One row per item of an answer list; the columns are questions |
| Repeated block | Enumerated entity, form layout | The same questions asked for each item of a list |
| Show when | `relevant` | Built by picking, below |
| Required | `required` | "Always" or "When it is shown" |
| Rule | Check | A message in each language, error or warning |
| Information from the plot file | `collectearth:fromcsv` | A column of the plot file kept in the record; optionally shown to the interpreter |
| Calculated value | `calculated` with its formulas | Advanced; see below |

**Question types offered:** one answer from a list, several answers from a list, yes/no, whole
number, decimal number, short text, long text, date. A choice is shown as buttons, or as a
searchable list when the coordinator asks for one, as the form does today.

**Not offered, but kept and shown when a survey has them:** time, range, coordinate (other than
the plot's), species, file, entities that are not "one per item of a list", units, versions.

### Show when

A condition is built from rows, joined by "all of" or "any of":

- *question* **is** / **is not** *answer* (choice);
- *question* **is yes** / **is no** (yes/no);
- *question* **is answered** / **is not answered**;
- *question* **is less than / at most / at least / more than** *number*.

This covers every condition of the three templates but the two `starts-with`. A condition the
builder cannot show is displayed as text under "Advanced condition" and kept as it is.

### Rules

- A number **between** two values, **at least**, **at most**.
- A question **compared with another** (the year of change after the base year).
- In a table: **the column adds up to** at least, at most or exactly a number. The form already
  shows that total under the column.
- Anything else: kept, shown as text.

### Calculated values

A calculated value is a hidden field the form fills by itself from other answers, never asked to
the interpreter: the IPCC template has 105 of them, with 561 formulas between them (563 default
values in all), which build the land-use time series from the land use, its subdivision and the
year of change: `ipcc_2000_subdivision`, for one, has 11 formulas, each a value *if* a condition
such as `land_use_category_has_changed and land_use_subcategory_year_of_change > 2000`. The IPCC
package and the analysis read these fields.

They stay in a collapsed "Calculated values (advanced)" list, with their names, their formulas
as text, and the questions they depend on. **At first a formula is shown, not edited**: the
coordinator can keep or delete the calculated value, rename its label, and it keeps working, but
cannot type a new formula. A formula with one wrong character makes the whole survey fail to
open in Collect Earth, and the server cannot check one yet: Collect's checker is Java. Editing a
formula as text comes with a check of its syntax (stage 7, see "Expressions"). The questions a
formula uses are known, so deleting or renaming one of them warns that the formula would break.

### Languages

One language is edited at a time, with a switch at the top and a count of what is not translated
yet. Adding a language adds it to the survey. Labels can go out and come back as a spreadsheet
(Collect's designer has this, and translators need it).

### Preview

1. **In the designer:** the page as the form will show it, with each condition written under
   its question ("shown when Land use is Forest"). Conditions made with the builder also work
   live, since the builder's small grammar can be evaluated in the browser.
2. **In Collect Earth:** a draft project already takes training answers. The coordinator opens
   the draft in Collect Earth, makes a training set of a few plots, and tries the real form.
   Nothing new is needed for this but saying so in the designer.
3. **Later, if wanted:** the desktop's own form shown in the dashboard. It needs the form's
   files shared between the two apps and its model builder written again in TypeScript, and it
   would still not run formulas or advanced conditions.

### Changing a survey that is in use

A draft project is edited freely. Once the project has records, **every change is allowed**
(decided 18 Nov), and the designer says before saving, in plain words and with numbers, what it
does to the plots already collected:

| Change | What the coordinator is told before saving |
| --- | --- |
| Labels, help texts, translations, messages | Nothing: the answers are untouched |
| A new page, question, list item, rule or condition | The plots already done do not have the new answer; they are not reopened by themselves |
| Reordering pages, questions, list items | Nothing |
| Making a question required, or a rule stricter | How many plots already collected break it, and that they are flagged when reopened |
| A new "show when" | How many plots have an answer that would now be hidden; the answers stay in the records |
| Deleting a question | How many plots answered it; their answers no longer appear in the form, the exports or the analysis, and Collect Earth drops them from a plot the next time it is saved (Collect reads a record by its questions' ids and skips the ones the survey no longer has): download the data first to keep them |
| Deleting a list item | How many plots chose it, the same way |
| Changing a list item's code | How many plots chose it; their answers keep the old code, which then matches no item |
| Renaming a question's internal name | How many plots answered it; to Collect those answers belong to a question that no longer exists, so they disappear from the form and the exports |
| Changing a question's type, its list, or the table it is in | The same, as Collect cannot read the old answers as the new type |
| Changing the keys | The strongest warning: every plot's record is identified by its keys |

The warnings for the last five are shown in a dialog the coordinator confirms, with the count of
plots affected and a download of the answers concerned (CSV) before the change.
Collect's designer refuses these changes on a published survey; here they are the coordinator's
choice, made knowingly.

Each save keeps the previous survey, so a change can be undone, and the Activity tab says who
changed what.

**Collect Earth must take the new survey.** This is new work on the desktop: during the cloud
sync it asks whether the project file changed and, when it did, downloads it and loads it again
(as it does today for the plot layout), with a notice. Until that exists, a changed survey
reaches only the people who join after it, or who open the project again from their list.

## How it is built

### The model

- The server parses the survey into an ordered tree (the parser it already uses) and keeps the
  tree whole. A **designer model** is read from it: pages, questions, lists, tables, conditions,
  rules, each with the id of its node.
- An edit is an operation on the tree ("rename this label", "add a question after that one").
  The tree is then written back. What the designer model does not describe is never touched.
- The types the dashboard and the server exchange go in `src/wire/survey.ts`.
- This replaces the narrow model of the Collect Earth Online import in time: `writeIdml` becomes
  "build a designer model, write it".

### Routes (coordinators)

- `GET /v1/projects/:pid/survey/design`: the designer model, its warnings, and what may be
  changed now.
- `POST /v1/projects/:pid/survey/design`: a list of operations with the version they apply to;
  answers the new model, or what was refused and why. 409 when someone else saved meanwhile.
- `GET /v1/projects/:pid/survey/versions`, and a restore.
- `POST /v1/projects` with a template, for "Design the survey here".

Each gets its cross-project 404 case in `test/isolation.test.ts`. In the local mode (the
dashboard inside Collect Earth) the designer is off at first.

### Expressions

- The builder writes expressions itself, so they are right by construction: the questions exist
  and the values are items of their lists.
- For expressions kept as they are, the server only needs to **read** them enough to know which
  questions they name, so that deleting or renaming is refused or carried through. A small
  reader of the subset the templates use is enough for that.
- Free-text editing of formulas needs a true syntax check, because a survey with a broken
  expression does not open in Collect Earth. Collect's parser is Java. So formulas stay
  read-only until that check exists: a parser of Collect's expression language in TypeScript
  (parsing only, not evaluating).

### The project file

The designer writes what Collect Earth 2.0 reads: the survey, `project_definition.properties`,
and the two small stubs the server's own steps expect. The plot layout, the imagery windows, the
plot files and the areas are already set on the dashboard.

**Dropped from Collect's export:** the balloon generator (1,650 lines and 57 assets), the
analysis cube, the KML template's content, the test plots.

**Consequence:** a project file made by the designer is for Collect Earth 2.0 and later. An
older Collect Earth needs the balloon, which only Collect's designer makes. Cloud projects need
2.0 anyway.

### Templates

The three templates are copied from Collect (both are MIT, Open Foris). "Blank" is the six
fixed fields, the plot-file values and one empty page. The multipurpose and IPCC templates name
years (a list of 26 or 27 years, "LU 2026"): a later step asks the first and last year and fills
them in.

## Checking the survey, and help with rules (proposed 18 Nov)

### Where things stand

Today the only full check of an edited survey is in the desktop's tests: `DesignedSurveyIdmlTest` reads the
trial surveys with Collect's parser and IDML schema, runs Collect's `SurveyValidator` with Collect Earth's rules and
`ExpressionValidator`, and builds the web form. That proves the approach on fixtures. It does not check what a
coordinator saves. `src/survey/edit.ts` guards names, duplicate questions and codes, and refuses to delete a question
something uses, but a condition handed to `setShownWhen` or `setRequired` is written as given, unchecked. A project
file made in Collect's designer is not checked either: Collect's designer did that before export.

A survey that Collect cannot read, or with one broken expression, does not open in Collect Earth, for everyone who
receives it. So **no survey is saved unless it passes the checks below**.

### Three layers

1. **Right by construction.** The coordinator never types an expression for what the builder can say. Conditions and
   rules are kept as structured rows (question, test, value; a range; another question; a column total; a text
   pattern) and the server writes the expression from them. The rows are checked before anything is written: the
   question exists and is in reach (the plot, or the same table); the test suits its type (no "less than" on a
   choice); a code is an item of the question's list; a range has min ≤ max; a rule does not depend on itself; a
   "show when" names no question shown later that depends on it in turn.
2. **A survey check on every save, on the server.** `src/survey/check.ts` refuses the save, naming each problem in
   plain words:
   - Collect Earth's survey rules (`CollectEarthSurveyValidator`): root entity `plot`; the six fields and their types;
     entities only directly under the plot; names `[a-z][a-z0-9_]*`, not ending in `_` and digits, at most 63
     characters with their ancestors' names, unique within their entity; 1 to 3 keys; every list named exists, codes
     unique in a list; every page a question names exists.
   - **Every expression of the survey**, the kept formulas included: a parser of Collect's expression language
     (XPath 1.0 with Collect's functions: `idm:`, `math:`, `geo:`, `$this`, `parent()`), parsing only, not
     evaluating. Each path is resolved against the schema, each function is one Collect knows with the right number
     of arguments, and a condition gives a yes/no. This brings stage 7's parser forward: it is also what makes
     renaming or deleting a question safe when 561 formulas name questions.
   - **Agreement with Collect, tested:** a corpus of expressions (every one of the three templates and the fixtures,
     about 700, plus a set broken on purpose: unknown names, wrong arity, unbalanced brackets, a code compared as a
     number) is run through Collect's `ExpressionValidator` in a desktop test, which writes its verdicts to a fixture;
     the server's checker must give the same verdict on each. A disagreement fails the build.
   - Uploaded project files are checked the same way, but only warned about, not refused (they worked in Collect).
3. **Collect itself, where it is at hand.** The desktop tests keep running Collect's validator on the designer's
   output (`DesignedSurveyIdmlTest`). In the dashboard inside Collect Earth (local mode), the save can also ask the
   running Collect Earth to validate with Collect's own code, which is exact.

### Help with writing rules

- **The builder offers the rules Collect Earth surveys need**, beyond the ranges of "Rules": a year or date not after
  today; a question compared with another (the year of change after the base year); a table column adding up to
  a number (land cover points); a consistency between two answers ("if land use is Forest, tree cover is at least 10%");
  a text's length or pattern (a plot code like `AB-123`). Error or warning; the message in each of the survey's
  languages.
- **Each rule in plain words** as it is built (the same words as stage 1): "The answer must be after the answer to
  Base year, when Land use changed is yes".
- **Tried on the data already collected.** Before saving, the server runs the draft rule over the project's records
  and says "This rule would flag 37 of the 1,240 plots collected", with the list. A rule that flags half the plots is
  probably wrong, or a finding. This needs an evaluator for the builder's rules only (not for free expressions), the
  same one stage 6 needs for the preview.
- **Try a value:** type sample answers and see which rules pass.

### Gemini's part

The AI assistant already proposes analysis views this way (`src/ai/analysisViews.ts`): it gets the survey's
structure, answers JSON in a schema, and the server keeps only what it checks. The rules follow the same pattern.

- **"Describe the rule"**: the coordinator writes "the year of change must be after 2000 and not in the future".
  Gemini answers a rule in the builder's own structure (a JSON schema listing only this survey's questions and codes),
  never an expression. The server checks it like any rule (layer 1), shows it in words with its effect on the data
  already collected, and the coordinator accepts, edits or drops it. When the request cannot be said with the
  builder, Gemini says so instead of guessing.
- **"Suggest rules"**: Gemini reads the survey and proposes the rules it lacks: percentages that should add to 100,
  years outside the survey's list, required questions that are only required sometimes, answers that contradict each
  other. Each comes with its count of plots it would flag.
- **Translate a rule's message** into the survey's other languages.
- **Explain an advanced condition or formula** in plain words (read-only), for the IPCC calculations.

What Gemini receives: the survey's structure only (names, labels, types, list items, existing rules), as data, never
as instructions. No answers, no plot locations, no people. The counts of plots flagged are computed by the server.
It follows the server's AI switch (`aiAvailable`): without Gemini, everything above works but these four buttons.

## What is dropped, and why

| Dropped | Why |
| --- | --- |
| Species lists, sampling point data, units, versions, several SRS | No Collect Earth template uses them |
| Time, range, file, species questions; free multiple entities; nesting | Not used; kept if a survey has them |
| Layout columns, widths, label kinds, phases | Not used; the form lays itself out |
| Pattern, uniqueness and distance checks | Not used |
| Draft and published copies of a survey | The project's own draft and active states do this |
| Balloon, cube, KML content, test plots | Collect Earth 2.0 does not read them |
| A general formula editor | 563 formulas travel with the IPCC template; nobody types them |

## Stages

Each stage is useful by itself and can stop there.

| Stage | What the coordinator gets | Main work |
| --- | --- | --- |
| 0. Trial | Nothing visible | The tree model reads and writes the three templates, the demo survey and real project files with no loss; checked by Collect's own parser and validator in the desktop's tests. Go or no-go for the approach |
| 1. See | Setup › Survey form shows pages, questions, lists, tables, conditions in plain words | The designer model, read-only |
| 2. Words | Edit labels, help texts, list item labels; translations; add a language | The first operations; versions and undo; the rules for a survey in use; the survey check (Collect Earth's rules) on every save |
| 3. Questions | Add, move and delete pages, questions and answer lists; required; plot-file columns | Names made from labels; Collect's survey rules |
| 3b. Expressions | Nothing visible: every expression of a survey checked on save and on upload | The parser of Collect's expressions, agreeing with Collect's on a corpus of about 700 |
| 4. Logic | Show when, rules, sub-lists, tables and repeated blocks; rules in words, tried on the data collected | The condition builder and its small reader; the evaluator of builder rules |
| 4b. Help | "Describe the rule", "Suggest rules", messages translated, advanced conditions explained | Gemini, answering in the builder's structure |
| 5. New | "Design the survey here": blank or a template; years for multipurpose and IPCC | Templates in the repository |
| 6. In use | Collect Earth takes a changed survey by itself; preview that reacts | Desktop work; the browser evaluation of builder conditions |
| 7. Later | Formulas as text (checked by 3b's parser), labels as a spreadsheet, the desktop's form as preview | |

Stage 0 is small and decides the rest. Stages 1 and 2 already answer the most common need:
seeing what the survey asks and fixing its wording without another program.

## Tests

- **Round trip:** every fixture survey read and written with no change gives the same tree;
  the written file is read by Collect's parser in the desktop's tests (the `CeoSurveyIdmlTest`
  pattern), passes its validator and its expression validator, and becomes the web form.
- **Operations:** each one on a small survey, with the expected file.
- **Rules of a Collect Earth survey:** one test per rule of section 1.
- **A survey in use:** each row of the table above.
- **Isolation** and the PostgreSQL smoke for the new store methods.

## Risks

| Risk | What it would mean | What is done about it |
| --- | --- | --- |
| The tree does not write back exactly what it read | A survey silently changed | Stage 0, on real project files, before anything else |
| An expression the designer wrote is wrong | The project does not open in Collect Earth | Only the builder writes expressions; Collect's validator runs on every fixture in the tests |
| A change breaks records already collected | Answers no longer match the survey | The table of allowed changes; versions; the count of affected plots shown before deleting |
| People keep an old survey | Two people answer different forms | Stage 6; until then the designer says who the change reaches (new joiners, and people who open the project again) |
| The simple designer cannot show a real survey | A coordinator cannot edit it | Everything unknown is kept and shown as text; the upload path stays |

## Decisions (18 November 2026)

1. **Collect Earth 2.0 and later only** for surveys made by the designer: yes.
2. **Formulas:** shown, not edited, at first (see "Calculated values"); from stage 7 edited as text, each checked as
   Collect checks it before it is saved.
3. **Changes to a survey in use:** all allowed, with warnings that say how the data already
   collected is affected (the table above).
4. **Preview:** in the designer and in Collect Earth through a draft project first.
5. **Time questions:** later.
6. **Stages 0 and 1** go ahead.
7. **How surveys are checked** (18 Nov): on the server, in TypeScript ("Checking the survey", layer 2), held to
   Collect's own verdicts by the corpus test. No Java service next to the cloud server: Collect is not in the cloud
   code, and its exact check stays in the desktop's tests (and is at hand in local mode).

## Progress

**Stage 0, done (18 Nov).** `collect-earth-cloud/src/survey/xmlTree.ts` reads a survey into a
tree that keeps every byte; `edit.ts` makes the designer's changes on it (labels, help texts, new
questions and lists, list items, show when, required, number ranges, moves, deleting a question
nothing uses). Read and written without a change, the three templates, the demo project's
survey, the desktop's test survey and the 14 CEO imports come back byte for byte. A change
touches only its own lines: an attribute changes inside the start tag as it was laid out (the
multipurpose template puts its root's attributes on lines of their own), new elements take
their siblings' indentation (tabs or spaces) and line breaks, and Collect's element order. The
templates with the trial changes (`collect-earth-app/src/test/resources/designer/`) pass, in
`DesignedSurveyIdmlTest`, Collect's IDML schema, Collect's `SurveyValidator` with the rules of
`CollectEarthSurveyValidator` (managers mocked), and become the web form; the test reports a
wrong condition, a name ending in `_2` and a missing `plot_file` when they are planted. Go.

**Stage 1, done (18 Nov).** `src/survey/design.ts` reads the designer model (`src/wire/survey.ts`)
and `condition.ts` the conditions as rows. On the three templates every condition reads as rows
but the two `starts-with`, one nested group (IPCC) and the rules' conditions that look into a
table's rows; they show as written. `GET /v1/projects/:pid/survey/design` (coordinators) serves
it, and Setup › Survey form shows it above the project file: the survey's pages, folding, with
each question's type, help text, answers, when it is shown, when required and its rules in
words; a switch between the survey's languages with the count of texts not translated; folded
cards for the plot file's values, the calculated values (formulas as text, and what they use),
the hidden fields and the answer lists.

Measured on the way: the IPCC template's formulas are 561, over 105 calculated values (up to 11
each), not 563 in one.

**Stage 3b, done (18 Nov), the expression check brought forward.** `src/survey/expression.ts` parses Collect's
expressions as JXPath does (XPath 1.0, after `parent()` becomes the step `__parent`), with Collect's function
libraries and their numbers of arguments; `check.ts` resolves every path they name as Collect does, and checks
Collect Earth's survey rules (the six fields, keys, names, lists, codes, tables in tables). The corpus is every
expression of the three templates and the 14 CEO imports, and 85 written cases, broken and not: 1,749 in all,
`collect-earth-app/src/test/resources/designer/expressions.json`. The desktop's `ExpressionVerdictsTest` keeps
Collect's verdict on each (`expression-verdicts.json`, 30 refusals); `test/expressionCheck.test.ts` requires the
server's to be the same. They are, but in three cases where the server is knowingly stricter, as the form then fails:
a core function with the wrong number of arguments (`concat()`), a variable other than `$this` and `$context`, an
unknown function inside a table's brackets (Collect does not look there). `requiredIf` is checked too, which Collect's
SurveyValidator skips. The edits refuse a condition that fails (`setShownWhen`, `setRequired`), and
`SurveyEdit.problems()` checks the whole survey before a save. Setup › Survey form shows the problems of an uploaded
project file as a warning, in the five languages (the server sends codes, `SurveyCheckCode`); uploads are not refused.

**Stage 2, done (18 Nov), the words.** Setup › Survey form has "Edit the words": every text people read becomes a field
in the language chosen (the survey's first language's text under it when another): the title, the pages' names, the
questions' and tables' labels and help, the rules' messages, the lists' names and their answers. A language is added
there (common ones offered by name, any code accepted). A bar counts the changes not saved, says who they reach (the
people who have the project file keep theirs until they open the project again from their list; those who join get
it) and saves them in one `POST /survey/design` with the revision they were made on (409 when someone saved
meanwhile: the changes stay, to save again on top). The server makes them through the lossless tree on both project
files (the served one and the upload), refuses a save that brings a problem the survey check finds, keeps the survey
before as a version (migration 048, the last 20, gzipped; an upload forgets them) and logs `survey.edited`. "Earlier
versions" brings any of them back, keeping the survey of the moment so the restore can be undone. Off in the
dashboard inside Collect Earth (its project file is Collect Earth's own). Words change no answer, so stage 2 needs no
warning about the data; that comes with stage 3. `npm run smoke:pg:survey-designer` covers the PostgreSQL side.

**Stage 3, done (18 Nov), the structure.** "Edit the survey" (was "Edit the words") adds, moves and deletes pages,
questions and answer lists, and sets Required. A page is added at the end and deleted while nothing is on it; pages
move up and down. A question is added on a page or in a table (as a column), with a label, a kind (one or several
answers from a list, yes or no, whole number, decimal, short text, long text, date), its answers (an existing list,
or a new one written one per line, codes made from the words) and Required; its name in the data, made from the
label, is shown before it is added. Questions move up and down and to another page; one is deleted unless Collect
Earth fills it in (id, operator, location, plot_file and the like) or a condition or formula uses it (the server
says which). Lists are added, deleted when unused, and their answers added, moved and deleted (not a code a
condition names). Before saving, `POST /survey/design/impact` counts from the records' summaries what the change
does to the plots collected: new questions they have no answer to, answers lost with a deleted question or answer,
plots without an answer to a question now required; the dashboard shows it and asks to confirm, and asks before
every deletion. Every change goes through the same save, check and versions as stage 2; the Java
`DesignedSurveyIdmlTest` passes on `designer/structure.idm.xml`, written by `test/surveyStructure.test.ts` with each
operation. Left for later: the plot file's columns (read by position, a change there needs the plot files changed
too), changing an answer's code or a question's kind, deleting a table, and the conditions and rules (stage 4).
The server's reasons for a refusal show in English.

**Stage 4a, done (18 Nov), conditions and rules from rows.** On each question and table, the eye opens "When is it
shown?": always, or only when rows of question, test and answer hold, all or any of them (a choice is or is not one
of its list's answers, a yes/no is yes or no, a number is compared with a number, a text with a text, any question
is answered or not). The Required choice is no, yes, or "Required when…" with the same rows. "Add a rule" makes a
number's lowest and highest value (a number or another question's answer, the limit itself allowed or not), a text's
fewest and most characters, or a table column's total over its rows (at least, at most, exactly), as an error or a
warning, only when rows hold if asked, with its message (the rule in words when left empty). A rule written in
Collect's designer that the builder can say (a range with numbers or questions, `string-length($this)`, the column's
`sum(parent()/table/column)`) can be changed; any other is shown as written and only deleted. The server checks each
row (`src/survey/logic.ts`: the question exists and can be reached from where the expression is evaluated, its own
row and the plot's for a table's column; the test suits its kind; a code is of its list; a range is not empty;
no question shown depending on itself, nor a circle of shows) and writes Collect's expressions:
`not(idm:blank(q))` and `idm:blank(q)` as the templates do, `q = true()`, `not(q = 'X')` for "is not" on several
answers, `parent()/q` from a row, `flag="warn"` for a warning (Collect's own word: the reader took "warning" before,
so a warning written in Collect showed as an error). They read back as the same rows (`condition.ts`, `design.ts`).
Before saving, the impact evaluates the new rule on the records' summaries (only where the question is answered and
shown and the rule's condition holds): "the rule would flag 1 of the 2 plots where it applies. Plots: 7"; a new
show-when counts the answers it would hide, a conditional required the plots it would flag. The desktop's
`DesignedSurveyIdmlTest` passes on `designer/logic.idm.xml` (the multipurpose template with a column's total, rules
with conditions in a row and on the plot, a column shown when, a question required when), written by
`test/surveyLogic.test.ts`. A number without a type now reads as a decimal, as Collect reads it. Left for 4c:
sub-lists, adding tables and repeated blocks; for 4b, Gemini's help.

**Stage 4c, done (18 Nov), tables and sub-lists.** "Add a table" on a page makes a table of one row per answer of a
list (an existing one, or one written there): Collect's enumerated multiple entity, laid out as a table
(`ui:layout="table" collect:enumerate="true"`), whose key is a code of that list named `<table>_row`, as the templates'
`land_cover` and `land_use` are; "Add a column" then adds its questions, and the column's total of stage 4a applies.
A table is deleted with its columns, after the count of plots with answers in it, unless something outside it uses
them. A repeated block is not offered: Collect Earth 2.0's form shows every enumerated entity as a table
(`SurveyFormModelBuilder`), whatever its layout, and multiple entities whose rows the interpreter adds stay out
(dropped in "What is dropped"). Sub-lists: an answer gets answers under it (the arrow beside it; the list gets
`<hierarchy>` levels as deep as its answers, codes unique in the whole list as the survey check wants), and a
choice question can offer "the answers under the answer to" another choice of one answer of the same page or table
(Collect's `parent`, the same list). `designer/tables.idm.xml` (the basic template with a two-level list, a sub-list
question and a table with a total under a condition) passes `DesignedSurveyIdmlTest`.

**Rows the person collecting adds, numbered by their key (9 Dec).** Collect's templates number such rows with a key
that nobody types: `<number key="true" type="integer"><default expr="idm:position($context)" /></number>` (the
Multipurpose template's `change/change_num`). The designer reads it as that (`DesignQuestion.rowNumber`,
`design.ts` `isRowNumber`: a number, key of a multiple entity, whose first default, under no condition, is the row's
position): the entity says "Key: Change Num. It numbers the rows automatically (1, 2, 3…)", the attribute carries the
chip "Key: numbered automatically" and a key mark in the outline. The form leaves it out, on the desktop
(`SurveyFormModelBuilder.isRowNumber`) and in the preview (`formModel.ts`): Collect fills it as the row is added
(`RecordUpdater.addEntity`; `UntouchedPlotTest` checks 1, 2, and 2 again after the last row is taken off and one
added, and that the form's saves, which come without it, keep it), and the form counts the rows by the names the
server answers with (`entityCount`), the key's among them. "Add an entity" now asks how the entity gets its rows:
**the person collecting adds them** (the choice made already: `addTable` without `rows` writes a multiple entity with
`ui:layout="table"`, not enumerated, and the numbered key `<entity>_num`, labelled `keyLabel` or "<label> #"), or one
row for each item of a code list (as before). `designer/tables.idm.xml` has one of each.

**Stage 4b, done (18 Nov), the assistant's help.** With the AI assistant switched on for the project, the rule dialog
has "Or describe the rule in your words" ("at most 100", "after the base year"): Gemini answers a rule in the
builder's structure (a JSON schema of range, length or total, limits, error or warning, message, condition rows), the
server checks it as a coordinator's rule (`SurveyEdit.putRule`, the survey check) and tries it on the plots collected,
and the dialog's fields are filled with it, "flags 1 of the 2 plots where it applies", for the coordinator to check and
apply; what cannot be said as a rule comes back as why, not as a guess. "Suggest rules" proposes up to 8 the survey
lacks, each checked, tried and added with one press (those that fail a check are never shown). A rule's message is
translated into the survey's other languages (the translations shown in fields to change before saving). An advanced
condition, rule or formula gets "Explain", in the dashboard's language. The model is sent the survey's structure
only (`helpStructure`: names, labels, kinds, places, lists' codes, conditions and rules, plot-file values marked as
never answered), never a plot, an answer or a person (tested); the expression explained is the survey's own, never
text from the dashboard. Each request is a run of kind `survey` (migration 049), within the project's AI limits, kept
out of the AI tab; `AI_FAKE=1` answers all four for development. A rule on a value of the plot file is now refused
(nobody answers it).

*Added 4 December 2026: relevance, code lists and descriptions.* The relevance dialog has "Or describe when it is
relevant in your words" beside the builder: the assistant answers the builder's rows (all/any, attribute, test,
value), the server sets them on the survey as a coordinator's change would (`SurveyEdit`, the survey check) and counts
the plots with an answer they would hide (the `hiddenAnswers` effect the save's confirmation shows), and the rows fill
the builder for the coordinator to apply; what cannot be said comes back as why. "Suggest relevance", beside "Suggest
checks", proposes up to 8 attributes shown always that look conditional, each checked and counted the same way and
applied one by one. A code list's panel has "Suggest items" (up to 30, for the list or under one of its items, from
what the coordinator asks, the attributes using the list and its items; each code added as a typed one would be, valid
and new in the list, its label new too; ticked, then added in one save with their descriptions), "Review the code
list" (findings in words naming the items, nothing changed) and "Write the missing descriptions" (drafts for the
items with none in the language edited, each changed or unticked before it is kept). An attribute's Description has
"Write the description" ("Rewrite" when it has one), put in the field as typed and waiting for Save. The requests'
system instruction says what Collect Earth surveys are about (visual interpretation of imagery; land use, change, tree
cover, disturbances; IPCC categories, FAO definitions) and to say plainly what such a survey cannot hold. Only the
structure is sent, as before, with the list or attribute concerned and its descriptions; other languages stay with the
Translations panel. The same route (`POST /survey/help`), six new kinds, the fake answering each
(`test/ai/surveyHelp.test.ts`).

**Stage 5, done (18 Nov), design the survey here.** Setup › Survey form of a project without a project file offers
"Design the survey here": a blank survey, the demonstration (basic) template, the multipurpose one or the IPCC one, a
title, the language it is written in (added when the template has not it), and for the multipurpose and IPCC
templates the first and last year of their `years` list (the year of a change; the multipurpose base year becomes the
last). The server makes the survey (`src/survey/templates.ts`) and the project file around it (`madeProjectFile`, as the
CEO import and backups do; Collect Earth's 5 x 5 square plot, changed in Setup › Plot layout), stores it as an upload
(`acceptCep`), and the survey opens in the designer. Its uri and folder name are its own (`<title>_<8 characters of
the project id>`), as Collect Earth tells surveys apart by them. The templates moved from `test/fixtures/templates` to
`templates/` (shipped in the image; the expression corpus follows). The blank survey is the basic template without its
demonstration questions, with one question to start from, "Land use" in IPCC's six categories: a survey with no
question gives Collect Earth's form no page, which `DesignedSurveyIdmlTest` refused. The IPCC template's yearly
calculated values are not regenerated: Collect Earth's IPCC export adds those of its own years when a survey lacks them
(`IPCCSurveyAdapter`). `designer/new-blank.idm.xml` and `new-multipurpose.idm.xml` (2010 to 2024) pass
`DesignedSurveyIdmlTest`. An empty page holding only hidden fields is listed to put questions on, and is not
deletable (`emptyPages[].deletable`).

**Stage 6, done (18 Nov), a survey in use.** Collect Earth takes a changed survey by itself: `GET /survey/revision`
(every member) gives the served survey's revision; the desktop keeps the one it opened in the project's cloud binding
(`CloudBinding.surveyRevision`, set when a project is joined or opened), and `SurveyUpdateService` compares them twenty
seconds after the start and every ten minutes. When the coordinator changed the survey, a notice says so ("The survey
has changed") with "Update now", which opens the project again as the list of projects does (download, load,
restart: the records collected stay, those not sent are sent after), or "Later", asked again at the next start. A
project opened before this version takes the revision it first reads as its own; a server without the designer
answers 404 and nothing is asked. `SurveyUpdateServiceTest` (a local HTTP server, the notice answered both ways, a
refused update). The coordinator's banner says who gets the change and when. In the dashboard, "Preview the form"
shows the survey page by page as a person collecting meets it, answered there to try it (`surveyPreviewView.ts`):
questions show and hide by their conditions, required marks follow theirs, rules say when an answer breaks them
(ranges with numbers or another answer, lengths, a table's column totals under it), a sub-list offers the answers
under its parent's answer. What the preview cannot work out (advanced conditions, calculated values) is shown as
shown and said so; the desktop's own form stays the reference (stage 7's "desktop's form as preview" is not done).

**Stage 7, done (18 Nov), expressions as text and the texts as a spreadsheet.** What the builder cannot say is
written as an expression of Collect's language, checked as it is typed (`POST /survey/check`, the 3b checker, from
the place of the question: "Collect reads it", or the problem in the dashboard's words) and again when saved: a
show-when or required-when ("Written as an expression" beside "Always" and "Only when…"; an advanced condition opens
as its text), a rule ("Written as an expression", `$this` the answer, with its condition; a check written in Collect's
designer changes so too, its other checks — pattern, distance, uniqueness — are only deleted), and a calculated
value's formulas ("Edit the formulas": each a value or an expression, with its condition, the first that holds giving
the value; a value must be one of the list's codes, a number, true or false). This answers decision 2: formulas are
edited, with Collect's check, rather than only shown. A condition typed as text that the rows can say reads back as
rows. The texts go to translators as a spreadsheet ("Download the texts": a CSV with a row per text people read —
title, pages, questions, tables, rules' messages, answers of the lists in use — and a column per language; UTF-8 with
its mark, formula-looking cells guarded) and come back ("Upload the texts": each changed cell becomes a pending change,
as if typed, a new language column adds the language, rows the survey no longer has are counted and left out; the
coordinator checks and saves). `designer/text.idm.xml` (a rule written as an expression with its condition, formulas
replaced, a show-when as text) passes `DesignedSurveyIdmlTest`. Not done: the desktop's own form shown in the
dashboard as the preview (the browser preview of stage 6 does it for what the builder says; formulas and advanced
conditions are tried in Collect Earth with a training plot).


**After the review (19 Nov).** A review of the server, the dashboard and the desktop found data that could be lost or
spoiled, updates that did not reach people, and slow typing; all of it is fixed and tested again
(`test/surveyReview.test.ts`, the desktop's `SurveyRevisionTest`, `SurveyUpdateBackupTest`, `CloudSyncSendNowTest`,
`EarthSurveyServiceUpdateTest`, and the browser).

- *Server.* A change is made on the uploaded file's survey by each question's path of names, not by the served
  file's ids (which the server's fields shift). Texts lose the characters XML does not allow (a pasted vertical tab
  becomes a line break). An attribute is found by reading the start tag's attributes in order, never inside another's
  value. Keys, Collect Earth's fields and plot-file values are neither moved nor deleted (Collect Earth reads them by
  their place). An answer a formula gives is not deleted, and the design says which questions use each answer
  (`usedBy`). A save replaces the project file only while it is the one it was made on (`Store.replaceCep`, compared by
  digest under the row's lock): of two saves at once one is refused as stale; the plot layout and the period status
  do the same. Ids and codes are indexed (8,000 answers in 0.2 s, was 57 s; at most 20,000 new ones per save). "Now
  required" counts a plot whatever the order of its records; "is not" on several answers stays as written (Collect
  reads `q != 'X'` as "some answer is not X"); the AI help refuses only rules that bring new problems; the impact check
  answers 409 on a survey it cannot read. The first version (the survey before any change) is kept besides the last
  20. A survey changed here is served with `web_form=generated`: Collect Earth 2.0's form, never a balloon written for
  the survey before.
- *What Collect Earth does with a deleted question.* Collect reads a record by its questions' ids and skips those the
  survey no longer has: the answers are gone from a plot the next time it is saved there. The confirmation says so,
  and to download the data first.
- *Desktop.* The survey's revision is computed from the project's own survey file (the first 24 hex characters of its
  sha256, as the server's), so a person who installs Collect Earth after a change is offered it. Records not yet sent
  are sent before an update, which waits while some are left. Records carry the revision of the survey they were made
  with (`surveyRevision`, migration 050), and the designer says how many plots were last saved with an earlier one
  (`GET /survey/older`; a record of an older Collect Earth, which does not say, counts when it answers a question
  the survey no longer has).
  The files of before are kept while an update is applied: a survey Collect cannot import or validate puts them back,
  loads the old survey and is not offered again. One offer, one update and one opening at a time; a person in training
  goes back to the training set; a cloud project that leaves out `web_form` or `csv` clears them.
- *Dashboard.* Typed texts live outside React (a keystroke on the IPCC survey, 1,006 fields: 17 ms, was 640 ms). A
  save removes only the texts it sent and that still read so; leaving the page asks first, the browser's Back
  button too (`router.ts` `onHistoryMove` puts the address back while the person chooses); a new project file uploaded
  while editing ends edit mode. A refused change is offered again after reading the survey again; Discard asks; the
  new question's dialog keeps what was typed until the save works; Delete is disabled, with who uses it, on what is in
  use; the preview shows the typed texts; a rule's message is written in the survey's language; "Saved" shows in the
  bar. Accessibility: the Required choice is named after its question, headings hold their buttons, tooltips on
  disabled buttons, larger buttons on phones. Wording and translations corrected (language names, the texts
  spreadsheet's column, the versions and problems texts).
- *Desktop, second review.* Opening the same cloud project again from the list or an invitation with a changed survey
  sends the records not sent first when it is the project open, and is refused otherwise ("open it as it is, so that
  they are sent"): `CloudService.sendBeforeTheSurveyChanges`. Only a survey error at the first start (Collect's
  `SurveyValidationException`, or `IdmlParseException` / `CodeListImportException`, wrapped or not in a
  `SurveyImportException`) refuses the changed survey for good; any other failure (the database busy, an antivirus
  lock) is tried once more, then the files of before come back and the change is offered again
  (`EarthSurveyService.isSurveyError`, `CloudSurvey.notLoaded`). The files of before are kept for the start only when
  the folder is the same project's. The survey compared with the served one is the one loaded, not the binding's.
  A record the server refuses with an error, or that cannot be prepared, no longer holds "Update now" back
  (`CloudSyncService.sendNow` answers `Unsent`: to send, refused); the records saved while the update downloads are
  sent before the restart. The sync keeps the cloud project it started for: when another project is opened, the
  last saves at the shutdown are queued and sent for the project they were made in (`CloudSyncService.projectChanged`).
- *Server, second review.* A second review ran each save through Collect's own validator (the desktop's
  `DesignedSurveyIdmlTest`) and timed the routes on large projects. Fixed: a table's row key now takes an id of its
  own (it shared the next one, so a column added in the same save repeated it); a list keeps at least one answer and
  a page a name (Collect refuses `<items/>` and a tab with no label); a sub-list needs a list with answers under its
  answers; a new page is named once for both the served and the uploaded file (`namedPages`: named from ids, it
  differed, and later changes naming it missed the uploaded file); an expression nested over 100 deep is refused,
  not a stack overflow; a save's version is written in the same transaction as the file. Speed: the impact check
  reads names, conditions, keys and rows once (one change on 2,000 plots: 88 ms, was 8.6 s), at most 500,000 tries
  of a change on a plot per request; a save keeps the schema index and who uses each answer between operations
  (999 answers deleted: 0.4 s, was 14 s). New surveys from the templates read as written for the project: texts
  without the file's layout, the multipurpose's `<END YEAR>` and 2023 set to the last year chosen.
- *The last open points.* The refusals a coordinator can meet (what a change names is gone, a name taken, in use, a
  language not added, a circle of show-whens, a formula's value, Collect's limits, too many changes at once) carry a
  code and values (`SurveyRefusalCode`), and an expression that cannot be read its reason, place and token
  (`ExpressionSyntaxReason`): the dashboard words them in each language, never the server's English. The design says
  who wrote the survey served (`writtenBy`, from the revision each version records, migration 051): the dashboard
  keeps typed texts over another coordinator's save and drops them only when a project file replaced the survey.
