# Calculated attributes and attributes from the plot file in the survey designer

11 December 2026. Asked: "the UX is not so simple … specially for the calculated attributes as well as the
attributes that come from the CSV"; then "go ahead in that order. Also plan of adding the AI assistant to generate
calculated attributes".

## What was hard (Demo 2, the designer as it was)

**From the plot file.** Listed only at the bottom of the outline, under "Advanced". Their panel: a label, a description,
a type; nothing about the plot file's column that fills them, the values the plots have, or a plot file without the
column. Collect Earth reads them in the order of the plot file's columns (`SurveyEdit` refuses to move one for that
reason) while the designer said "from the plot file's column of the same name". None can be added. Collect Earth can
show one read only in the form (`showReadOnlyField`); the designer neither shows nor offers it.

**Calculated.** Every formula is a Collect expression typed as it is. Demo 2's are five patterns:

| Pattern | Demo 2 | As written |
|---|---|---|
| a value for each answer | "To Sub Label", 18 formulas | `type I` if `to_sub = 'Forest_type1'` |
| classes of a number | slope, 7 classes; aspect, 9 | `SLIGHT` if `slope>=6 and slope<16`; `N` if `aspect>337.5 or aspect<=22.5` |
| the same as another answer | "Land Use (recent year)" | `parent()/lu_t2` if `change_num = 1` |
| texts joined | "Previous label" | `concat(to_lu_label, ": ", to_sub_label)` |
| a fixed value | `base_year` | `2024` |

None can be added; nothing says what uses one, nor lets it be tried; at the plot level they are apart (under
"Advanced"), in a table mixed with the questions asked (the Change table: 31 columns, 20 asked).

## Stage 1: calculated attributes as cases in words

A calculated attribute is a list of **cases**, "when [condition] → [result]", the first that holds giving the value,
and "otherwise" (a formula without condition). That one form says all five patterns above:

- **The condition** is the builder's rows, as for "shown when" (`ConditionRows`: question, test, value; all or any),
  read from the formula's `if` by `readCondition` as the design reads `relevant` (`Formula.whenRows`), written back by
  `conditionExpression`. One the rows cannot say (`idm:blank(aspect)`, a function) stays as the expression typed.
- **The result**: one of the list's answers (chosen by its label), a number, a text, yes or no; **the same as**
  another answer (an expression that only names one: `Formula.sameAs`); or an expression (`concat(…)`, `format-number(…)`)
  typed and checked as now.
- `NewFormula` takes `whenRows` and `sameAs` beside `when`, `value` and `expression`; `SurveyEdit.setFormulas` turns
  them into Collect's `if` and `expr` (the same writer as relevance), checked as every formula is.

The panel shows the cases as a table in words ("When To Sub is Forest type I → type I"), each edited in place (its
condition with the builder, its result with the control of its kind), added, removed, moved up or down; "Edit as
expressions" keeps the formulas dialog for what the cases cannot say. Then:

- **Add a calculated attribute** ("Add an attribute" asks: answered by people, or worked out by the form): its type
  (a choice of a list, a number, a text, yes/no) and its first cases; at the plot level, or a column of a table. Left
  off the form unless "Show it in the form (read only)". `addQuestion` takes `calculated` and `formulas`.
- **Used by**: the conditions, checks and formulas that name it (`questionUsers`, as for questions).
- **Try it**: a value for each answer it uses, and the result, worked out by the preview's evaluator
  (`src/survey/evaluate.ts`, Collect's own rules).
- **A choice's result** is one of its list's answers: a case giving a code the list lacks is said (the server refuses
  it already).

## Stage 2: attributes from the plot file tied to the plot files

- The panel says the column that fills it ("the 5th column after the plot's id and coordinates") and, from the project's
  plot files, the values the plots have there (a range, or the values and their plots: `plotColumns`, as the Quality
  tab's filter reads them). A plot file whose column there has another name, or that has fewer columns, is said.
- The explanation says it is the order of the columns that counts, not their names.
- **Add from a plot file**: the columns of an uploaded plot file the survey lacks, offered as attributes from the plot
  file, in their order, their type guessed from their values (a number; a text; a list of its values when they are few).
- **Show it in the form (read only)**, a switch (Collect Earth's `showReadOnlyField`).
- Done (`GET /survey/plot-file-columns`, `src/survey/plotFileColumns.ts`; `PlotFileAttribute.tsx`). Found on the way: when the
  coordinator's note is on, the server fills `coordinator_note` and inserts its column; an uploaded file never has it
  (`note_column_in_file`), so the attributes after it read one column further left in the files. The panel says the
  note is filled by the server and counts the columns that way. All of a project's plot files have the same columns
  (`columns_differ`), so a column added is offered from them as one.

## Stage 3: a clearer outline

- "Advanced" becomes three sections, each with a line saying what it is: **Plot information** (from the plot file),
  **Worked out by the form** (calculated), **Filled by Collect Earth** (keys, who and where; read only, folded).
- In a card or a table, the calculated and hidden columns folded in one row "Worked out by the form (9)", so that what
  people answer stands out.
- The outline's marks get a legend.
- Done: the sections are **From the plot file**, **Worked out by the form** (with Add, the dialog on "Worked out by
  the form") and **Not in the form** (Filled by Collect Earth, hidden attributes, hidden cards), each with its line,
  the first two folding. In a card or table, two or more attributes the form works out and does not show fold into
  "Worked out by the form (N)" after the others (Demo 2's change table: 8 of its 26 columns); a fold holding the
  attribute chosen opens. "What the marks mean" under the outline.

## Stage 4: the AI assistant writes a calculated attribute

"Describe what to work out" in the calculated attribute's panel and in "Add a calculated attribute": the coordinator
writes it in their words ("the elevation in classes of 500 m", "the land use's label in French", "the year of change
before the base year"). One call to the model (as the designer's other help, `surveyHelp`), sent the survey's outline
(names, types, lists and their codes, not the plots) and the attribute's place (the plot or its table), answering:

- the attribute (its type, the list for a choice, or a new list with its answers and labels), and
- its cases, in the same form as stage 1: conditions as rows (`ConditionRows`) where they can, results as values,
  `sameAs` or expressions;

each case's expression checked as the designer checks it (`checkSurveyExpression`), a case that fails left out and
said; the cases shown in the editor of stage 1, **tried** on the answers the model also proposes as examples, before
anything is saved (the coordinator saves, as for every change). Counted as the designer's other help (one of the day's
follow-ups, the month's tokens); never in local mode. The review (`survey/review`) already reads formulas: a finding
about one can then propose new cases as a change (`setFormulas`), once stage 1 gives them a form it can write.

Done (11 December 2026): `writeCalculated` of `POST /survey/help`. Each case is checked alone (one that fails is
left out with the survey check's reason) and then all together; the answer is the attribute as the designer would read
it once saved, so the dialog shows its cases with the words of stage 1 and tries them with the same evaluator, on the
model's examples and on the coordinator's answers (`web/src/project/CalculatedAssistant.tsx`). "Describe what to work
out" is in the attribute's panel (Replace the cases) and in "Add an attribute" when "Worked out by the form" is chosen
(Add it). The review proposing cases (`setFormulas`) is not done.

Tried on Demo 2 (12 December 2026) with eleven requests about the land use and its changes: five in the change table
were answered (two badly: "the land use before the change" taken from `from_lu`, which only a change of land use has,
not `from_lu_actual`), two refused for the old limit of 12 cases, and all six at the plot refused, the prompt saying a
case names only questions of its own place. Collect's checks accept a plot's value over a table's rows
(`count(change[lu_change_type = 'lu_change'])`, `change[number(change_yr) > 2015][last()]/from_lu_actual`), so the
prompt now says how to name them from the plot and from a row (and `number()` for the year codes), the model is sent the
survey's own formulas (`helpStructure(…, { withFormulas: true })`), up to 30 cases, and Try it and the model's examples
take a table's rows.

Again on 13 December, deployed: ten of the eleven answered, and tried on a plot with three changes (2020, 2018, 2012) all
were right but one: the subdivision in 2015 took the earliest change's whatever its year, and its own examples, none
with a change before 2015, hid it. The model is now asked for examples that would show a mistake (each condition both
ways, a row on each side of a year named), and, when a request needs another calculated value first (the land use in
2020 for the transition 2020 to 2024), to say which one to add.

A code's label (14 December 2026): one case per code while they are 20 or fewer, which the coordinator reads and
changes in words, or a calculated value that already gives it; beyond, as a fallback, a lookup text read with
substring-before and substring-after ('|F:Forest|C:Cropland|…|'), which makes the transition between two land uses two
cases instead of 36 (tried on the local copy of Demo 2 with the land use in 2020: the checks take it, the preview gives
the right text). Its labels are copied into the expression and do not follow a change of the list.

A value of an earlier year inside the attribute (14 December 2026): asked for the transition from 2020 to 2024, the model
said it needed "Land use in 2020" first. The prompt now says such a value is written inside the cases, as many times as
needed, with the land use in a year and the transition as the example: two cases, "Stable X" when nothing changed after
2020 or the land use before the earliest change after it is today's, else "X to Y" (Collect's checks take it on Demo
2's survey, and the preview gives the right text on five plots, a disturbance among them). Asking for another
calculated value first is left for what cannot be written as one expression.

The IPCC conversion of a year (15 December 2026): as the IPCC template's yearly conversions (`ipcc_<year>_subcategory`),
the land use before the most recent change of land use category from Y-20 to Y (both years included), then the land use
in Y; the land use twice when there was none. A change of category is a row whose land use before differs from the one
after (`from_lu_actual != to_lu`), so neither a disturbance nor a change of subdivision within the land use counts (the
model, filtering by the change's type, made a subdivision change "FF" where the template has "GF"). The prompt says so,
with 2024 written out; tried against the template's rules on eight plots for 2024, 2020 and 2015, the same 24 times, and
Collect's checks take it on Demo 2's survey. A rule the coordinator describes is followed instead.

The request is answered with little thinking (`'low'`): asked only "The IPCC land use conversion in 2024, as a choice",
the model had used up its 16,384 output tokens thinking and failed twice (107 s and 111 s). With little thinking, on
Demo 2 (2026-12-16) it answered in 12 s, the same as the template's rule on all eight plots, with the 36 conversions as a
new list. Five earlier requests answered as well as before, and faster: a change's subdivision label 22 → 10 s, the land
use in 2015 18 → 5 s, its subdivision 65 → 6 s, forest lost from 2016 18 → 7 s, the transition 2020-2024 25 → 5 s. They
give fewer examples (the transition one, where it gave four).
