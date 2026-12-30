# Collect's Collect Earth templates

`collect_earth.idm.xml` (basic), `collect_earth_ipcc.idm.xml` and `collect_earth_multipurpose.idm.xml` are the
Collect Earth templates of Collect's Survey Designer, copied (CRLF line endings included) from
`collect-server/src/main/resources/org/openforis/collect/designer/templates/` of
[openforis/collect](https://github.com/openforis/collect) (MIT licence, Open Foris), their texts corrected here since.

In the multipurpose template, forest starts at 10 % tree cover, FAO's limit (30 December 2026): "Open forest and wooded
savanna" goes from 10 to 80 % (from 30 % before, which left 10 to 30 % in no class), and every land use is defined in
its four languages, but for the types a project names itself (`<Grassland Type II>`...). In the IPCC template, whose
forest starts at 10 % too, grassland and shrubland with trees go from 5 to 10 % tree cover (10 to 30 % before, forest as
well), and shrubland starts at 30 % shrubs, where "Grassland with shrubs" ends. `test/surveyTemplates.test.ts` holds both.

New projects start from them in the dashboard ("Design the survey here", `src/survey/templates.ts`: the blank survey
is the basic one without its demonstration questions), so they ship with the server (the `Dockerfile` copies this
folder). They are also the most complex surveys Collect Earth projects use, and the survey designer's tests run on
them (`test/surveyTree.test.ts`): read and written back byte for byte, then changed. Keep them byte-exact: do not let
an editor or `core.autocrlf` change their line endings.
