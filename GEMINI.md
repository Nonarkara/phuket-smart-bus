# GEMINI.md

<!-- non-slop:start -->
## Design quality: Non-Slop
Before any UI, page, dashboard, deck or visual work, read `.non-slop/AGENTS.md` and follow it.
`STYLE.md` lists this repo's deliberate choices: it wins over every generic rule, and nothing listed there is stripped.
Check with `node .non-slop/bin/non-slop.mjs scan .` (and `render <url>` when Playwright is installed). A different agent or person reviews; never self-review.
<!-- non-slop:end -->


<!-- slop-field-guide:v3 -->
## Design slop & layout hallucination (Non's law)
Full guide: `docs/design/SLOP-FIELD-GUIDE.md`. Machine-readable waivers: `slop-allowlist.json`.
Precedence: human task & contrast > `STYLE.md` > Non-Slop `MSH.md` > `SLOP-FIELD-GUIDE.md` > framework defaults.
Run `node tools/slop-check.mjs <url> [--map] [--shots] --allowlist slop-allowlist.json` and `bash scripts/design/prove-slop.sh` locally. Builder ≠ auditor.
<!-- /slop-field-guide:v3 -->
