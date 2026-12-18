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

## Not done

- Lists with items under items (a sub-list attribute): the assistant writes flat lists only.
- A calculated attribute inside a section: written with "Describe what to work out", after.
- A new card: a section goes on an existing card.
