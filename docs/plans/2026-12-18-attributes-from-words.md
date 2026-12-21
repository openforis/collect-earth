# New attributes and sections written by the AI assistant

The survey designer's assistant already wrote checks, relevance, code list items, descriptions, translations and
calculated attributes from the coordinator's words. A new attribute, or a part of the form, still had to be built
piece by piece: add the attribute, then its list, then when it is relevant, its check, its help text. Now the
coordinator describes it and the assistant proposes all of it at once.

## Where

- **Describe it in your words**, in the dialog adding an attribute (on a card, or as a column of an entity), beside
  "Describe what to work out" for calculated ones. One attribute: "the canopy cover in classes of 10 %, only when the
  land use is Forest", "the year of the last fire, from 2000 to 2024".
- **Describe a section**, next to "Add an entity" on each card (the outline, the card's panel, the card in the main
  view). Several attributes (at most 12) and, when some of them repeat per plot, one new entity for them: "whether the
  plot was disturbed and, if so, a row for each disturbance with its kind and year", "the cover of each land cover
  element, adding up to 100 %".

Both are shown only when the AI assistant is on for the project, as the other help.

## How

`POST /v1/projects/:pid/survey/help`, task `writeQuestions` (`scope` "attribute" or "section", `page`, optional
`table` and `before`). The model is sent the survey's structure only, as for the other help (never a plot, an answer
or a person), with low thinking, 16,384 output tokens and 120 s, as `writeCalculated`.

Its answer (`WRITE_QUESTIONS_SCHEMA`, flat as the calculated attribute's, no field named as a keyword of JSON Schema)
gives new lists (`lists`, `answers`), an entity (`tableLabel`, `tableRows`, `tableShownWhen`) and the attributes: label,
kind, list (the survey's or a new one), in the entity or not, required, when relevant (a condition as JSON text,
naming the survey's attributes or the new ones by the name the model gave them), a range for a number, a column total
for a number column of the entity, and a help text.

`src/survey/writeQuestions.ts` turns it into the designer's changes, each tried as a coordinator's on the survey as the
changes before it left it (SurveyEdit, then Collect's checks): the new lists when first used, the entity where its
first column comes, every attribute, then each one's relevance, checks and help text (a condition can name an
attribute written after it). A change refused is left out and said, with what needs it (a column of an entity that
could not be added, a choice with no list); the names the model gave are mapped to the ones taken in the conditions.

The proposal names the ids the new entity and attributes take on the survey it was written on, so it carries that
`revision`: the dialog adds it only while the designer is still on it, and asks to write it again otherwise. Added in
one save, it is one change for Undo, with the usual confirmation of what it does to the plots collected.

## Lists with answers under answers, and a new card (added 2026-12-19)

- A new list can have answers under its answers (the subdivisions of each land use): each answer gives the code of
  the one it is under (`under`), and an attribute asking the answer under the one given names the choice it follows
  (`subListOf`), as the designer's sub-list: the list is added with its first level, then each answer under its own
  (`addItem` with `under`), and the attribute with `parent`. An answer under one the list lacks is left out, with those
  under it. At most 80 answers per list at all levels.
- A section can go on a new card: "On a new card, after …" in "Describe a section", and "Describe a card" beside "Add
  a card" (the form's last card). The assistant gives its label (`cardLabel`); the card is added first (`addPage`), named
  `tab_` and its label's name so that the changes after it can name it, after the card it was asked from.

## Years from the survey's list of years (added 2026-12-19)

Tried on Demo 2, a fire's year came as a whole number from 2000 to 2024, while the survey answers its change years
with its own list of years (text codes). A year is now a choice of the survey's list of years when it has one: the
request names the survey's lists whose answers are all years (`yearLists`), and the prompt says to use one, with no
range check; only without one, a number with its range.

## Code lists rather than numbers (added 2026-12-21)

The coordinator's rule: code items are easier to analyse than numbers. The prompt says to always prefer a choice of a
code list to a number or a text; a quantity with too many answers to list (a percentage, a cover, a height, a count)
is a choice of ranges of equal width, coded and labelled by their bounds ("0", "1-10", "11-20" ... "91-100"), with no
gap or overlap, at most 80. A number only when the coordinator asks for the exact value; a text only for what cannot
be listed. A year is the survey's list of years, else a new list of the years asked for (one answer per year), a
number only beyond 80 years. Codes such as "1-10" pass the designer's and Collect's checks (tested).

Made strict the same day, after Demo 2 gave a burnt share in classes of 20 and tree heights 5 m wide up to 30 m then
10 m wide: a percentage is always the ten classes "1-10" ... "91-100" ("0" first only when it can be none); any other
quantity has one width for every class, a round number giving at most 20 classes (heights 0 to 60 m: "0-5" ... "56-60").

The survey review follows the same rule (2026-12-21), in the same words (`RANGES_RULE`, shared by both prompts): a
question asked as a number whose answer is a quantity estimated on the imagery is reported as better a choice of
ranges, saying which, without a change (the review never changes a question's kind once answers are collected: the
coordinator adds a new question); a list of ranges of the survey that breaks the rule (different widths, a percentage
not in ten classes of 10, a gap or an overlap) is reported too, with an "item" change only for a class missing in a
gap. Not a number needed exact, a calculated value, a key or a value of the plot file.

## Not done

- Answers added under the answers of one of the survey's own lists: only a new list has them.
- A calculated attribute inside a section: written with "Describe what to work out", after.
