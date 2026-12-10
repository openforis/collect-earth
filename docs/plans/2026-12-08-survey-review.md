# The AI review of a survey in the designer

Date: 8 December 2026. Branch `ce-2026-GEW`. Stages 1 to 3 built; stage 4 planned.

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

## Stage 2: the Review panel (built)

`web/src/project/SurveyReview.tsx`, `web/src/project/surveyReviewView.ts` (with its tests).

- **Review** in the designer's outline, below Translations, with the number of suggestions left to look at; shown
  when the AI assistant is set up on the server (the panel says when it is switched off for the project).
- The panel says what the review does and that the model reads the survey only; **Review the survey** (then
  **Review again**) runs one, which takes a minute or two on a large survey. The last review comes back when the
  designer is opened again (GET), with a note when the survey changed since.
- The suggestions, the most important first, filterable by kind with their counts: each says what it is about,
  why, and its change: a text now and suggested (in its language), a check, a condition, required, an item added
  with its description, and what it would do to the plots collected. **Apply** saves it as any change of the
  designer: what it does to the plots asked about first, the bar naming it, **Undo** taking it back. Several ticked
  apply as one change (a text written twice once). **Show it** opens what it is about in the outline; the review
  stays. **Dismiss** folds it away (remembered in this browser); advice and changes the survey check refused say to
  make them by hand.
- A suggestion's state is read from the survey as it is now: applied once its change is there (from the panel, by
  hand or by someone else), gone when what it is about was deleted. Undo opens it again.

## Collect's schemas (added with stage 2, at the owner's request)

Every survey the designer saves is also checked against Collect's XML Schemas, `idml3.xsd` and `idml3-ui.xsd`
(`collect-earth-cloud/schemas/`, copied unchanged from Collect; `src/survey/xsd.ts`, with `xmllint-wasm`, about
100 ms for the IPCC template, in a worker thread). A save that brings a new error is refused, as one the survey
check refuses (code `schema`); an error the survey had already does not block a save. Collect's own templates differ
from the schemas in three ways, which are not counted: the survey's `created` and `modified` attributes, its
attributes of other namespaces (`collect:`, `collectearth:`), and `<referenceDataSchema>`. Apart from those, the
three templates, new surveys made from them, every survey the designer's tests write, the CEO imports and the
demonstration project are valid (`test/surveyXsd.test.ts`). The standard Collect Earth fields were already required
by the survey check (`missingField`, `fieldKind`, `noKey`), which every change of the review also passes.

## Stage 3: ask for a change (built)

A section of the Review panel, **Ask for a change**: the coordinator writes what to change in their words (at most
1,000 characters; "shorten the labels of the Change card", "add a check that the coverages add up to 100") and asks.
`POST /v1/projects/:pid/survey/ask` sends the whole survey (the review's parts, up to 160,000 characters: the three
templates fit whole; a larger survey is sent in part and the panel says so), its outline and the request, in one call
of the designer's help (one of the day's follow-ups and questions). The model answers a reply and up to 60 changes of
the review's kinds, changing a text in every language when it changes it in one; the server checks them as the
review's findings (ids a1, a2…). The panel shows the reply and the changes with the review's cards: applied alone or
ticked together as one change, Undo taking it back. A request no change can do (adding a language or a question,
deleting, anything not about the survey) gets a reply saying so and no change.

Found on the way and fixed for the review too: a question's name is its own within its table only (the IPCC and
demonstration surveys have a `coverage` in two tables), so a column is sent with a `ref`, `table/column`, by which the
model names it; a name alone is taken only when one question or table of the survey has it.

## Stage 4: a real run

On the owner's server with Gemini: the multipurpose template as it was before the fixes of 4 to 7 December (its
placeholder labels, its mismatched French labels, its wrong check messages) as a test of what the review finds, then
Demo 2 and new projects from the three templates. What it finds is compared with what was found by hand; the prompt
is tuned on what it misses or invents.

### First run on the owner's server (9 December 2026)

The review and the requests failed at once (502, "the AI model could not be reached") while the designer's other help
answered: Gemini refused the request itself. The likeliest causes, both removed: the answer's schema, with a rule and
a condition (each with their own nested objects) nested under each finding, past the complexity Gemini accepts for a
schema; and a field named `required`, a keyword of JSON Schema. The rule and the condition now come as JSON text in a
string field, parsed and checked by the server as before; required is `answer`; an item's fields sit beside them. A
test keeps the schema shallow and free of keyword names. A refusal of the model now says its HTTP status
(`modelStatus`), never its words, which can quote the request.

### Second run (9 December 2026)

Still refused, now with the model's status said: HTTP 400, every part (the summary added meanwhile, one more call on
the outline with a one-field schema, answered, which hid it: the review came back "done" with every part failed).
Gemini's guidance names what makes a schema too large to serve: optional fields, nesting, and limits on arrays of
complex items. The review's finding still had optional fields under a nested object, in an array of at most 25 (60
for a request), where the help schemas that pass allow 8 complex items or 30 small ones. Now:

- a finding is one flat object whose fields are all required ("none", "" or 0 where one does not apply), with no limit
  on the array (the prompt and the server keep the count); the server reads it back as before (`findingOfModel`);
- a call of the review or of a request that the model refuses (400) is asked once more without the schema, the prompt
  saying to answer the JSON only; the answer is checked as any;
- a review whose every part failed is said as a failure of the model (502, `modelStatus`), and is not offered as the
  last review.


### Third run: the first reviews by Gemini (9 December 2026)

Two projects on the owner's server, from the multipurpose and IPCC templates, with twelve mistakes found by hand in
the first week of December put back through the designer. Gemini 3.8 Flash, the dashboard in English.

- **Time**: multipurpose 33 s (2 parts), IPCC 129 s (5 parts).
- **The twelve: 10 found**, each with the right change where one fits: the placeholder "<Forest type I>" (→ "Dense
  forest"), the three French labels naming other classes (→ "Culture annuelle", "Culture pérenne", "Autre"), the
  English description written in French (translated), "LU <ANNÉE DE FIN>" (→ "UT 2024"), the Spanish typos of a check's
  message, the Spanish coverage message saying 100 % for a check of at least 80, the message naming 2019, "Dinamica".
  **Missed**: "Etablissements" (its accent), and the French coverage message ("au moins 45-49") in the same check
  whose Spanish one it found.
- **Found besides, and real** (checked in `templates/collect_earth_ipcc.idm.xml`): "O > P" for Other land → Wetland in
  Portuguese and Spanish; three Portuguese labels in Spanish ("Ganadería", "Plaga", "Asentamientos"); "Abbattage",
  "Miniería", "brod-con", "Terre cultivéee" and a dozen more typos and missing accents; a check with no message; the
  coverage list without 50 points; the multipurpose template's placeholders ("XX ha", "period I", "driver I") and lists
  labelled with their names ("cyclical_system").
- **Wrong**: two findings on the IPCC land-use list, "lacks Other land" and "only Other land": the list is sent in two
  pieces and each was read as the whole list. Advice of opinion, not wrong: a 0 % canopy cover item, a comment required
  when the interpreter is not confident.
- **Requests**: "add a check that the coverages add up to 100" was rightly answered that the coverage is a choice, not a
  number (no change); "shorten the labels of the Change card" and "write descriptions for the land use subdivision
  items" ran out of time at Google (504 after 85 s): a request sends the whole survey.

Changed after it: a request may take 170 s; a list in pieces says so ("piece": "1 of 2") with all its first-level items;
the prompt asks to read each language of a text on its own; a finding keeps "<" and ">" (a condition, a placeholder).

### Fourth run, and the templates corrected (9 December 2026)

After the third run's changes: multipurpose 73 s, IPCC 76 s, no failed part. **9 of the 12** found this time: the
false findings on the land-use list are gone (its pieces say so), but both coverage messages were missed, though sent
with all four languages side by side — the review varies from run to run. Every check with its messages now goes in a
part of its own as well ("checksOfTheSurvey"), the mistakes found most often in messages. A request may now write at
most 40 changes and writes a text the survey lacks in one language only ("write descriptions for the items" ran out of
time again at 164 s, having to write 92 descriptions); "shorten the labels of the Change card" gave 28 consistent
changes in the four languages in 55 s.

The templates' own mistakes the reviews found (five runs, 94 proposals: placeholders left for each country and advice
of opinion set aside, each kept one checked in the file) were corrected with the designer's editor: 10 in the
multipurpose template (lists labelled with their names, "fire", the English label "LU" of the land-use table, the
Spanish and Portuguese "temporarily unstocked"), 47 in the IPCC template (Other land → Wetland "O > P" in Portuguese
and Spanish, three Portuguese labels in Spanish, a check with no message, a wetland description copied from Other
land, "Palm Oil", typos, accents and agreements in four languages) and 6 in the demonstration template (a check of more
than 5 characters said "at least 5"). The multipurpose `base_year`, which a review found "inverted" and which looked fixed at 2025 in the template, is
right: the template's years list ends in 2025, and a new project's last year replaces both (`SurveyEdit.setYears`
sets the calculated codes of the years list too; a test now says so). A change must be dated before it, as Collect's
template has it.

### Fifth run (9 December 2026)

With every check also in a part of its own: **11 of the 12** found, both coverage messages among them (the Spanish
"100 %" and the French "45-49"); only "Etablissements" (its missing accent) missed, in every run. Multipurpose 47 s
(3 parts), IPCC 153 s (6 parts, three at a time: two rounds and one). No wrong finding. It found more of the IPCC
template's own (French accents of five conversions, "la première onglet", "Peste" for pests, the Spanish
"Recuperación de la Degradación" for recovery and reforestation, "occupation des sols" in a list's name), corrected in
the template.

### Demo 2 (9 December 2026)

Demo 2's survey (a multipurpose survey of an earlier template, four languages) reviewed twice, once from the Review
panel and once by the API: 165 s both times, with 2 and then 1 of its 3 parts failed at the deadline. The parts are
small (21k, 19k and 6k characters a call), so size is not why; the server's log says why, and the answer now does too
(`partFailures`: each failed part's code, status and why the model stopped). The findings: the item 2023 of the years
labelled "2024" in every language, the placeholders left ("< < XX ha>", "<Grassland Type II>", "<driver I>",
"< period I>"), lists labelled with their names, "fire" in lower case, "=> 5 years", and the French "parcelle
forestière" for a forest patch: right. Today's multipurpose template has the year, the lists' labels and "fire"
right and keeps the placeholders on purpose (each country fills them); "=> 5" (French, Spanish, Portuguese) and
"parcelle forestière" are still in it. Wrong: three "high" findings
said the change table's checks and conditions name fields that do not exist (`to_lu`, `change_num`,
`from_lu_actual`). They exist: a key and calculated columns left off the form, which the review sent nowhere (parts
hold only what is asked, and the outline did not name them). The outline now names them (`hidden`, and a table's
`notAsked` columns), with a line saying a name found there exists. The multipurpose template has the same table.

The Survey form page showed the survey's cards twice on Demo 2 (and on every project whose assessment round section
appears after the cards), the first copy's buttons dead: the cards and that section had the same key ("0") in one list.

Third run, with the outline naming the hidden fields: no finding about a field "missing" any more; the year 2023,
the placeholders (each driver now), the lists' labels and "fire" again. Parts 1 (the cards) and 3 (the checks, 6k
characters) failed with the model's 504 at 165 s; the checks part failed in all three runs. A part so small running out
of time is a model that keeps writing until its 8,192 tokens are spent, then, asked again with twice as many (the
most a call has, 16,384), until the deadline. An answer cut off for want of tokens now keeps its text (`partialText`), and a review part keeps
the findings written whole before the cut (`salvageFindings`, at most 25, duplicates merged as before) instead of
being asked again; a part that still fails after a cut says so (`stopped: "MAX_TOKENS"` in `partFailures`).

A part now starts with 16,384 output tokens, not 8,192: they count the model's thinking too, and 25 findings are some
3,000 to 4,000 tokens before it, so an answer that was right could be cut. More would not be written before the
deadline (Flash writes 16,384 in one to two minutes), and a part that still runs out keeps what is whole and is not
asked again (a call is asked again only with more tokens than it had).

## In the background (10 December 2026)

A review took up to 165 s with the coordinator waiting on the panel, and one left before it ended was lost (the
server works between requests only while a page asks; see DEPLOY.md, "Cloud Run billing"). Now:

- `POST /survey/review` answers 202 at once; the run goes on in the background (`AiRunService.startSurveyReview`).
  After each call it stores its result so far with the run (`updateAiRun`'s new `result`, both stores; the smoke
  script `npm run smoke:pg:review`): the answer with the findings so far (`pendingParts` while it runs) and each part's
  model answer by a hash of what the part sends (`reuse`). A change is tried once per review (`reviewFindings`'
  `tried` cache), not again each time the findings are put together.
- `GET /survey/review` gives the review on its way (`running`: started when and by whom, parts done of all), else the
  last one with something reviewed, an interrupted one included (its parts not reviewed said failed `interrupted`),
  and `failed` when the newest one reviewed nothing. A review left running past its deadline and a minute by a server
  that stopped is ended there as interrupted (one AI run at a time in a project: it is that one); one stopped with the
  server (`close`) keeps what it had.
- Reviewed again after a review that did not review every part, of the same revision and in the same languages: only
  the parts not reviewed are asked, the others' answers and the summary kept. After a whole review, a review again is
  a fresh one. Reusing parts across revisions (only the parts a change touched asked) is the next step.
- The dashboard holds one copy of the answer (`["project", id, "surveyReview"]`, `surveyReviewWatch.ts`), read by the
  coordinator's project page on every page (`SurveyReviewNotice`) and by the designer's Review panel, asked again every
  2 s while a review runs. The panel shows how far it is ("3 of 6 parts reviewed", who started it and when) and the
  findings so far; Review and Ask are off meanwhile. When a review ends elsewhere than in the panel shown, a notice
  says so ("Suggestions: 8", or that it failed) with "Open the review", which opens the designer on its Review panel
  (`?survey=edit&review=open`, or an event when the Survey form page is the one shown). A review that ended with
  suggestions is a card of the bell and the Progress tab for 3 days (`surveyReviewed`), with the same button.

Checked on screen with a local server whose AI stand-in answers each call after 8 s: progress, findings so far, the
coordinator going to the Progress tab and the notice there after 17 s (9 requests, none once it ended), the card and
the bell's "Open the review", and the notice over the designer open on another panel (none while the panel shows it).

## Only what changed (10 December 2026)

A part's answer is kept for the next review when the part is asked with the same (`reviewHashes`): the review's
instructions (which name the languages, so a deploy that changes them asks everything again), the survey's structure
(its outline without labels: names, kinds, lists, the fields not asked, which checks and conditions name) and the
part's own content. A label changed elsewhere keeps it; a name, a question added or removed, or a list given to
another question asks every part. The summary is kept when the whole outline is the same.

- After a change of the survey, the panel offers "Review the changes" (only the parts the change touched; the checks'
  part too when the change is a checked question's label) and "Review the whole survey again" (`fresh: true`). A
  review of the survey as the last one reviewed it whole is afresh, as before.
- The parts kept come with the review as `reusedParts`; their findings are the earlier review's model answers, checked
  again on the survey as it is (a finding about what was deleted is dropped, one already applied shows applied).
- A dismissed finding is kept by what it says (about, text) for the project in the browser, not by its number: it stays
  dismissed in the reviews after, where a kept part's findings come back numbered again.

Checked on screen: a review of the demonstration survey (6 parts), one suggestion dismissed, the label of a question
of the last card changed; "Review the changes" started at "5 of 6 parts reviewed", asked one part, said "Parts not
changed since the review before, which kept its suggestions: 5 of 6", and the suggestion dismissed stayed dismissed.

## Faster (10 December 2026)

A call takes about as long as what the model writes (its thinking included), and a review as long as its slowest
round. Parts are now of at most 12,000 characters (24,000 before) and all asked at once (twelve calls at a time, three
before): the multipurpose template and Demo 2 in 5 parts, the IPCC template in 10 (6 in two rounds before, 153 s), each
with its summary in one round. At most 24 parts (16). A card's piece and a list's piece are now measured as they are
sent, in their part's "cards" or "lists" (they could be 12 characters over before).

How much the model thinks over a part is still medium. A review can ask `thinking: "low"` (with `fresh: true`, since a
part's answers are kept only for a review asked the same) to compare the two on the seeded project with its 12 known
mistakes, for time and for what each finds, before the default changes.

### Measured on the server (10 December 2026)

The seeded projects (12 known mistakes) reviewed fresh at each thinking level, twice, in the background as the page
does it:

| | multipurpose (5 parts) | IPCC (10 parts) | known mistakes found | IPCC findings |
|---|---|---|---|---|
| medium, run 1 | 55 s | 57 s | 11 of 12 | 64 |
| low, run 1 | 26 s | 23 s | 10 of 12 | 46 |
| medium, run 2 | 62 s | 167 s (part 6: 504 at the deadline) | 11 of 12 | 67 |
| low, run 2 | 40 s | 124 s | 10 of 12 | 50 |

Run 2 went with a review of Demo 2 at the same time (three reviews, some 20 calls at once): everything slower, and one
IPCC part reached the deadline. Low thinking is about twice as fast but missed "Dinamica" (I4) both times and found
fewer of the real mistakes medium finds (Portuguese labels in Spanish, accents and agreements in French messages):
the default stays medium. IPCC alone went from 153 s to 57 s with smaller parts all at once.

Demo 2, from the Review panel on the deployed server: its 5 parts all reviewed (before, one or two ran to the deadline
in every run), 40 suggestions in 114 s, none about a field "missing"; the progress shown ("1 of 5 parts reviewed,
suggestions so far: 3" at 26 s), the notice on the Progress tab, and the Survey form page's cards once.

A review's calls now have 4 minutes (170 s while the coordinator's request waited for the review): with several
reviews at once, part 6 of the IPCC template took more than 170 s. A review left running by a server that stopped is
ended as interrupted after 5 minutes.

Three reviews at once with 4 minutes (the seeded projects and Demo 2): every part reviewed, IPCC 63 s, multipurpose
95 s, Demo 2 115 s. Demo 2 is the slowest every time: 25 of its 44 suggestions are about its lists and their items
(placeholders in four languages), written by one or two parts. Code lists now go in parts of at most 6,000 characters
(`LIST_PART_CHARS`): Demo 2 in 6 parts (3 of lists, 2 before), multipurpose 6, IPCC 16 with its summary in one round
(18 calls at a time).

The review from outside the designer: the Survey form page's card has "Review the survey" beside "Edit the survey"
(wherever the server has the AI assistant). It opens the designer on its Review panel and, for a project never
reviewed, starts a review; once there is one (or one is on its way) it says "Open the review" and opens it. With the
assistant off for the project, the panel says how to switch it on.

### The panel's speed (10 December 2026)

With a review's findings shown the page was slow: measured with the processor four times slower (a common laptop),
each letter typed in "Ask for a change" held the page 300 ms on the IPCC project (82 findings) and 150 ms on Demo 2
(37), and dismissing or ticking one took 0.6 to 0.8 s. A CPU profile: almost all of it React drawing and MUI's styles,
for every card on every change. Now the request in words is a component of its own (a letter draws it alone), each
card is drawn again only when it changes (`memo`, callbacks the same from one drawing to the next), and 30 cards are
drawn at once ("Show N more"). The same measure: 20 letters in 1.0 s without a long task (7.3 s), dismissing 0.36 s,
ticking 0.23 s, the review opened in 4.3 s (7.3 s).
