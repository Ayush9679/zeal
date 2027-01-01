# ZEAL 25.0 catalogue reconciliation

Reviewed the five worksheets in the available `ZEAL 11.0 -2027.xlsx` workbook against the local `zeal_dev` catalogue. The specifically named `ZEAL 11.0 -2027(1).xlsx` file was not present, so this review used the unsuffixed workbook available in Downloads. The importer was run in dry-run mode; no workbook data was written to the database.

## Coordinator and event matching

- The workbook has 24 event rows and 40 parsed coordinator entries across MBA, B.Tech, BCA, BBA & B.Com, and B.A.B.Ed.
- Nineteen event rows matched existing events and 35 coordinator entries were matchable. Existing coordinator data was retained; no entries were reimported.
- Five BBA & B.Com worksheet rows have no confident existing catalogue match: Eco Tambola / EcoQuest – The Green Tambola; Parliamentary debate / Debate Darbar; Ad jingle Competition / Jingle Mania; Glass bottle painting / Bottle Brush – Art Reimagined (Theme-Save the Planet); Flaunt your state / Virasat in Vogue / Ek Bharat, Anek Roop.
- Seven existing catalogue events have no confident worksheet match: BBA & B.Com Ad-Mad Show, Eco-Fashion / Recycled Clothing Show, Eco-Voice Debate / GreenSpeak Debate, and T-shirt Painting; B.A.B.Ed Stand-Up Comedy; BCA Rangoli Competition; and MBA Singing Competition-(Solo/Duet).
- The workbook contains one invalid coordinator phone entry: Krishna-Yadav in BCA Quiz Competition has only nine digits (`751835487`). It was not repaired or imported as a verified number.

## Fields not supplied by the workbook

The worksheets provide event names, unique names, and coordinator contacts. They do not provide approved descriptions, prices, discounts, participation modes, rules, or artwork. Those catalogue fields were preserved. No new events were created and no existing event IDs or coordinator relationships were changed.

## Artwork date note

The existing hero wordmark asset correctly says ZEAL 25.0 and 2027, but its artwork also says “19th & 20th February.” The official festival dates are 18–19 February 2027. The asset is retained unchanged and flagged for an approved replacement graphic; its embedded date was not edited.

## Revised festival dates and event scheduling

Portal settings use 18–19 February 2027 (Asia/Kolkata). The earlier local configuration applied 19 February to every event without an approved event-wise schedule. Those event dates have been cleared and schedule history records the change. All 26 current events remain published and registration-enabled. Their existing times and venues are preserved; event dates require confirmation before they are advertised as scheduled.
