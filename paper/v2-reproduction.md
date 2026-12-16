# Data before rail? · v2 reproduction record

The candidate covers 2 October through 15 December 2026 in 03:00 Bangkok service days. It uses the v3 trip rules and the operator's two public position feeds. The position-feed counter fields never reported above zero in these records. Boarding and fare totals remain unknown.

The repeat export contained 75 dates and 2,376,273 fixes. A mixed-snapshot run initially tallied two fewer fixes in its 21 November export. Refreshing the full date range reproduced the candidate count and every row of its four CSVs.

| Table | Reproduced rows |
|---|---:|
| Trips | 5,051 |
| Terminal departures | 5,039 |
| Airport direction-days | 150 |
| Town bus-days | 1,731 |

The four tables, page previews and PDF travel together under `public/papers/data-before-rail/v2/`. The root data and preview URLs continue to serve v1. The v1 paper and its associated files are also available through the Paper tab's version link.

Run from a clean research checkout. Keep the raw archives outside Git and check the fetch log for individual failures before building.

```sh
bash scripts/paper/fetch-record.sh 2026-10-02 2026-12-15
npm run paper:analyze
PAPER_ISSUED=2026-12-16 npx tsx paper/src/build.ts paper/build public/papers/data-before-rail/v2
```

The analyzer reads the public fixes export, the collector's weekly vehicle summaries and the research period metadata. The compact operations service endpoint is outside the paper input path. The default build writes to the edition directory. The root manifest is the site's current edition and is updated when that edition is published. The version manifest records the issued PDF's SHA-256. A new render may have different PDF metadata.
