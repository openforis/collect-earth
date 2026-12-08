# The AI review of a survey in the designer

Date: 8 December 2026. Branch `ce-2026-GEW`. Stage 1 built; stages 2 to 4 planned.

## Goal

The survey designer has small AI helpers, each about one thing: a rule from words, suggested rules and show-whens,
items of a list, a list reviewed in words, a description, texts translated in bulk
(`2026-11-18-survey-designer.md`, stage 4b and "Added 4 December 2026"). The coordinator asked for an assistant that
reviews the **whole survey**, suggests changes, translations and improvements, and **applies them when asked**.

The kind of mistakes it should find are those found by hand in the templates and Demo 2 in the first week of
December: a French label naming another class than the English one ("Annual Crop" / "Plantation fruitière"), a
check's message contradicting its check ("must be 100 %" for a check of at least 80), placeholders left in labels
("<Forest type I>"), a year written in a message that the project's years contradict, typos and missing accents.

## Decisions (the owner, 8 December)

1. **What a click may apply**: texts in any language of the survey, descriptions, check messages, checks (rules),
   show-whens, required, items added to a list. Deleting, renaming or changing the kind of a question, a table, a
   list or an item stays **advice only**, done by hand: answers already collected depend on them.
2. **What the model sees**: the survey only, as the designer's other help: never a plot, an answer or a person. (Later,
   perhaps: which questions people disagree on, from the quality figures.)
3. **Where**: a Review panel in the designer, beside Translations.

## Stage 1: the server (built)

`src/ai/surveyReview.ts`, `src/routes/surveyReview.ts`, `test/ai/surveyReview.test.ts`.

- **The survey in parts.** `reviewParts` cuts the survey into parts of at most 24,000 characters of JSON: the cards
  in the form's order, small ones together and a long one in several parts (a table never cut), then the code lists
  the form shows (a long one in pieces of its items). Each part has every text in every language: labels,
  descriptions, check messages, items' labels and descriptions; each check with its number, what it checks and when.
  What the form or Collect Earth fills in (calculated values, keys, hidden fields) is not reviewed. The first part
  also has the survey's title and the cards' labels. At most 16 parts. Every call also gets `reviewOutline`: the
  whole survey in short (cards, questions and tables by name, label, kind and list; calculated and plot-file values).
  Measured: the demonstration template is 2 parts, the multipurpose 2, the IPCC 5 (about 30,000 characters per call
  with the instructions).
- **One run.** The parts are asked three at a time (`AiRunService.surveyReview`), all within 170 seconds and in one
  run of a new kind, `survey_review` (migration 056): a review counts once against the project's follow-ups and
  questions of the day, its tokens against the month's, and it is not listed in the AI tab. A part whose call fails
  is left out (`failedParts`); the run fails only when every part did. A call that runs out of output tokens is asked
  once more with four times as many, as the designer's help.
- **What the model answers** (`SURVEY_REVIEW_SCHEMA`): findings, each about the survey, a card, a question or table,
  a check (by its number), a list or an item; a category (mistake, wording, translation, check, relevance,
  structure); an importance; a text in the dashboard's language; and, when one fixes it, a change: a text (part,
  language, the whole new text), a rule (the builder's), a show-when or a required condition (the builder's rows),
  or an item (code, label, description, under). The prompt asks for mistakes first, not to report texts that are only
  missing in a language (the Translations panel does those), and never to propose deleting, renaming or changing a
  kind as a change.
- **Checked by the server** (`reviewFindings`). A finding naming nothing of the survey is dropped; one said twice is
  kept once. A change becomes the designer's own operations (`setText`, `addRule`, `setShownWhen`, `setRequired`,
  `addItem` with its description) only where the designer makes it: a text in a language of the survey, on something
  that has that text, that changes something; a rule, a show-when or required on a question the form asks; an item
  with a code and a label. Each change is tried alone on the survey reviewed, as the designer's other help tries a
  rule: applied to a copy, refused when the survey check finds a new problem, and its effect on the plots collected
  counted (`effects`, as the save's confirmation shows them). A text is not tried: its target and language were
  checked, and a text changes no answer and no expression (200 texts take a few milliseconds; a try takes some tens
  of milliseconds on the IPCC survey, and the server's other requests go between them). A change that fails leaves
  the finding as advice, with why (`refused`). The most important first, then mistakes and translations before the
  rest; at most 200.
- **Routes.** `POST /v1/projects/:pid/survey/review` `{language, surveyLanguage}` answers `SurveyReviewAnswer`
  (`src/wire/survey.ts`): the `revision` reviewed, the findings, the parts. Nothing is saved to the survey: a change
  is applied with `POST /survey/design`, as any change of the designer (and undone as one). `GET` gives the last
  review and whether the survey is still the one reviewed. Coordinators with a session only; the AI switches and
  limits as the designer's help; off in local mode.
- **The development stand-in** (`AI_FAKE=1`) answers a review with one finding of each kind, a finding about a
  question the survey lacks (dropped) and a change the survey check refuses, so the panel can be built and tested
  without Google.

## Stage 2: the Review panel (next)

In the designer's outline, below Translations: "Review the survey" runs a review (it takes a minute or two on a large
survey: the panel says so and shows the parts' progress as they end). The findings listed by importance, filterable
by kind; each says what it is about (a link opens it in the outline), what is wrong, and its change: a text as before
and after, a rule or a condition in the designer's words, an item. Apply one, or several ticked, as one change that
Undo takes back, after the confirmation the designer shows when answers are affected; Dismiss; advice has only "Open".
The last review comes back when the designer is opened again, with a note when the survey changed since (a change
already applied, or a newer survey, is not offered again: the panel offers a new review).

## Stage 3: ask for a change

A box in the panel: the coordinator asks in their words ("shorten the labels on the Change card", "add a check that
the coverages add up to 100"). The model answers changes of the same kinds, checked the same way, shown and applied
as the review's.

## Stage 4: a real run

On the owner's server with Gemini: the multipurpose template as it was before the fixes of 4 to 7 December (its
placeholder labels, its mismatched French labels, its wrong check messages) as a test of what the review finds, then
Demo 2 and new projects from the three templates. What it finds is compared with what was found by hand; the prompt
is tuned on what it misses or invents.
