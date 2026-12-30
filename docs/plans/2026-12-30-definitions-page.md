# The Definitions page: choosing what the survey's words mean

Date: 30 December 2026. Branch `ce-2026-auto-reading`. **Status: design with a clickable mock-up
(`2026-12-30-definitions-mockup.html`). Step 1 built (the templates and the form); the page is not.**

## Goal

The owner asked for a very clear interface on the dashboard to choose how the concepts of the survey are defined. Two
people who see the same plot should give the same answer because the word means the same to both; an automatic reading
(`2026-12-28-automatic-reading-silent-trial.md`) needs the same definitions, written down.

## What is wrong today

- **Classes without a definition.** In the multi-purpose template, none of the six land uses (Forest, Cropland,
  Grassland...) has a description, and only 7 of the list's 23 entries do. Neither fallow nor oil palm is mentioned.
- **Gaps.** There, grassy savanna is under 10 % tree cover and open forest starts at 30 %: land between the two is in no
  class with a description.
- **Overlaps.** In the IPCC template forest starts at 10 % canopy, and "Grassland with trees" is "canopy cover 10–30 %".
- **Definitions nobody sees.** The form shows an answer's description only when the mouse rests on it.
- **Free text.** A definition is a description typed per answer and language; nothing compares one with another, or with
  the checks of the form.

## The page

A new section of Setup, **Definitions**, after the survey form. The coordinator picks answers and never starts from an empty box.

1. **What is a forest?** A known definition to start from (the form's own, FAO's, the country's), then tree cover, height
   and area. Two drawn plots, just below and just above the limit, show what the number looks like. A bar from 0 to
   100 % tree cover shows which class each amount belongs to; a gap or an overlap is marked, with the ways to close it.
2. **Land that is hard to place.** One question per case: old fields growing back, oil palm and fruit trees, crops under
   trees, rubber and timber, mangroves, grazed savanna with trees. Each has two or three answers and "Does not occur here".
3. **A plot with more than one land use.** The largest share, or an order of priority, on one example.
4. **When is it a change?** Fallow cleared again; trees cut that will grow back.
5. **Try your definitions.** Six described places and the class the choices give them.

Beside it, always in sight: how many choices are left, the text operators will read, and the checks that will be added.

**Presets.** FAO's (Forest Resources Assessment 2020, Terms and Definitions): more than 0.5 ha, trees higher than 5 m,
canopy over 10 %, not mainly farmed or urban. It also decides several cases: rubber and mangroves are forest; oil palm,
fruit trees and crops under tree cover are not; abandoned shifting cultivation is, once trees grow back; cut forest
expected to regrow within 5 years stays forest. The page marks these "as FAO defines it". It leaves two open: when a
fallow counts as abandoned, and grazed savanna. More country definitions can be added as files.

## What a choice does

"Use these definitions" is one change of the survey, shown first and undone as one, made with the designer's operations:

| Result | How |
| --- | --- |
| Descriptions of the classes | `setText`, in every language of the survey, from sentences translated once and filled with the choices; a description the coordinator wrote is never replaced without asking |
| Checks | `addRule`, as warnings ("look again"), never errors: the operator may be right. Only where the survey has the question (tree cover, for example) |
| The definitions in the form | shown under the answer chosen, not only under the mouse; and a page of all of them behind the guide button |
| The choices themselves | kept with the project (a new table), with who and when; read by the automatic reading and printed in reports |

**Which list is which.** The page has to know that `F` is forest. The project's own templates are recognised by their
codes. For another survey the page first asks which answers are forest, cropland, and so on, once; nothing is guessed silently.

**After collection has started**, a changed definition can make earlier answers wrong. The page says how many plots the new
checks would flag (the designer's `impact` does this already for rules) and offers to send them back; each version keeps its date.

## Do people understand it the same way?

Choosing is not enough. When everything is decided, the coordinator can ask two or more people to classify the same 20
plots (a training set: `2026-11-04-calibration-and-learning-plots.md`). The page then shows which definition they still
read differently, for example "Old fields: 6 of 9 agreed", next to the choice to be made clearer.

## Steps, each useful alone

1. **Repair the templates and show definitions in the form.** Describe every class of the multi-purpose template, close
   the 10–30 % gap, remove the IPCC overlap, and show the definition under the chosen answer. The template texts need the owner's yes.
   *Built 30 December 2026*, the owner having chosen open forest for 10–30 %: the multi-purpose template's land uses, in its
   four languages (new projects only), and the definition under the chosen answer in Collect Earth and the dashboard's
   preview. The IPCC template too, with limits the owner approved: grassland with trees and shrubland with trees at
   5–10 % tree cover (10–30 % before; 5 % is where FAO's "other wooded land" starts), plain grassland and shrubland under
   5 % trees, shrubland from 30 % shrubs (10 % before, which overlapped "Grassland with shrubs", 10–30 %).
2. **The page for tree cover and hard cases** (1, 2 and 5 above), writing the descriptions.
3. **Checks, mixed plots and change** (3 and 4), with the impact on collected plots.
4. **Agreement per definition**, from training sets.
5. **Definitions given to the automatic reading**, if the trial goes ahead.

Every step in English, Spanish, French, Portuguese and Turkish.

## Decisions for the owner

1. **Land with 10–30 % trees in the multi-purpose template**: open forest (FAO's limit) or a grassland class with trees?
   Recommended: open forest, so the template starts from FAO's definition.
2. **The cases of section 2**: are these the six that cause most disagreement in the countries, and what is missing
   (bamboo, seasonal swamps, abandoned mines)?
3. **Mixed plots**: the IPCC template has its own rule, a hidden calculated question: settlement when houses, roads and
   other infrastructure cover 20 % or more, else the largest share (ties: settlement, cropland, forest, grassland,
   wetland, other). Recommended: the page offers this rule and "the largest share", and drops the mock-up's longer order
   of priority, which was written from memory.
