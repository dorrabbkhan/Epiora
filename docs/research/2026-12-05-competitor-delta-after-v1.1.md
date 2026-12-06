# Competitor delta and viability review (after v1.1.0)

**Date:** 2026-12-05 · **Follows:** [2026-11-22 delta](2026-11-22-competitor-delta-and-viability.md) ·
**Feeds:** the 2026-12-05 platform roadmap review (platform spec header, §5, §8.12, §14–§17) and the
[v1.2 spec](../superpowers/specs/2026-12-05-epiora-v1.2-regression-ai-bridge-design.md).
**Method:** web searches and primary pages fetched on 2026-12-05. The GitHub API could not be queried from
the conductor shell, so repository commit dates are **unverified**. Anything not confirmed from a primary
source is marked **unverified**.

## Summary

1. **MetricGate has a hosted MCP connector.** Claude, ChatGPT, GitHub Copilot and Google Antigravity can run
   its calculators on uploaded datasets. It has seven tools (search, describe, create and preview dataset,
   list datasets, run, get result). It is closed source and online only. The free plan gives 5 runs a month;
   paid plans cost $15, $39 and $99 a month. Its docs page is dated 2026-10-25, so the 2026-11-22 scan missed
   it. This is the first product that offers "the statistics engine an AI assistant calls" for epidemiology.
2. **Calculators keep getting easier to copy.** PublicHealth Tech Lab's EpiStat (MIT, offline PWA, 0 stars)
   now covers stratified analysis, RxC, SMR, matched case–control, dose–response, WHO growth, person-time and
   sample size.
3. **A second LMIC-focused "validated" project.** Episia (medRxiv preprint, 2026-04-20, Burkina Faso) is a
   Python library: compartmental models, a biostatistics suite "validated against the OpenEpi reference
   standard" and a native DHIS2 client. It has no GUI and does not import Epi Info.
4. **Collection platforms add AI, but not inferential statistics.** REDCap added AI writing, translation and
   free-text summaries (Sep 2026, off by default per institution). KoboToolbox added AI analysis of audio
   responses (May 2026). ODK has a community MCP server for Central. None runs epidemiological statistics,
   so the read-only bridge (v1.2) still fills a gap.
5. **Epi Info AI is dormant.** 0 stars, no releases on GitHub, dated progress notes end in September 2026,
   no `.prj` support.
6. **Still unclaimed:** opening Epi Info `.prj`/`.mdb` projects (Epiora since v1.1); a free, offline,
   validated engine that AI assistants can call on local data, with receipts.

## Feature comparison

Y = yes · P = partial · – = no · ? = unknown. Rows not re-checked carry over from the 2026-11-22 delta.

| | Free / open | Offline | OpenEpi calculators | Means / regression | Opens Epi Info projects | Kobo / ODK / REDCap | Validation published | Reproducible | AI / MCP |
|---|---|---|---|---|---|---|---|---|---|
| **Epiora v1.1.0** | Y AGPL | Y | Y (all) | Y / – (v1.2) | **Y** (EI7 Access/SQLite, SQL Server on desktop, EI 3.5.x) | – (v1.2) | Y | Y (CI-proven R) | – (v1.2) |
| MetricGate | 5 runs/month | – | Y | ? / Y | – | – | – | Y (R code) | **Y (hosted MCP, paid)** |
| Epi Info AI | Y Apache | Y | P | Y / Y | P (`.mdb` tables) | – | P | P | Y |
| Epi Info 7 (frozen) | Y | Y | P | Y / Y | Y | – | – | – | – |
| EpiStat (PHT Lab) | Y MIT | Y | Y | ? / P | – | – | ? | ? | – |
| Episia | Y (library) | Y | P | ? / ? | – | P (DHIS2) | P (vs OpenEpi) | Y (code) | – |
| jamovi 28.18 / JASP | Y AGPL | Y | P | Y / Y | – | – | – | Y | – |
| Stata 19 | ~$1k/year | Y | Y | Y / Y | – | – | – | Y | ? |
| ChatGPT / Claude / Julius | P | – | Y | Y / Y | – | – | – | P (code) | Y (46–92% correct runs) |

## Status changes since 2026-11-22

| Tool | Change |
|---|---|
| MetricGate | Hosted MCP connector (above); free tier 5 runs/month, 10 s per run, 1,000 rows × 20 columns; Plus $15, Pro $39, Premium $99 per month; "every saved result carries the R that produced it" |
| EpiStat | Scope listed above; MIT; React/Vite PWA at epistat.phtlab.org |
| Episia | Newly found (preprint April 2026); library only |
| REDCap | AI tools (Sep 2026), institution opt-in |
| KoboToolbox | AI audio-response analysis (May 2026), quotas higher on paid plans |
| jamovi | 28.18.0 (2026-11-18, from Wikipedia; **unverified** on jamovi.org) |
| Epi Info AI | 0 stars, no releases, no dated progress after September 2026 |
| Sentinel | Still described as a prototype; no statistics |
| Epi Info Community Edition, `jarz/Epi-Info-Workspace` | No visible change; commit dates **unverified** |

## Viability

| Factor | Now (v1.1.0) | At v1.6 if the roadmap holds | Why |
|---|---|---|---|
| Engineering and differentiation | 7/10 | 8 | Validated engine, receipts, the only real Epi Info project import |
| Timing | 6 | 5 | The sunset was 15 months ago; the window narrows each month |
| Competitive position | 6 | 7 | MetricGate took the hosted-MCP slot first; Epiora answers with free, offline, local data and receipts |
| Adoption and trust | 1 | 4 | No users yet; v1.2 directory listing is the first public surface; launch, pilot and DPG at v1.6 |
| Revenue | 2 | 4 | Grants, services and the hosted API lead; subscriptions later |
| **Overall** | **≈ 5/10** | **≈ 6.5/10** | The deciding risk is adoption, not engineering |

**Worth (conductor estimate, not verified).** About 147k lines of Rust/TypeScript/R (excluding fixtures and
spikes), 593 fixture files, an Access reader and a `.pgm` interpreter. A conventional team would need about
2–4 developer-years to rebuild that, roughly $250k–600k. Market value today is close to zero: no users, no
revenue, and AGPL limits what a buyer can do with it. The realistic upside is grants of about $50k–250k per
round after v1.6, plus services. A SaaS business would top out in the low millions of ARR because the market
is small.

## Owner direction (2026-12-05)

Accepted:
- **A.** "Epiora for AI" leads v1.2, and the hosted calculator MCP moves from v1.6 to v1.2.
- **B.** SAS/Stata script export (D10) and the DAG helper (D11) move from v1.2 to v1.5.
- **C.** The watch list adds MetricGate MCP, EpiStat and Episia; Epi Info AI moves to quarterly.

The owner also chose to **list** the MCP in connector directories when v1.2 ships: a soft launch with no
announcement or outreach. The public "home for Epi Info users" launch, adviser, pilot and DPG application
stay at v1.6. The hosted MCP keeps anonymous daily call counts per tool (no inputs, no IP addresses, no
accounts) so the soft launch can be measured; the app, CLI and local MCP keep "no telemetry".

## Sources

Accessed 2026-12-05.

- MetricGate MCP: https://metricgate.com/docs/mcp/ ; pricing: https://metricgate.com/pricing
- Epi Info AI: https://github.com/drlove/epi-info-ai ; https://github.com/drlove/epi-info-ai/releases
- EpiStat: https://github.com/whlee5503-dot/EpiStat
- Episia: https://www.medrxiv.org/content/10.64898/2026.04.17.26350337v1
- Sentinel: https://sentinelsurveillance.app/
- Epi Info forks: https://github.com/Epi-Info/Epi-Info-Community-Edition ; https://github.com/jarz/Epi-Info-Workspace
- KoboToolbox May 2026 update: https://community.kobotoolbox.org/t/may-2026-feature-update/76236
- REDCap AI tools (knowledge-base mirror): https://bdeveer.github.io/REDCap_KB_RAG/RC-AI-01_REDCap-AI-Tools-Overview-and-Security/
- jamovi: https://en.wikipedia.org/wiki/Jamovi
- CASRAI Epi Info guide: https://casrai.org/guides/epi-info ; Esri: https://www.esri.com/en-us/industries/blog/articles/beyond-epi-info
