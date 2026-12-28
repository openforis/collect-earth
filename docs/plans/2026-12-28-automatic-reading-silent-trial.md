# Automatic reading of the obvious plots: the silent trial

Date: 28 December 2026. Branch `ce-2026-auto-reading`. **Status: design, nothing built. Needs the owner's decisions
(last section).**

## Goal

The owner asked for a Collect Earth that answers the easiest plots by itself and asks operators, or people with local
knowledge, for the others. In the end each plot goes to one of three groups:

| Group | Plots | Who decides |
| --- | --- | --- |
| Automatic | two readings agree, no sign of change, clear images, a land use approved by local experts | Collect Earth |
| Operator | everything else, and every possible change of land use | an operator, who sees the automatic reading only after answering |
| Local expert | the answer depends on what images cannot show (orchard or woodland, fallow or forest) | a named person who knows the district, asked one question |

Before building any of it, one question has to be answered: **on a real project, which plots could have been automatic
without making the results worse?** The trial answers it on a finished project. It is silent: the reading is made
afterwards, no operator sees it and no record is changed.

## What the Sierra Leone simulation showed

500 random plots read by an AI from Google Earth views and yearly Landsat (December 2026); 28 plots recorded as changed
between land-use categories, and 12 recorded as unchanged, were then checked against Google Earth's dated images.

- The reader's own confidence is a poor guide for changes: 6 of the 14 it called "medium" had to be corrected, and 8 of
  the 14 it called "hard". None of the 12 unchanged plots needed a correction, too few to conclude from.
- Dates were the weakest part: 8 of the 28 changes were real but in the wrong year, by 4 to 12 years.
- 143 plots (29 %) were "easy" without any change: the most that could have been automatic. 77 of the 150 easy plots
  were bush fallow, so one wrong definition of fallow would make them wrong together.
- That project cannot be the trial: its operators' answers were generated from the same reading. The easy plots were
  also called easy with Google Earth's detail, which the trial does not use.

## What the trial measures

Fixed before the test starts, and not changed after seeing its results.

| | Measure | Passes when |
| --- | --- | --- |
| 1 | **Right**: automatic plots whose land-use category is the settled one, for each land use | the lower end of the 95 % interval is at least 90 % |
| 2 | **Missed change**: automatic plots that did change category, all land uses together | the upper end of the 95 % interval is at most 2 % |
| 3 | **Areas**: each category's area, and forest loss, with the automatic answers in place of the operators' | none moves by more than half its own margin of error |
| 4 | **Useful**: plots taken off the operators, after 15 % of the automatic ones go back as blind checks | at least 15 % of all plots |

90 % is above the dashboard's default accuracy target (80 %) because nobody looks at most of these plots. The interval is
the dashboard's own (Wilson, `src/accuracy.ts`). It asks for this many automatic plots of a land use in the test:

| Share right in the test | 95 % | 97 % | 98 % | 100 % |
| --- | --- | --- | --- | --- |
| Plots needed to pass measure 1 | 153 | 69 | 53 | 35 |

Measure 2 passes with no missed change in about 190 automatic plots; one missed change needs about 280. A land use with
too few plots is "not shown", which counts as not passed.

Reported too, without a pass mark: how often operators agree with each other in the project's own checks (the yardstick
for measure 1), the subdivision, how often both readings are wrong together, and for plots with a change, whether the
year the operators gave is among the years the reading proposes (±1).

## The project needed

- Finished, with at least 2,000 plots. At Sierra Leone's 29 %, the test half then has some 290 automatic plots: enough
  for measure 2, and for the two to four most common land uses in measure 1.
- A random or systematic sample, with land use and its change (year, before and after) in every plot.
- At least 10 % of the plots checked by a second person who did not see the first answer.
- Collected in 2017 or later, so that Sentinel-2 covers the year of the answers.
- Written consent of the data's owner, for the locations as well (see "Privacy").
- Two people who know the country's land uses, for the guide and the settling.

## How it works

1. **Take the data out.** The project's `export.csv` and plot file, to a folder outside the repository. Plot ids are
   replaced by random numbers. The reader gets location, size and shape only: no answers, no other columns.
2. **Split in two halves, by blocks of the map**, so that neighbouring plots are never in both. The *practice half* is for
   writing the guide, training and choosing. The *test half* is read once, at the end.
3. **Write the guide with the local experts**: definitions (the national forest definition, when fallow is still
   cropland), farming calendar, length of fallows, crops by region, example plots. For each land use they say whether
   it may be automatic at all.
4. **Two readings of every plot**
   - *By image*: an AI model gets a sheet with one clear dry-season Landsat view per year, a recent Sentinel-2 view, the
     greenness and moisture curves, and the guide. It answers land use, change with years, and what it could not see.
     Each plot is read twice; two different answers send it to an operator.
   - *By numbers*: a classifier trained on the operators' answers of the practice half, from the yearly satellite values
     and open maps (WorldCover, Dynamic World). It never sees the first reading.
   - Both look at the same satellites, so they are not fully independent: hence the "wrong together" figure.
5. **Look for signs of change** apart from both: a lasting break in the yearly curves, or forest loss mapped in or beside
   the plot. One sign is enough to send the plot to an operator. Shifting cultivation will set this off often; whether a
   rule for normal fallow cycles is safe is studied on the practice half only.
6. **Sort** by the rules in the table of the goal. The model's stated confidence can send a plot to a person, never make
   it automatic.
7. **Freeze**: guide, prompts, model, classifier and sorting rules are committed before the test half is read. If
   something must change after that, the test needs new plots.
8. **Read the test half once** and compare.

### Settling who was right

An operator's answer is not the truth: interpreters disagree, and ignoring that makes areas look more certain than they
are (McRoberts et al. 2018). So:

- where the automatic answer and the operator's differ, a local expert decides from the images, seeing both answers
  without knowing whose they are;
- a random 10 % of the automatic plots where both agree are looked at too, without any answer shown, because both can be
  wrong. What is found there corrects measures 1 and 2.

For 290 automatic plots, that is about 30 agreeing plots and perhaps 15 to 30 differing ones.

## What the result decides

| Result | Next |
| --- | --- |
| Measures 2, 3 and 4 pass, with at least one land use passing measure 1 | build the automatic group for the land uses that passed, and no others |
| Measure 2 or 3 fails | no automatic answers; use the readings as evidence for operators, below |
| Right but not useful (4 fails) | the same: the gain is in the evidence, not in fewer plots |

Even a failed trial leaves something to build: the yearly images and likely years of change shown to operators, the
hardest plots sent to the most experienced people, and differences with the reading listed first in the review queue.

If it passes, building goes in this order, each step usable alone: evidence and order of work; questions to local
experts; automatic answers for approved land uses, marked as automatic in every export and report, with random blind
checks that close a land use when it falls below target; areas corrected with those checks (as map and sample are
combined, Olofsson et al. 2014; `src/uncertainty.ts` does not do this yet).

## Images and terms

| Source | Use in the trial | Terms (read 28 December 2026) |
| --- | --- | --- |
| Landsat, Sentinel-2 | both readings | Sentinel: free, full and open, with attribution. Landsat: public domain as far as we know; USGS's page could not be opened, to confirm |
| WorldCover, Dynamic World | classifier | CC BY 4.0, attribution |
| Google Earth | **not read automatically**; only looked at by the experts who settle plots | mass download and bulk feeds are forbidden; automated reading is not mentioned either way: ask Google before planning on it |

At 10 to 30 m, houses, orchards and small clearings are often not visible, so fewer plots may be automatic than in
Sierra Leone. That is part of what the trial finds out.

## Privacy

- **The AI provider** gets image sheets with a random number: no coordinates, plot ids, country or people. The guide names
  regions by what grows there. An image can still be recognised by someone who knows the place, so the owner is told.
- **The image archive** sees which places are read. Consent has to cover it, or the images are taken as whole scenes and
  cut out on our side.
- The current data agreement (`collect-earth-cloud/DATA-AGREEMENT.md`) says the AI provider gets figures and the survey's
  structure only: it does not cover this. The trial needs its own written consent.
- The repository is public: scripts and total figures are committed; plots, answers, images and locations never.

## What has to be built for the trial

Scripts in `collect-earth-cloud/trials/auto-reading/`, beside the two trials already there; no change to Collect Earth,
the server or its database.

1. `split`: random numbers for plots, blocks, the two halves.
2. `sheets`: yearly images and curves (the Sierra Leone scripts did this for 500 plots; add Sentinel-2).
3. `read`: the image reading. The server's AI client sends text only, so the script has its own call.
4. `classify`: the reading by numbers. 5. `sort`: the rules. 6. `settle`: a page for the experts. 7. `figures`: the
   four measures.

First a dry run with 20 plots of the practice half, to measure time and cost per plot; the budget is agreed after it.

## What the trial will not tell

- Whether it holds in another country: each needs its own guide, local approval and checks.
- Whether operators follow the automatic reading once they see it. That needs a trial with operators.
- How much time is saved: easy plots are the quick ones, so 20 % fewer plots is less than 20 % less time. The time spent
  on each plot, where the project recorded it, gives an estimate.

## Decisions for the owner

1. **Which project**, and who asks its owner for consent. Nothing can start without it.
2. **The pass marks**: 90 % right, at most 2 % missed changes, at least 15 % fewer plots. Recommended as they are.
3. **The two local experts**, for the guide and about 45 to 60 plots to settle per 290 automatic ones.
4. **The AI provider** the project's owner accepts. Recommended: the one the server uses already, unless the practice half
   shows it reads these images badly.

## References

- Olofsson P. et al. (2014), Good practices for estimating area and assessing accuracy of land change, *Remote Sensing of
  Environment* 148, 42–57.
- McRoberts R.E. et al. (2018), The effects of imperfect reference data on remote sensing-assisted estimators of land
  cover class proportions, *ISPRS Journal of Photogrammetry and Remote Sensing* 142, 292–300.
- Google Earth additional terms: https://www.google.com/help/terms_maps-earth/
