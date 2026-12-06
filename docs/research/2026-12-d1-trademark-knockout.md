# D1 knockout search — Epiora and close variants

**Date:** 2026-12-06 (UTC) · **Feeds:** `docs/decisions.md` section `### v1.2 Task 1 — names (D1)` ·
**Scope:** knockout search only, **not legal clearance** and not a freedom-to-operate opinion.

## Method and limits

Searched `EPIORA` and the close variants `EPIOR`, `EPIONA`, `EPIONE`, `EPION`, `EPIOS` and `EPI ORA` — the exact
prefix, one-vowel/end-letter substitutions and deletions that are visually or phonetically close to `EPIORA` — in the
classes requested by the plan: Nice classes 9 (software), 42 (software services) and 44 (medical/health services).

Sources searched on 2026-12-06:

- USPTO Trademark Search (`https://tmsearch.uspto.gov/`, public search endpoint). Exact `WM=epiora`: **0 hits**.
  A broader `epio*` word-mark scan returned 72 records; every one in class 9, 42 or 44 is listed below.
- WIPO Global Brand Database (`https://branddb.wipo.int/en/`). The table below post-filters the database's result
  set to records whose normalized word mark exactly equals a searched variant and that overlap class 9, 42 or 44.
  Compound marks (for example `EPION HEALTH`) are counted in the raw result counts but are not treated as exact hits.
- EUIPO TMview (`https://www.tmdn.org/tmview/`). Direct automated access to the application and its public
  `api/search` endpoints was rejected by the site's edge filtering on 2026-12-06 (HTML "Request Rejected" pages).
  Because TMview coverage is also represented in WIPO's database through EM/EU and national-office records, the EU
  hits below come from WIPO; **this gap remains a limitation to close with a manual TMview check before filing**.
- npm, PyPI, crates.io, the official MCP Registry, GitHub and RDAP domain records, using the exact URLs in the
  package/domain tables below.

This is a knockout search: it is designed to find obvious conflicts. It is not a legal clearance search, does not use a
trademark attorney's similarity judgment, does not cover unregistered/common-law use comprehensively, and must not be
treated as legal advice.

## Principal findings

1. **No exact USPTO hit for `EPIORA`** in any class. No exact `EPIORA` hit in classes 9, 42 or 44 in WIPO.
2. **Two exact out-of-class `EPIORA` applications were found:** a pending Mexican class-3 application in WIPO and a
   pending Indian class-3 application visible in third-party IP India search results. Neither overlaps software or
   health services directly, but both are exact-word hits.
3. **Close variants are crowded in overlapping classes.** `EPIONA` has live class 42/44 registrations; `EPIONE` has
   live registrations in classes 9, 42 and 44, including medical/software uses; `EPION` has live class 42 software/IT
   registrations; `EPIOS` has live medical-service registrations. These are the main knockout risks because Epiora is
   health-data software.
4. **Package and domain availability is good:** npm `epiora`, npm scope `@epiora` (no scoped package found), PyPI
   `epiora`, crates.io `epiora`, the MCP Registry search for `epiora`, and `epiora.org`, `epiora.io` and `epiora.app`
   all appeared unregistered/unpublished on 2026-12-06.
5. **GitHub exact organization is effectively unavailable:** `/orgs/epiora` does not exist, but the user account
   `EPIORA` exists (created 2026-07-18). GitHub account names are case-insensitive for uniqueness, so a new `epiora`
   organization should not be assumed available. `epiora-project`, `epiorahq` and `epiora-app` had no user or org hit.

## Exact `EPIORA` trademark hits outside classes 9/42/44

| Mark | Office | Application / serial | Owner | Class | Status | Date | Risk | URL |
|---|---|---|---|---|---|---|---|---|
| EPIORA | MX | 0119853720332 | JUAN PABLO  LÓPEZ CÁZAREZ | 3 | Pending | 2026-10-08 | Moderate | https://branddb.wipo.int/en/ |
| EPIORA | IN (third-party IP India index) | 7920284 | AVLEEN GULATI | 3 | Ready for Examination | 2026-08-11 | Moderate; verify in the official India register | https://www.registerkaro.in/trademark-search/epiora-7920284 |

The Mexican application is in WIPO. The Indian application did **not** appear in the WIPO exact-result set on the same
date; treat the third-party page as a lead requiring official-register verification, not as a primary record.

## USPTO hits in classes 9, 42 or 44

| Mark | Serial | Owner | Class | Status | Filed | Risk | URL |
|---|---|---|---|---|---|---|---|
| EPION | 73122266 | CALIFORNIA LINEAR CIRCUITS, INC. (CORPORATION; CALIFORNIA, USA) | 009 | abandoned/ended | 1977-04-11 | Low | https://tsdr.uspto.gov/#caseNumber=73122266&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPION | 76054103 | EPION CORPORATION (CORPORATION; MASSACHUSETTS, USA); TEL EPION INC. (CORPORATION; DELAWARE, USA) | 042, 007, 040 | cancelled | 2000-05-23 | Low | https://tsdr.uspto.gov/#caseNumber=76054103&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPION | 76054112 | EPION CORPORATION (CORPORATION; MASSACHUSETTS, USA); TEL EPION INC. (CORPORATION; DELAWARE, USA) | 007, 042, 040 | cancelled | 2000-05-23 | Low | https://tsdr.uspto.gov/#caseNumber=76054112&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPIONE | 78921450 | Ourian, Simon (INDIVIDUAL; USA) | 044 | live | 2006-06-30 | High | https://tsdr.uspto.gov/#caseNumber=78921450&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPIONTIS | 79125595 | Precision for Medicine GmbH (LIMITED LIABILITY COMPANY; GERMANY) | 042, 044, 005 | cancelled | 2012-12-17 | Low | https://tsdr.uspto.gov/#caseNumber=79125595&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPIOS | 79281264 | Wyss Center for Bio and Neuro Engineering (Stiftung; SWITZERLAND) | 010, 044 | live | 2020-01-28 | Moderate | https://tsdr.uspto.gov/#caseNumber=79281264&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPIONE | 79284334 | QUANTUM SURGICAL (SOCIÉTÉ PAR ACTIONS SIMPLIFIÉE (SAS); FRANCE) | 042, 009, 041 | live | 2020-02-27 | High | https://tsdr.uspto.gov/#caseNumber=79284334&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPIONE | 79314803 | QUANTUM SURGICAL (Société par actions simplifiée; FRANCE) | 009, 042 | live | 2021-03-04 | High | https://tsdr.uspto.gov/#caseNumber=79314803&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPIONICS | 85095782 | Epionics Medical GmbH (CORPORATION; GERMANY) | 044, 009, 010 | cancelled | 2010-07-29 | Low | https://tsdr.uspto.gov/#caseNumber=85095782&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPIOMED | 85183120 | Epiomed Therapeutics, Inc. (CORPORATION; DELAWARE, USA) | 042 | cancelled | 2010-11-23 | Low | https://tsdr.uspto.gov/#caseNumber=85183120&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPIONE HEALTH | 85932341 | Epione Health, Inc. (CORPORATION; GEORGIA, USA) | 035, 009, 042 | abandoned/ended | 2013-05-15 | Low | https://tsdr.uspto.gov/#caseNumber=85932341&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPIOSCOPY | 86784841 | Episurf IP- Management AB (aktiebolag (ab); SWEDEN) | 009, 010, 042, 044 | cancelled | 2015-10-12 | Low | https://tsdr.uspto.gov/#caseNumber=86784841&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPIO DATA | 86816575 | EPIO DATA, LLC (LIMITED LIABILITY COMPANY; NORTH CAROLINA, USA) | 035, 042 | cancelled | 2015-11-11 | Low | https://tsdr.uspto.gov/#caseNumber=86816575&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPIOM | 87357319 | Epiom, PLLC (LIMITED LIABILITY PARTNERSHIP; TEXAS, USA) | 005, 010, 044 | live | 2017-03-03 | Moderate | https://tsdr.uspto.gov/#caseNumber=87357319&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPION | 87640697 | EpiOn, LLC (LIMITED LIABILITY COMPANY; TENNESSEE, USA) | 035, 042 | live | 2017-10-11 | High | https://tsdr.uspto.gov/#caseNumber=87640697&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPION HEALTH | 88008238 | Epion Health, Inc. (CORPORATION; DELAWARE, USA) | 042 | cancelled | 2018-06-20 | Low | https://tsdr.uspto.gov/#caseNumber=88008238&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPION HEALTH | 88061637 | Epion Health, Inc. (CORPORATION; DELAWARE, USA); REVSPRING, INC.  (CORPORATION; DELAWARE, USA) | 009 | live | 2018-08-01 | Moderate | https://tsdr.uspto.gov/#caseNumber=88061637&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPIONEER | 88087846 | Zheng,ZhenJie (INDIVIDUAL; CHINA) | 009 | abandoned/ended | 2018-08-22 | Low | https://tsdr.uspto.gov/#caseNumber=88087846&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPIONE | 88407563 | The Prometheus Group of New Hampshire, Limited (CORPORATION; NEW HAMPSHIRE, USA) | 009 | abandoned/ended | 2019-04-29 | Low | https://tsdr.uspto.gov/#caseNumber=88407563&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPIONTIS ID | 88555096 | Precision Medicine Group, LLC (LIMITED LIABILITY COMPANY; DELAWARE, USA) | 042, 044 | live | 2019-07-31 | Moderate | https://tsdr.uspto.gov/#caseNumber=88555096&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EE PRECISION EPIONTISID | 88555103 | Precision Medicine Group, LLC (LIMITED LIABILITY COMPANY; DELAWARE, USA) | 044, 042 | live | 2019-07-31 | Moderate | https://tsdr.uspto.gov/#caseNumber=88555103&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPIONEMD | 97070064 | EpioneMD LLC (LIMITED LIABILITY COMPANY; WYOMING, USA) | 044, 041 | live | 2021-10-12 | Moderate | https://tsdr.uspto.gov/#caseNumber=97070064&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPIONE TELEMED | 98358948 | Epione Telemed, LLC (LIMITED LIABILITY COMPANY; VIRGINIA, USA) | 044 | abandoned/ended | 2024-01-16 | Low | https://tsdr.uspto.gov/#caseNumber=98358948&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPION | 98528698 | EpiOn, LLC (LIMITED LIABILITY COMPANY; Tennessee, USA) | 035, 042 | live | 2024-05-01 | High | https://tsdr.uspto.gov/#caseNumber=98528698&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPION AESTHETICS & WELLNESS | 98697984 | EPION LLC (LIMITED LIABILITY COMPANY; Oregon, USA) | 035, 041, 044 | abandoned/ended | 2024-08-14 | Low | https://tsdr.uspto.gov/#caseNumber=98697984&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPIOXACARECONNECT | 99415437 | Glaukos Corporation (CORPORATION; Delaware, USA) | 044, 042 | live | 2025-09-26 | Moderate | https://tsdr.uspto.gov/#caseNumber=99415437&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPIONESPINE | 99732523 | SYNAPSE LINKS LLC (LIMITED LIABILITY COMPANY; Texas, USA) | 044 | live | 2026-03-30 | Moderate | https://tsdr.uspto.gov/#caseNumber=99732523&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPIONCO | 99765222 | VentiraDx Inc. (CORPORATION; Massachusetts, USA) | 005, 044 | live | 2026-04-15 | Moderate | https://tsdr.uspto.gov/#caseNumber=99765222&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |

## WIPO Global Brand Database hits in classes 9, 42 or 44

Counts before exact post-filtering:

| Search term | Raw database results | Exact normalized-mark hits | Exact hits in class 9/42/44 |
|---|---:|---:|---:|
| `epiora` | 1 | 1 | 0 |
| `epior` | 6 | 6 | 0 |
| `epiona` | 17 | 12 | 2 |
| `epione` | 105 | 62 | 27 |
| `epion` | 81 | 57 | 18 |
| `epios` | 27 | 21 | 12 |
| `epi ora` | 0 | 0 | 0 |

Rows below are the exact normalized-mark hits that overlap class 9, 42 or 44. `EM` is the EUIPO/EU trade-mark office
code used by WIPO; `WO` is an international registration.

| Mark | Office | Application / serial | Owner | Class | Status | Date | Risk | URL |
|---|---|---|---|---|---|---|---|---|
| EPIONA | CH | 14691/2025 | EPIONA Beteiligungen AG | 35, 36, 41, 42, 44 | Registered | 2025-10-01 | High | https://branddb.wipo.int/en/ |
| EPIONA | WO | WO500000001937815 | EPIONA Beteiligungen AG | 35, 36, 41, 42, 44 | Registered | 2026-03-31 | High | https://branddb.wipo.int/en/ |
| EPIONE | FR | 4634514 | H&P HYGIÈNE & PRÉVENTION | 37, 40, 41, 42, 45 | Registered | 2020-03-24 | High | https://branddb.wipo.int/en/ |
| EPIONE | GB | UK00801527717 | QUANTUM SURGICAL | 9, 10, 42 | Registered | 2020-02-27 | High | https://branddb.wipo.int/en/ |
| EPIONE | US | 79284334 | QUANTUM SURGICAL; QUANTUM SURGICAL | 42, 41, 9 | Registered | 2020-02-27 | High | https://branddb.wipo.int/en/ |
| EPIONE | BR | 919657362 | AZEVEDO & PALANDRI SERVIÇOS MÉDICOS | 44 | Registered | 2020-05-06 | High | https://branddb.wipo.int/en/ |
| EPIONE | FR | 5090738 | EAU | 42 | Registered | 2024-10-16 | High | https://branddb.wipo.int/en/ |
| EPIONE | WO | WO500000001466606 | Ourian, Simon | 44 | Registered | 2019-04-12 | High | https://branddb.wipo.int/en/ |
| EPIONE | FR | 3688496 | DE SINGLY Vincent, Agissant pour le compte de la société EPIONE en cours de formation | 5, 10, 28, 44 | Expired | 2009-11-03 | Low | https://branddb.wipo.int/en/ |
| EPIONE | FR | 4440767 | QSP-SYSTEMS | 9, 42 | Registered | 2018-03-27 | High | https://branddb.wipo.int/en/ |
| Epione | GB | UK00002568459 | The Epione Clinic | 10, 44 | Registered | 2011-01-06 | High | https://branddb.wipo.int/en/ |
| EPIONE | WO | WO500000001354367 | Ourian, Simon | 44 | Registered | 2017-04-13 | High | https://branddb.wipo.int/en/ |
| EPIONE | MG | MG/M/2009/779 | SHAIKH Azrad Didier | 5, 35, 44 | Registered | 2009-12-02 | High | https://branddb.wipo.int/en/ |
| EPIONE | ES | M3538086 | JORGE GARRIDO BLAZQUEZ | 44 | Registered | 2014-12-01 | High | https://branddb.wipo.int/en/ |
| Epione | AU | 1967217 | EPIONE ADVISORY PTY LIMITED | 35, 44 | Registered | 2018-11-06 | High | https://branddb.wipo.int/en/ |
| Epione | IN | 4974784 | DISHA MEHTA | 9 | Registered | 2021-05-16 | High | https://branddb.wipo.int/en/ |
| EPIONE | GB | UK00801466606 | Ourian, Simon | 44 | Registered | 2019-04-12 | High | https://branddb.wipo.int/en/ |
| EPIONE | ES | M3562134 | JORGE GARRIDO BLAZQUEZ | 44 | Registered | 2015-05-15 | High | https://branddb.wipo.int/en/ |
| EPIONE | FR | 4620898 | QUANTUM SURGICAL | 9, 10, 42 | Registered | 2020-02-05 | High | https://branddb.wipo.int/en/ |
| Epione | IN | 4974788 | DISHA MEHTA | 9 | Registered | 2021-05-16 | High | https://branddb.wipo.int/en/ |
| Epione | WO | WO500000001600041 | QUANTUM SURGICAL | 9, 10, 42 | Registered | 2021-03-04 | High | https://branddb.wipo.int/en/ |
| EPIONE | WO | WO500000001527717 | QUANTUM SURGICAL | 9, 10, 41, 42 | Registered | 2020-02-27 | High | https://branddb.wipo.int/en/ |
| EPIONE | US | 78921450 | Ourian, Simon; Ourian, Simon | 44 | Registered | 2006-06-30 | High | https://branddb.wipo.int/en/ |
| EPIONE | FR | 3543849 | QSP SYSTEMS SAS | 9, 42 | Expired | 2007-12-12 | Low | https://branddb.wipo.int/en/ |
| EPIONE | US | 88407563 | The Prometheus Group of New Hampshire, Limited | 9 | Ended | 2019-04-29 | Low | https://branddb.wipo.int/en/ |
| Epione | JP | 2017-035186 | 株式会社リクルート | 9, 35, 42, 44 | Registered | 2017-03-16 | High | https://branddb.wipo.int/en/ |
| EPIONE | US | 79314803 | QUANTUM SURGICAL; QUANTUM SURGICAL | 9, 42 | Registered | 2021-03-04 | High | https://branddb.wipo.int/en/ |
| Epione | FR | 4687599 | QUANTUM SURGICAL | 9, 10, 42 | Registered | 2020-10-01 | High | https://branddb.wipo.int/en/ |
| EPIONE | FR | 5260688 | MOIZAN | 14, 18, 44 | Registered | 2026-05-21 | High | https://branddb.wipo.int/en/ |
| epion | DE | 305738100 | epion GmbH | 42, 35 | Expired | 2005-12-08 | Low | https://branddb.wipo.int/en/ |
| EPION | US | 76054103 | EPION CORPORATION | 7, 40, 42 | Ended | 2000-05-23 | Low | https://branddb.wipo.int/en/ |
| EPION | US | 98528698 | EpiOn, LLC; EpiOn, LLC | 35, 42 | Registered | 2024-05-01 | Moderate | https://branddb.wipo.int/en/ |
| epion | UA | m201927556 | Пухальський Андрій Сергійович | 44 | Registered | 2019-10-03 | Moderate | https://branddb.wipo.int/en/ |
| EPION | IN | 4575157 | NINAD JAGANNATH SHINDE | 9 | Registered | 2020-07-18 | Moderate | https://branddb.wipo.int/en/ |
| EPION | EM | 001959576 | Tel Epion Inc. | 7, 40, 42 | Expired | 2000-11-17 | Low | https://branddb.wipo.int/en/ |
| EPION | US | 76054112 | EPION CORPORATION | 7, 40, 42 | Ended | 2000-05-23 | Low | https://branddb.wipo.int/en/ |
| EPION | US | 87640697 | EpiOn, LLC; EpiOn, LLC | 35, 42 | Registered | 2017-10-11 | Moderate | https://branddb.wipo.int/en/ |
| EPION | KR | 4520000003748 | 주식회사 에피온 | 35, 37, 38, 42 | Expired | 2000-07-31 | Low | https://branddb.wipo.int/en/ |
| EPION | JP | 1995-076244 | 富士フイルム株式会社 | 9 | Expired | 1995-07-26 | Low | https://branddb.wipo.int/en/ |
| EPION | JP | 2000-118830 | テル エピオン インク | 7, 40, 42 | Expired | 2000-11-01 | Low | https://branddb.wipo.int/en/ |
| EPION | KR | 4020170019156 | 한국동서발전(주) | 42 | Registered | 2017-02-14 | Moderate | https://branddb.wipo.int/en/ |
| EPION | GB | UK00909933243 | Linde Material Handling GmbH | 7, 9, 12 | Expired | 2011-05-02 | Low | https://branddb.wipo.int/en/ |
| EPION | JP | 2000-118829 | テル エピオン インク | 42, 7, 40 | Expired | 2000-11-01 | Low | https://branddb.wipo.int/en/ |
| EPION | SG | 40202318551Y | EPION PTE. LTD. | 3, 5, 44 | Registered | 2023-08-21 | Moderate | https://branddb.wipo.int/en/ |
| epion | EM | 001961259 | Tel Epion Inc. | 7, 40, 42 | Expired | 2000-11-17 | Low | https://branddb.wipo.int/en/ |
| EPION | ID | D001997010335 | FUJI PHOTO FILM CO., LTD. | 9 | Expired | 1997-06-02 | Low | https://branddb.wipo.int/en/ |
| EPION | EM | 009933243 | Linde Material Handling GmbH | 7, 9, 12 | Expired | 2011-05-02 | Low | https://branddb.wipo.int/en/ |
| epios | DK | VA 2003 01288 | Pfizer ApS | 9, 41, 44 | Expired | 2003-04-02 | Low | https://branddb.wipo.int/en/ |
| EPIOS | AU | 2550165 | Emma Rees-Raaijmakers | 9, 41 | Registered | 2025-05-25 | Moderate | https://branddb.wipo.int/en/ |
| EPIOS | FR | 3960882 | EPIOS ETANCHEITE PAR INJECTION OU SURFACAGE, Société par actions simplifiée | 37, 40, 42 | Registered | 2012-11-14 | Moderate | https://branddb.wipo.int/en/ |
| EPIOS | GB | UK00801520661 | Wyss Center for Bio and Neuro Engineering | 10, 44 | Registered | 2020-01-28 | Moderate | https://branddb.wipo.int/en/ |
| EPIOS | WO | WO500000001520661 | Wyss Center for Bio and, Neuro Engineering | 10, 44 | Registered | 2020-01-28 | Moderate | https://branddb.wipo.int/en/ |
| EPIOS | US | 79281264 | Wyss Center for Bio and Neuro Engineering; Wyss Center for Bio and Neuro Engineering | 44, 10 | Registered | 2020-01-28 | Moderate | https://branddb.wipo.int/en/ |
| Epios | AU | 2343741 | Adina Blaj | 44 | Ended | 2023-03-22 | Low | https://branddb.wipo.int/en/ |
| EPIOS | IL | 326198 | Wyss Center for Bio and Neuro Engineering | 10, 44 | Registered | 2020-01-28 | Moderate | https://branddb.wipo.int/en/ |
| EPIOS | GB | UK00004452258 | Jarvis Aesthetics LTD | 44 | Pending | 2026-09-28 | Moderate | https://branddb.wipo.int/en/ |
| EPIOS | AU | 2076628 | Wyss Center for Bio and  Neuro Engineering | 10, 44 | Registered | 2020-01-28 | Moderate | https://branddb.wipo.int/en/ |
| EPIOS | CA | 2018339 | Wyss Center for Bio and Neuro Engineering | 10, 44 | Registered | 2020-01-28 | Moderate | https://branddb.wipo.int/en/ |
| EPIOS | CH | 16954/2019 | Wyss Center for Bio and Neuro Engineering | 10, 44 | Registered | 2019-12-20 | Moderate | https://branddb.wipo.int/en/ |

## Package registries, MCP Registry, GitHub and domains

| Name / query | Result on 2026-12-06 | URL |
|---|---|---|
| npm package `epiora` | 404 not found; npm search for `epiora` returned 0 objects | https://registry.npmjs.org/epiora |
| npm scope `@epiora` | no `@epiora/cli` or `@epiora/tools` package found; scopes are not reserved until first publish | https://registry.npmjs.org/@epiora%2Fcli |
| PyPI `epiora` | 404 not found in JSON and simple indexes | https://pypi.org/pypi/epiora/json |
| crates.io `epiora` | 404 not found; search returned 0 crates | https://crates.io/api/v1/crates/epiora |
| MCP Registry search `epiora` | 0 servers | https://registry.modelcontextprotocol.io/v0/servers?search=epiora&version=latest&limit=100 |
| GitHub org `epiora` | `/orgs/epiora` 404, but user `EPIORA` exists (created 2026-07-18), so exact-name availability should not be assumed | https://github.com/EPIORA |
| GitHub org/user `epiora-project` | no user or org hit | https://github.com/epiora-project |
| GitHub org/user `epiorahq` | no user or org hit | https://github.com/epiorahq |
| `epiora.org` | RDAP 404/not found — appears unregistered | https://rdap.org/domain/epiora.org |
| `epiora.io` | RDAP 404/not found — appears unregistered | https://rdap.org/domain/epiora.io |
| `epiora.app` | RDAP 404/not found — appears unregistered | https://rdap.org/domain/epiora.app |
| `epiora-project.org` / `.io` | RDAP 404/not found — appears unregistered | https://rdap.org/domain/epiora-project.org |
| `epiorahq.org` / `.io` | RDAP 404/not found — appears unregistered | https://rdap.org/domain/epiorahq.org |

## Risk assessment and recommendation

The exact word `EPIORA` is not occupied in the requested software/health-service classes in the searched USPTO/WIPO
records, and all three exact domains plus the package names appear available. That supports continuing with **Epiora**
as the product name **only with owner acceptance of a moderate trademark risk** and a manual TMview/legal check before
public listing. The risk is not zero: exact class-3 applications exist in Mexico and India, and the crowded
`EPIONA`/`EPIONE`/`EPION`/`EPIOS` families include live software, IT, medical and health-service registrations in the
US, EU/EUIPO member offices, the UK, Switzerland, France, Australia and international registrations.

Recommended naming package if the owner accepts that risk:

- Product name: **Epiora**
- npm scope: **`@epiora`**, packages `@epiora/tools`, `@epiora/mcp`, `@epiora/cli` (publish the first scoped package promptly)
- Binary/CLI: **`epiora`**
- Domain: **`epiora.org`** (register `.io` and `.app` defensively if budget allows)
- MCP Registry server name: **`org.epiora/mcp`** (reverse-DNS form)
- Hosted endpoint URL: **`https://epiora.org/mcp`**
- GitHub organization: **`epiora-project`** rather than exact `epiora`, because the `EPIORA` user already exists

Fallback if the owner wants lower naming risk or exact social-name consistency: use **Epiora** as the product name but
**`@epiora-project`** as the npm scope, **`epiora-project.org`** as the public domain, **`org.epiora-project/mcp`** as
the MCP Registry name, and **`epiora-project`** as the GitHub organization. This fallback is less elegant but avoids
depending on the contested/exact GitHub handle. A full rename away from Epiora is **not** forced by this knockout
search, but it remains the lowest-risk option if legal review rates the EPIONE/EPION families as confusingly close.

## Immediate owner actions required by D1

1. Decide whether to accept the moderate `Epiora` risk or use the fallback naming package.
2. Run or commission a manual TMview/professional trademark check before filing or directory submission.
3. Register the chosen domain(s), create the npm scope by the first publish, and reserve the chosen GitHub organization.
4. Write the final values into `docs/decisions.md` under `### v1.2 Task 1 — names (D1)`.
