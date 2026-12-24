# Request to the IPCC: the current XML import format of the Inventory Software

Collect Earth's file for the IPCC Inventory Software (`GHGi_tool_data.xml`) is written for version 2.861, of July 2023,
and current versions do not import it. This is the request for the current format, ready to send, and below it what we
know, for whoever updates the export.

Fill in the **[brackets]** before sending. Attach the sample file named at the end of the email.

---

**To:** ipcc-software@iges.or.jp

**Subject:** Collect Earth (FAO): current XML format to import land representation in the IPCC Inventory Software

Dear colleagues,

I am writing from the team of Collect Earth, FAO's free tool for collecting land use and land use change data from
satellite images. Countries use it to build their land representation from sample plots, and it writes an XML file for
import in the IPCC Inventory Software (3.B Land: land types and land representation).

Our file follows the `IPCC2006Export.xsd` schema of version 2.861, which we received in 2023. It no longer imports in
version **[version, for example 2.98]**. The software shows: "**[exact message]**". We understand that XML files can only
be imported in the version they were made for, so we would like to update Collect Earth to the current format.

Could you please send us, or tell us where to find:

1. The current `IPCC2006Export.xsd`, and the list of codes that goes with it (`IPCC2006_nomenclatures.xls`: climate
   regions, soil types, ecological zones, cropland types and so on).
2. A small sample XML exported from the current version, with land units in each land use category and at least one that
   changed category, if possible twice.
3. What changed in the format for 3.B Land since version 2.861, if you keep such a list.

We also have a few questions:

4. **Version.** Does the import require exactly the same version number? Is there a way for a file made by another tool to
   be accepted by several versions, so that countries do not depend on both tools being updated on the same day?
5. **Signature.** How should another tool sign its file? We write `<signature>CollectEarth</signature>` as the last
   element. Is that still accepted? If a checksum is needed, how is it calculated: the algorithm, the encoding, and
   exactly which bytes it covers?
6. **Annual crops.** The 2.861 schema requires `croplandTypeId` for every cropland, but we have no value for annual crops
   and leave it out. Which value should we write?
7. **Land units that did not change.** We write `ltIdPrev` = -200, `cltIdPrev` = -200 and `convYear` = -2. Is that right?
8. **Years.** We write one file with `inventoryYear` = 2000 and, in each land unit, the area for every year from 2000 to
   2023, with `isSource` on the inventory year. Is that still how a time series should be given, or should we write one
   file for each inventory year?
9. **Two changes on the same land.** Is `history` the right place for the change before the last one?
10. **Other ways in.** Is there an Excel or CSV template to import land representation, which would depend less on the
    version?

Finally, could we be told when the format changes, and send you a file to test before each release? We would be glad to
test pre-release versions, and to work with your developers directly.

I attach a sample file made by Collect Earth from invented data, for you to try.

Thank you very much for your help, and for the software.

Kind regards,

**[Name]**
Collect Earth / Open Foris, FAO
https://www.collectearth.org

Attachment: `GHGi_tool_data.xml`
(in the repository: `collect-earth-cloud/test/fixtures/ipcc/desktop/GHGi_tool_data.xml`)

---

## Notes for us

### What we write now

- Two exporters write the same file: the desktop's `IPCCDataExportTimeSeriesToTool.java` (classes in `ipcc/serialize`,
  made from the schema) and the dashboard's `ghgiXml` in `collect-earth-cloud/src/ipcc.ts`. Both have to change, and the
  desktop's file is the dashboard's test fixture.
- We hold two schemas, in `collect-earth/collect-earth-app/src/main/java/org/openforis/collect/earth/ipcc/serialize`:
  `IPCC2006Export_old.xsd` (version 2.83) and `IPCC2006Export.xsd` (2.861). Each accepts one value of `Version` only, its
  own. From 2.83 to 2.861 the format gained `tiers`, `ipccSubdivisions` and `customRegions`, and the land types more
  required fields (`geoPlacementId`...): changing the version number alone is unlikely to be enough.

### What is wrong with it already

Checked against `IPCC2006Export.xsd` on 24 December 2026, both the desktop's sample and a file made on the dashboard:

- `croplandTypeId` is missing for annual crops, and the schema requires it (question 6);
- `signature` is not in the schema (question 5). The desktop's code meant it to be an MD5 checksum in base64, which was
  never made to work; the fixed text "CollectEarth" takes its place.

### What we could not find out

- Which version was the last to import our file, and the exact message of the current one: neither is written down yet.
- The current schema. We found none published, and no other copy of it in public code. The IPCC's pages could not be read
  automatically: the rule that a file imports only in its own version is from search results quoting the software's FAQ,
  so it is worth reading there. The newest version we saw mentioned is 2.98 (25 June 2025).
- The support page is said to list a Land Representation Guide (v1.2, draft of April 2024), not read yet.

### A quick test meanwhile

Change `<Version>2.861</Version>` in one of our files to the version of the software and import it. If the message
changes, it says what else differs.

### When the format comes

1. Add the new schema beside the others, and choose the version when exporting (the dashboard's form and the desktop's).
2. Validate each file against its schema in the tests of both exporters, so that a file the software would refuse is
   found by us first.
3. Try the file in the software itself before releasing it.
