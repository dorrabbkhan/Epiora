# D1 knockout search — Epiora and close variants

**Date:** 2026-12-06 (UTC) · **Feeds:** `docs/decisions.md` section `### v1.2 Task 1 — names (D1)` ·
**Scope:** knockout search only, **not legal clearance** and not a freedom-to-operate opinion.

## Method and limits

Searched `EPIORA` and the close variants `EPIOR`, `EPIONA`, `EPIONE`, `EPION`, `EPIOS` and `EPI ORA` — the exact
prefix, one-vowel/end-letter substitutions and deletions that are visually or phonetically close to `EPIORA` — in the
classes requested by the plan: Nice classes 9 (software), 42 (software services) and 44 (medical/health services).

Sources searched on 2026-12-06:

- USPTO Trademark Search (`https://tmsearch.uspto.gov/`, public search endpoint). Field-tag exact probes
  `WM:epiora` and `WM:"epi ora"`: **0 hits each**. A broader `WM:epio*` word-mark scan returned 72 records;
  every one in class 9, 42 or 44 is listed below.
- EUIPO/TMview (`https://www.tmdn.org/tmview/`), through the UI-backed `POST /tmview/api/search/results` endpoint.
  A same-day targeted run returned HTTP 200 JSON for the six single-word variants, was paginated at 100 rows per page,
  and is the source of the TMview counts and rows below. The endpoint is unstable for this client/network: repeating
  the exact probe in this fix session returned an edge redirect with an empty body (the exact command and response are
  in "Evidence commands" below). `EPI ORA` reached the backend in the first successful-access run but returned HTTP 500,
  so TMview has no usable count for that one variant. TMview is a federated search tool, not the legal register of every
  participating office.
- WIPO Global Brand Database (`https://branddb.wipo.int/en/`). Exact-name queries were paginated at 100 rows per page.
  The table below post-filters the database's result set to records whose normalized word mark exactly equals a searched
  variant and that overlap class 9, 42 or 44. Compound marks (for example `EPION HEALTH`) are counted in the raw result
  counts but are not treated as exact hits. WIPO says the database is not a real-time display of all global trademarks;
  its coverage and update lag differ by office.
- npm, PyPI, crates.io, the official MCP Registry, GitHub and RDAP domain records, using the exact URLs in the
  package/domain tables below.

Normalization for the exact post-filter is case-, space- and punctuation-insensitive alphanumeric comparison. Rows are
deduplicated by office plus application/registration number; the Canadian `EPIOS` record appears as `2018339-00` in
TMview and `2018339` in WIPO and is counted once. TMview and WIPO sometimes use different ST.13 encodings for the same
national record; both source-specific identifiers are shown where they differ. For `WO` rows, the number column is the
international registration number and the ST.13 identifier is separate, as required.

## Knockout risk rubric

All trademark tables use the same knockout-proximity rubric. It is not a legal confusion assessment:

- **Low** — dead, expired, cancelled, abandoned or ended records, whatever their mark or class.
- **High** — live, pending or filed exact normalized `EPIONA` or `EPIONE` records overlapping class 9, 42 or 44.
  These are same-length near-neighbours of `EPIORA`: `EPIONA` differs by one letter and `EPIONE` only in the final
  consonant/vowel pair.
- **Moderate** — live, pending or filed exact normalized `EPION` or `EPIOS` records overlapping class 9, 42 or 44;
  live, pending or filed compound/extended `epio*` marks overlapping those classes; and exact `EPIORA` records outside
  those classes. `EPION`/`EPIOS` are shorter near-neighbours and the compound/extended marks are less close than exact
  variants.

This is a knockout search: it is designed to find obvious conflicts. It is not a legal clearance search, does not use a
trademark attorney's similarity judgment, does not cover unregistered/common-law use comprehensively, and must not be
treated as legal advice.

## Principal findings

1. **No exact USPTO hit for `EPIORA` or the spaced variant `EPI ORA`** in any class. No exact `EPIORA` hit in classes
   9, 42 or 44 in the TMview/WIPO records searched.
2. **Two exact out-of-class `EPIORA` applications were found:** a filed Mexican class-3 application and a pending
   Indian class-3 application visible in third-party IP India search results. Neither overlaps software or health
   services directly, but both are exact-word hits.
3. **Close variants are crowded in overlapping classes.** After deduplication, the TMview+WIPO union contains
   **71 exact-variant records overlapping class 9, 42 or 44**: `EPIONA` 2, `EPIONE` 32, `EPION` 25 and `EPIOS` 12.
   `EPIONE` is the densest family: 29 of its 32 union rows are registered, including software, medical and health-service
   registrations. These are the main knockout risks because Epiora is health-data software.
4. **Package and domain availability is good but not proof of future availability:** npm `epiora`, the `@epiora` and
   `@epiora-project` organization probes, PyPI `epiora`, crates.io `epiora`, the MCP Registry search for `epiora`, and
   `epiora.org`, `epiora.io` and `epiora.app` all appeared unregistered/unpublished on 2026-12-06. npm scopes are
   user/organization namespaces, so the 404 organization probe is stronger than absence of packages but still does not
   exclude a reserved, suspended or otherwise held name.
5. **GitHub exact organization is effectively unavailable:** `/orgs/epiora` does not exist, but the user account
   `EPIORA` exists (created 2026-07-18). GitHub account names are case-insensitive for uniqueness, so a new `epiora`
   organization should not be assumed available. `epiora-project`, `epiorahq` and `epiora-app` had no user or org hit.

## Exact `EPIORA` trademark hits outside classes 9/42/44

| Mark | Office | Application / serial | Owner | Class | Status | Date | Risk | URL |
|---|---|---|---|---|---|---|---|---|
| EPIORA | MX | 3720332 | JUAN PABLO LÓPEZ CÁZAREZ | 3 | Filed | 2026-10-08 | Moderate | http://tmview.impi.gob.mx:8080/trademark/data/MX501985013720332 |
| EPIORA | IN (third-party IP India index) | 7920284 | AVLEEN GULATI | 3 | Ready for Examination | 2026-08-11 | Moderate; verify in the official India register | https://www.registerkaro.in/trademark-search/epiora-7920284 |

The Mexican application is in TMview and WIPO. Its IMPI/TMview XML record shows `<ApplicationNumber>3720332</ApplicationNumber>`,
`<ApplicationDate>2026-10-08</ApplicationDate>` and `<MarkCurrentStatusCode>Filed</MarkCurrentStatusCode>`; the earlier
WIPO ST.13-derived application number and pending status were wrong for this table. The Indian application did **not**
appear in the WIPO exact-result set on the same date; treat the third-party page as a lead requiring official-register
verification, not as a primary record.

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
| EPION | 87640697 | EpiOn, LLC (LIMITED LIABILITY COMPANY; TENNESSEE, USA) | 035, 042 | live | 2017-10-11 | Moderate | https://tsdr.uspto.gov/#caseNumber=87640697&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPION HEALTH | 88008238 | Epion Health, Inc. (CORPORATION; DELAWARE, USA) | 042 | cancelled | 2018-06-20 | Low | https://tsdr.uspto.gov/#caseNumber=88008238&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPION HEALTH | 88061637 | Epion Health, Inc. (CORPORATION; DELAWARE, USA); REVSPRING, INC.  (CORPORATION; DELAWARE, USA) | 009 | live | 2018-08-01 | Moderate | https://tsdr.uspto.gov/#caseNumber=88061637&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPIONEER | 88087846 | Zheng,ZhenJie (INDIVIDUAL; CHINA) | 009 | abandoned/ended | 2018-08-22 | Low | https://tsdr.uspto.gov/#caseNumber=88087846&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPIONE | 88407563 | The Prometheus Group of New Hampshire, Limited (CORPORATION; NEW HAMPSHIRE, USA) | 009 | abandoned/ended | 2019-04-29 | Low | https://tsdr.uspto.gov/#caseNumber=88407563&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPIONTIS ID | 88555096 | Precision Medicine Group, LLC (LIMITED LIABILITY COMPANY; DELAWARE, USA) | 042, 044 | live | 2019-07-31 | Moderate | https://tsdr.uspto.gov/#caseNumber=88555096&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EE PRECISION EPIONTISID | 88555103 | Precision Medicine Group, LLC (LIMITED LIABILITY COMPANY; DELAWARE, USA) | 044, 042 | live | 2019-07-31 | Moderate | https://tsdr.uspto.gov/#caseNumber=88555103&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPIONEMD | 97070064 | EpioneMD LLC (LIMITED LIABILITY COMPANY; WYOMING, USA) | 044, 041 | live | 2021-10-12 | Moderate | https://tsdr.uspto.gov/#caseNumber=97070064&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPIONE TELEMED | 98358948 | Epione Telemed, LLC (LIMITED LIABILITY COMPANY; VIRGINIA, USA) | 044 | abandoned/ended | 2024-01-16 | Low | https://tsdr.uspto.gov/#caseNumber=98358948&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPION | 98528698 | EpiOn, LLC (LIMITED LIABILITY COMPANY; Tennessee, USA) | 035, 042 | live | 2024-05-01 | Moderate | https://tsdr.uspto.gov/#caseNumber=98528698&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPION AESTHETICS & WELLNESS | 98697984 | EPION LLC (LIMITED LIABILITY COMPANY; Oregon, USA) | 035, 041, 044 | abandoned/ended | 2024-08-14 | Low | https://tsdr.uspto.gov/#caseNumber=98697984&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPIOXACARECONNECT | 99415437 | Glaukos Corporation (CORPORATION; Delaware, USA) | 044, 042 | live | 2025-09-26 | Moderate | https://tsdr.uspto.gov/#caseNumber=99415437&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPIONESPINE | 99732523 | SYNAPSE LINKS LLC (LIMITED LIABILITY COMPANY; Texas, USA) | 044 | live | 2026-03-30 | Moderate | https://tsdr.uspto.gov/#caseNumber=99732523&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |
| EPIONCO | 99765222 | VentiraDx Inc. (CORPORATION; Massachusetts, USA) | 005, 044 | live | 2026-04-15 | Moderate | https://tsdr.uspto.gov/#caseNumber=99765222&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch |

## TMview and WIPO exact-hit counts in classes 9, 42 or 44

The raw counts are not directly comparable: TMview `criteria:"C"` is a contains search, while the WIPO query begins as
an exact-name search. Both result sets were post-filtered with the same normalized exact-mark test. `—` means no usable
count exists.

| Search term | TMview raw results | TMview exact hits | TMview exact in 9/42/44 | WIPO raw results | WIPO exact hits | WIPO exact in 9/42/44 | Deduped union in 9/42/44 |
|---|---:|---:|---:|---:|---:|---:|---:|
| `epiora` | 1 | 1 | 0 | 1 | 1 | 0 | 0 |
| `epior` | 27 | 4 | 0 | 6 | 6 | 0 | 0 |
| `epiona` | 25 | 9 | 2 | 17 | 12 | 2 | 2 |
| `epione` | 211 | 71 | 28 | 105 | 62 | 27 | 32 |
| `epion` | 609 | 49 | 20 | 81 | 57 | 18 | 25 |
| `epios` | 200 | 13 | 9 | 27 | 21 | 12 | 12 |
| `epi ora` | HTTP 500 | — | — | 0 | 0 | 0 | 0 in WIPO; TMview not independently confirmed |

## TMview+WIPO union: exact normalized-mark hits in classes 9, 42 or 44

Rows are deduplicated as described above. `T` links are TMview detail routes; `W` links are WIPO record routes. Where a
row is present in only one source, the missing source did not return that exact record in the completed exact-hit set;
this is a coverage limitation, not proof that the record is absent from that database today. Risk labels use the rubric
in "Knockout risk rubric" above.

| Mark | Office | Application / registration | Owner | Classes | Status | Date | Risk | ST.13 | Evidence |
|---|---|---|---|---|---|---|---|---|---|
| EPIONA | CH | 14691/2025 | EPIONA Beteiligungen AG | 35, 36, 41, 42, 44 | Registered | 2025-10-01 | High | CH502025000014691 | [T](https://www.tmdn.org/tmview/#/tmview/detail/CH502025000014691) [W](https://branddb.wipo.int/en/brand/CH502025000014691) |
| EPIONA | WO | 1937815 | EPIONA Beteiligungen AG | 35, 36, 41, 42, 44 | Registered | 2026-03-31 | High | WO500000001937815 | [T](https://www.tmdn.org/tmview/#/tmview/detail/WO500000001937815) [W](https://branddb.wipo.int/en/brand/WO500000001937815) |
| EPIONE | AR | 4701740 | BOURGUET GUILLERMO JORGE 100,00% | 44 | Registered | 2026-04-27 | High | AR500000004701740 | [T](https://www.tmdn.org/tmview/#/tmview/detail/AR500000004701740) |
| Epione | AU | 1967217 | EPIONE ADVISORY PTY LIMITED | 35, 44 | Registered | 2018-11-06 | High | AU500000001967217 / AU502018001967217 | [T](https://www.tmdn.org/tmview/#/tmview/detail/AU500000001967217) [W](https://branddb.wipo.int/en/brand/AU502018001967217) |
| EPIONE | BR | 919657362 | AZEVEDO & PALANDRI SERVIÇOS MÉDICOS | 44 | Registered | 2020-05-06 | High | BR500000919657362 | [T](https://www.tmdn.org/tmview/#/tmview/detail/BR500000919657362) [W](https://branddb.wipo.int/en/brand/BR500000919657362) |
| EPIONE | CN | 66268181 | 康坦手术股份有限公司 QUANTUM SURGICAL SAS | 42 | Registered | 2022-07-29 | High | CN500006626818142 | [T](https://www.tmdn.org/tmview/#/tmview/detail/CN500006626818142) |
| EPIONE | CN | 66281915 | 康坦手术股份有限公司 QUANTUM SURGICAL SAS | 9 | Registered | 2022-07-29 | High | CN500006628191509 | [T](https://www.tmdn.org/tmview/#/tmview/detail/CN500006628191509) |
| EPIONE | CN | 68985689 | 康坦手术股份有限公司 QUANTUM SURGICAL SAS | 42 | Registered | 2022-12-24 | High | CN500006898568942 | [T](https://www.tmdn.org/tmview/#/tmview/detail/CN500006898568942) |
| EPIONE | ES | M3538086 | JORGE GARRIDO BLAZQUEZ | 44 | Registered | 2014-12-01 | High | ES500000003538086 / ES5020140M3538086 | [T](https://www.tmdn.org/tmview/#/tmview/detail/ES500000003538086) [W](https://branddb.wipo.int/en/brand/ES5020140M3538086) |
| EPIONE | ES | M3562134 | JORGE GARRIDO BLAZQUEZ | 44 | Registered | 2015-05-15 | High | ES500000003562134 / ES5020150M3562134 | [T](https://www.tmdn.org/tmview/#/tmview/detail/ES500000003562134) [W](https://branddb.wipo.int/en/brand/ES5020150M3562134) |
| EPIONE | FR | 3543849 | QSP SYSTEMS SAS | 9, 42 | Expired | 2007-12-12 | Low | FR500000003543849 / FR502007003543849 | [T](https://www.tmdn.org/tmview/#/tmview/detail/FR500000003543849) [W](https://branddb.wipo.int/en/brand/FR502007003543849) |
| EPIONE | FR | 3688496 | DE SINGLY Vincent, Agissant pour le compte de la société EPIONE en cours de formation | 5, 10, 28, 44 | Expired | 2009-11-03 | Low | FR500000003688496 / FR502009003688496 | [T](https://www.tmdn.org/tmview/#/tmview/detail/FR500000003688496) [W](https://branddb.wipo.int/en/brand/FR502009003688496) |
| EPIONE | FR | 4440767 | QSP-SYSTEMS SAS | 9, 42 | Registered | 2018-03-27 | High | FR500000004440767 / FR502018004440767 | [T](https://www.tmdn.org/tmview/#/tmview/detail/FR500000004440767) [W](https://branddb.wipo.int/en/brand/FR502018004440767) |
| EPIONE | FR | 4620898 | QUANTUM SURGICAL Société par actions simplifiée | 9, 10, 42 | Registered | 2020-02-05 | High | FR500000004620898 / FR502020004620898 | [T](https://www.tmdn.org/tmview/#/tmview/detail/FR500000004620898) [W](https://branddb.wipo.int/en/brand/FR502020004620898) |
| EPIONE | FR | 4634514 | H&P HYGIÈNE & PRÉVENTION Société par actions simplifiée | 37, 40, 41, 42, 45 | Registered | 2020-03-24 | High | FR500000004634514 / FR502020004634514 | [T](https://www.tmdn.org/tmview/#/tmview/detail/FR500000004634514) [W](https://branddb.wipo.int/en/brand/FR502020004634514) |
| Epione | FR | 4687599 | QUANTUM SURGICAL Société par actions simplifiée | 9, 10, 42 | Registered | 2020-10-01 | High | FR500000004687599 / FR502020004687599 | [T](https://www.tmdn.org/tmview/#/tmview/detail/FR500000004687599) [W](https://branddb.wipo.int/en/brand/FR502020004687599) |
| EPIONE | FR | 5090738 | EAU SAS | 42 | Registered | 2024-10-16 | High | FR500000005090738 / FR502024005090738 | [T](https://www.tmdn.org/tmview/#/tmview/detail/FR500000005090738) [W](https://branddb.wipo.int/en/brand/FR502024005090738) |
| EPIONE | FR | 5260688 | Ingrid MOIZAN | 14, 18, 44 | Registered | 2026-05-21 | High | FR500000005260688 / FR502026005260688 | [T](https://www.tmdn.org/tmview/#/tmview/detail/FR500000005260688) [W](https://branddb.wipo.int/en/brand/FR502026005260688) |
| Epione | GB | UK00002568459 | The Epione Clinic | 10, 44 | Registered | 2011-01-06 | High | GB500000002568459 / GB50UK00002568459 | [T](https://www.tmdn.org/tmview/#/tmview/detail/GB500000002568459) [W](https://branddb.wipo.int/en/brand/GB50UK00002568459) |
| EPIONE | GB | UK00801466606 | Ourian, Simon | 44 | Registered | 2019-04-12 | High | GB500000801466606 / GB50UK00801466606 | [T](https://www.tmdn.org/tmview/#/tmview/detail/GB500000801466606) [W](https://branddb.wipo.int/en/brand/GB50UK00801466606) |
| EPIONE | GB | UK00801527717 | QUANTUM SURGICAL | 9, 10, 42 | Registered | 2020-02-27 | High | GB500000801527717 / GB50UK00801527717 | [T](https://www.tmdn.org/tmview/#/tmview/detail/GB500000801527717) [W](https://branddb.wipo.int/en/brand/GB50UK00801527717) |
| Epione | IN | 4974784 | DISHA MEHTA | 9 | Registered | 2021-05-16 | High | IN500000004974784 / IN502021004974784 | [T](https://www.tmdn.org/tmview/#/tmview/detail/IN500000004974784) [W](https://branddb.wipo.int/en/brand/IN502021004974784) |
| Epione | IN | 4974788 | DISHA MEHTA | 9 | Registered | 2021-05-16 | High | IN500000004974788 / IN502021004974788 | [T](https://www.tmdn.org/tmview/#/tmview/detail/IN500000004974788) [W](https://branddb.wipo.int/en/brand/IN502021004974788) |
| Epione | JP | 2017-035186 | 株式会社リクルート | 9, 35, 42, 44 | Registered | 2017-03-16 | High | JP502017000035186 | [W](https://branddb.wipo.int/en/brand/JP502017000035186) |
| EPIONE | MG | MG/M/2009/779 | SHAIKH Azrad Didier | 5, 35, 44 | Registered | 2009-12-02 | High | MG50200900000M779 | [W](https://branddb.wipo.int/en/brand/MG50200900000M779) |
| EPIONE | PL | Z.381814 | EPIONE SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ | 44 | Registered | 2011-02-24 | High | PL500000000381814 | [T](https://www.tmdn.org/tmview/#/tmview/detail/PL500000000381814) |
| EPIONE | US | 78921450 | Ourian, Simon | 44 | Registered | 2006-06-30 | High | US500000078921450 / US502006078921450 | [T](https://www.tmdn.org/tmview/#/tmview/detail/US500000078921450) [W](https://branddb.wipo.int/en/brand/US502006078921450) |
| EPIONE | US | 79284334 | QUANTUM SURGICAL; QUANTUM SURGICAL | 9, 41, 42 | Registered | 2020-02-27 | High | US502020079284334 | [W](https://branddb.wipo.int/en/brand/US502020079284334) |
| EPIONE | US | 79314803 | QUANTUM SURGICAL; QUANTUM SURGICAL | 9, 42 | Registered | 2021-03-04 | High | US502021079314803 | [W](https://branddb.wipo.int/en/brand/US502021079314803) |
| EPIONE | US | 88407563 | The Prometheus Group of New Hampshire, Limited | 9 | Ended | 2019-04-29 | Low | US500000088407563 / US502019088407563 | [T](https://www.tmdn.org/tmview/#/tmview/detail/US500000088407563) [W](https://branddb.wipo.int/en/brand/US502019088407563) |
| EPIONE | WO | 1354367 | Ourian, Simon | 44 | Registered | 2017-04-13 | High | WO500000001354367 | [T](https://www.tmdn.org/tmview/#/tmview/detail/WO500000001354367) [W](https://branddb.wipo.int/en/brand/WO500000001354367) |
| EPIONE | WO | 1466606 | Ourian, Simon | 44 | Registered | 2019-04-12 | High | WO500000001466606 | [T](https://www.tmdn.org/tmview/#/tmview/detail/WO500000001466606) [W](https://branddb.wipo.int/en/brand/WO500000001466606) |
| EPIONE | WO | 1527717 | QUANTUM SURGICAL | 9, 10, 41, 42 | Registered | 2020-02-27 | High | WO500000001527717 | [T](https://www.tmdn.org/tmview/#/tmview/detail/WO500000001527717) [W](https://branddb.wipo.int/en/brand/WO500000001527717) |
| Epione | WO | 1600041 | QUANTUM SURGICAL | 9, 10, 42 | Registered | 2021-03-04 | High | WO500000001600041 | [T](https://www.tmdn.org/tmview/#/tmview/detail/WO500000001600041) [W](https://branddb.wipo.int/en/brand/WO500000001600041) |
| Epion | BX | 1443435 | SenseZo B.V. | 9, 42 | Registered | 2021-05-24 | Moderate | BX500000001443435 | [T](https://www.tmdn.org/tmview/#/tmview/detail/BX500000001443435) |
| epion | DE | 305738100 | epion GmbH | 35, 42 | Expired | 2005-12-08 | Low | DE500000305738100 / DE500000030573810 | [T](https://www.tmdn.org/tmview/#/tmview/detail/DE500000305738100) [W](https://branddb.wipo.int/en/brand/DE500000030573810) |
| EPION | EM | 001959576 | Tel Epion Inc. | 7, 40, 42 | Expired | 2000-11-17 | Low | EM500000001959576 | [T](https://www.tmdn.org/tmview/#/tmview/detail/EM500000001959576) [W](https://branddb.wipo.int/en/brand/EM500000001959576) |
| epion | EM | 001961259 | Tel Epion Inc. | 7, 40, 42 | Expired | 2000-11-17 | Low | EM500000001961259 | [T](https://www.tmdn.org/tmview/#/tmview/detail/EM500000001961259) [W](https://branddb.wipo.int/en/brand/EM500000001961259) |
| EPION | EM | 009933243 | Linde Material Handling GmbH | 7, 9, 12 | Expired | 2011-05-02 | Low | EM500000009933243 | [T](https://www.tmdn.org/tmview/#/tmview/detail/EM500000009933243) [W](https://branddb.wipo.int/en/brand/EM500000009933243) |
| EPION | FI | T200003238 | TURUN PATENTTITOIMISTO OY - ÅBO PATENTBYRÅ AB | 9, 35, 36, 38, 42 | Ended | 2000-10-05 | Low | FI502000000003238 | [T](https://www.tmdn.org/tmview/#/tmview/detail/FI502000000003238) |
| EPION | GB | UK00901959576 | Tel Epion Inc. | 7, 40, 42 | Expired | 2000-11-17 | Low | GB500000901959576 | [T](https://www.tmdn.org/tmview/#/tmview/detail/GB500000901959576) |
| epion | GB | UK00901961259 | Tel Epion Inc. | 7, 40, 42 | Expired | 2000-11-17 | Low | GB500000901961259 | [T](https://www.tmdn.org/tmview/#/tmview/detail/GB500000901961259) |
| EPION | GB | UK00909933243 | Linde Material Handling GmbH | 7, 9, 12 | Expired | 2011-05-02 | Low | GB500000909933243 / GB50UK00909933243 | [T](https://www.tmdn.org/tmview/#/tmview/detail/GB500000909933243) [W](https://branddb.wipo.int/en/brand/GB50UK00909933243) |
| EPION | ID | D001997010335 | FUJI PHOTO FILM CO., LTD. | 9 | Expired | 1997-06-02 | Low | ID501997D00010335 | [W](https://branddb.wipo.int/en/brand/ID501997D00010335) |
| EPION | IN | 4575157 | NINAD JAGANNATH SHINDE | 9 | Registered | 2020-07-18 | Moderate | IN500000004575157 / IN502020004575157 | [T](https://www.tmdn.org/tmview/#/tmview/detail/IN500000004575157) [W](https://branddb.wipo.int/en/brand/IN502020004575157) |
| EPION | JP | 1995-076244 | 富士フイルム株式会社 | 9 | Expired | 1995-07-26 | Low | JP501995000076244 | [W](https://branddb.wipo.int/en/brand/JP501995000076244) |
| EPION | JP | 2000-118829 | テル エピオン インク | 7, 40, 42 | Expired | 2000-11-01 | Low | JP502000000118829 | [W](https://branddb.wipo.int/en/brand/JP502000000118829) |
| EPION | JP | 2000-118830 | テル エピオン インク | 7, 40, 42 | Expired | 2000-11-01 | Low | JP502000000118830 | [W](https://branddb.wipo.int/en/brand/JP502000000118830) |
| EPION | KR | 4020170019156 | 한국동서발전(주) | 42 | Registered | 2017-02-14 | Moderate | KR402017000019156 / KR502017400019156 | [T](https://www.tmdn.org/tmview/#/tmview/detail/KR402017000019156) [W](https://branddb.wipo.int/en/brand/KR502017400019156) |
| EPION | KR | 4520000003748 | 주식회사 에피온 | 35, 37, 38, 42 | Ended (TMview); Expired (WIPO) | 2000-07-31 | Low | KR452000000003748 / KR502000450003748 | [T](https://www.tmdn.org/tmview/#/tmview/detail/KR452000000003748) [W](https://branddb.wipo.int/en/brand/KR502000450003748) |
| EPION | RO | 049832 | BRADUT- Asociaţia familială | 14, 16, 18, 20, 21, 24, 25, 28, 29, 30, 32, 33, 35, 39, 41, 42 | Ended | 1998-02-27 | Low | RO500000000049832 | [T](https://www.tmdn.org/tmview/#/tmview/detail/RO500000000049832) |
| EPION | SG | 40202318551Y | EPION PTE. LTD. | 3, 5, 44 | Registered | 2023-08-21 | Moderate | SG50202300018551Y | [W](https://branddb.wipo.int/en/brand/SG50202300018551Y) |
| epion | TR | 2016-44501 | EPİON SAĞLIK HİZMETLERİ VE TİC.LTD.ŞTİ | 44 | Filed | 2016-05-17 | Moderate | TR502016000044501 | [T](https://www.tmdn.org/tmview/#/tmview/detail/TR502016000044501) |
| epion | UA | m201927556 | Пухальський Андрій Сергійович | 44 | Registered | 2019-10-03 | Moderate | UA50000M201927556 / UA502019000027556 | [T](https://www.tmdn.org/tmview/#/tmview/detail/UA50000M201927556) [W](https://branddb.wipo.int/en/brand/UA502019000027556) |
| EPION | US | 73122266 | CALIFORNIA LINEAR CIRCUITS, INC. | 9 | Ended | 1977-04-11 | Low | US500000073122266 | [T](https://www.tmdn.org/tmview/#/tmview/detail/US500000073122266) |
| EPION | US | 76054103 | TEL EPION INC. | 7, 40, 42 | Ended | 2000-05-23 | Low | US500000076054103 / US502000076054103 | [T](https://www.tmdn.org/tmview/#/tmview/detail/US500000076054103) [W](https://branddb.wipo.int/en/brand/US502000076054103) |
| EPION | US | 76054112 | TEL EPION INC. | 7, 40, 42 | Ended | 2000-05-23 | Low | US500000076054112 / US502000076054112 | [T](https://www.tmdn.org/tmview/#/tmview/detail/US500000076054112) [W](https://branddb.wipo.int/en/brand/US502000076054112) |
| EPION | US | 87640697 | EpiOn, LLC | 35, 42 | Registered | 2017-10-11 | Moderate | US500000087640697 / US502017087640697 | [T](https://www.tmdn.org/tmview/#/tmview/detail/US500000087640697) [W](https://branddb.wipo.int/en/brand/US502017087640697) |
| EPION | US | 98528698 | EpiOn, LLC | 35, 42 | Registered | 2024-05-01 | Moderate | US500000098528698 / US502024098528698 | [T](https://www.tmdn.org/tmview/#/tmview/detail/US500000098528698) [W](https://branddb.wipo.int/en/brand/US502024098528698) |
| EPIOS | AU | 2076628 | Wyss Center for Bio and  Neuro Engineering | 10, 44 | Registered | 2020-01-28 | Moderate | AU502020002076628 | [W](https://branddb.wipo.int/en/brand/AU502020002076628) |
| Epios | AU | 2343741 | Adina Blaj | 44 | Filed (TMview); Ended (WIPO) | 2023-03-22 | Moderate | AU500000002343741 / AU502023002343741 | [T](https://www.tmdn.org/tmview/#/tmview/detail/AU500000002343741) [W](https://branddb.wipo.int/en/brand/AU502023002343741) |
| EPIOS | AU | 2550165 | Emma Rees-Raaijmakers | 9, 41 | Filed (TMview); Registered (WIPO) | 2025-05-25 | Moderate | AU500000002550165 / AU502025002550165 | [T](https://www.tmdn.org/tmview/#/tmview/detail/AU500000002550165) [W](https://branddb.wipo.int/en/brand/AU502025002550165) |
| EPIOS | CA | 2018339-00 | Wyss Center for Bio and Neuro Engineering | 10, 44 | Registered | 2020-01-28 | Moderate | CA500000201833900 / CA502020002018339 | [T](https://www.tmdn.org/tmview/#/tmview/detail/CA500000201833900) [W](https://branddb.wipo.int/en/brand/CA502020002018339) |
| EPIOS | CH | 16954/2019 | Wyss Center for Bio and Neuro Engineering | 10, 44 | Registered | 2019-12-20 | Moderate | CH502019000016954 | [T](https://www.tmdn.org/tmview/#/tmview/detail/CH502019000016954) [W](https://branddb.wipo.int/en/brand/CH502019000016954) |
| epios | DK | VA 2003 01288 | Pfizer ApS | 9, 41, 44 | Expired | 2003-04-02 | Low | DK502003003001288 / DK50200300VA01288 | [T](https://www.tmdn.org/tmview/#/tmview/detail/DK502003003001288) [W](https://branddb.wipo.int/en/brand/DK50200300VA01288) |
| EPIOS | FR | 3960882 | EPIOS ETANCHEITE PAR INJECTION OU SURFACAGE, Société par actions simplifiée | 37, 40, 42 | Registered | 2012-11-14 | Moderate | FR500000003960882 / FR502012003960882 | [T](https://www.tmdn.org/tmview/#/tmview/detail/FR500000003960882) [W](https://branddb.wipo.int/en/brand/FR502012003960882) |
| EPIOS | GB | UK00004452258 | Jarvis Aesthetics LTD | 44 | Filed (TMview); Pending (WIPO) | 2026-09-28 | Moderate | GB500000004452258 / GB50UK00004452258 | [T](https://www.tmdn.org/tmview/#/tmview/detail/GB500000004452258) [W](https://branddb.wipo.int/en/brand/GB50UK00004452258) |
| EPIOS | GB | UK00801520661 | Wyss Center for Bio and Neuro Engineering | 10, 44 | Registered | 2020-01-28 | Moderate | GB500000801520661 / GB50UK00801520661 | [T](https://www.tmdn.org/tmview/#/tmview/detail/GB500000801520661) [W](https://branddb.wipo.int/en/brand/GB50UK00801520661) |
| EPIOS | IL | 326198 | Wyss Center for Bio and Neuro Engineering | 10, 44 | Registered | 2020-01-28 | Moderate | IL502020000326198 | [W](https://branddb.wipo.int/en/brand/IL502020000326198) |
| EPIOS | US | 79281264 | Wyss Center for Bio and Neuro Engineering; Wyss Center for Bio and Neuro Engineering | 10, 44 | Registered | 2020-01-28 | Moderate | US502020079281264 | [W](https://branddb.wipo.int/en/brand/US502020079281264) |
| EPIOS | WO | 1520661 | Wyss Center for Bio and,Neuro Engineering | 10, 44 | Registered | 2020-01-28 | Moderate | WO500000001520661 | [T](https://www.tmdn.org/tmview/#/tmview/detail/WO500000001520661) [W](https://branddb.wipo.int/en/brand/WO500000001520661) |

## Package registries, MCP Registry, GitHub and domains

| Name / query | Result on 2026-12-06 | URL |
|---|---|---|
| npm package `epiora` | 404 `Not found`; npm search for `epiora` returned 0 objects | https://registry.npmjs.org/epiora |
| npm scope `@epiora` | `/-/org/epiora/package` returned 404 `Scope not found`; `@epiora/cli` returned 404. The control `/-/org/angular/package` returned HTTP 200, so the endpoint distinguishes an existing org. Because npm scopes are user/organization namespaces, this is evidence of availability but not proof: a reserved, suspended or held name cannot be ruled out without signup/publish. | https://registry.npmjs.org/-/org/epiora/package |
| npm scope `@epiora-project` | `/-/org/epiora-project/package` returned 404 `Scope not found`; same residual user/org/reservation uncertainty | https://registry.npmjs.org/-/org/epiora-project/package |
| PyPI `epiora` | 404 not found in JSON and simple indexes | https://pypi.org/pypi/epiora/json |
| crates.io `epiora` | 404 not found; search returned 0 crates | https://crates.io/api/v1/crates/epiora |
| MCP Registry search `epiora` | 0 servers | https://registry.modelcontextprotocol.io/v0/servers?search=epiora&version=latest&limit=100 |
| GitHub org `epiora` | `/orgs/epiora` 404, but user `EPIORA` exists (created 2026-07-18), so exact-name availability should not be assumed | https://github.com/EPIORA |
| GitHub org/user `epiora-project` | no user or org hit | https://github.com/epiora-project |
| GitHub org/user `epiorahq` | no user or org hit | https://github.com/epiorahq |
| `epiora.org` | RDAP 404/not found — appears unregistered | https://rdap.org/domain/epiora.org |
| `epiora.io` | authoritative Identity Digital RDAP returned 404 `Object not found` — appears unregistered | https://rdap.identitydigital.services/rdap/domain/epiora.io |
| `epiora.app` | RDAP 404/not found — appears unregistered | https://rdap.org/domain/epiora.app |
| `epiora-project.org` | RDAP 404/not found — appears unregistered | https://rdap.org/domain/epiora-project.org |
| `epiora-project.io` | authoritative Identity Digital RDAP returned 404 `Object not found` — appears unregistered | https://rdap.identitydigital.services/rdap/domain/epiora-project.io |
| `epiorahq.org` | RDAP 404/not found — appears unregistered | https://rdap.org/domain/epiorahq.org |
| `epiorahq.io` | authoritative Identity Digital RDAP returned 404 `Object not found` — appears unregistered | https://rdap.identitydigital.services/rdap/domain/epiorahq.io |
| `.io` RDAP controls | `github.io` and `google.io` returned HTTP 200 domain records from the same Identity Digital endpoint, while the three Epiora candidates returned 404; `rdap.org` itself has no `.io` service and was not used as evidence for `.io` | https://rdap.identitydigital.services/rdap/domain/github.io |

## Risk assessment and recommendation

The exact word `EPIORA` is not occupied in the requested software/health-service classes in the searched USPTO/TMview/WIPO
records, and the exact domains plus package names appear available. That supports continuing with **Epiora** only if the
owner accepts a **moderate-high trademark risk** and obtains professional clearance before public listing. The risk is
higher than the first WIPO-only draft suggested: the deduplicated union has 32 exact `EPIONE` overlapping-class records
(29 registered), including software, medical and health-service registrations; exact `EPIONA` has live class 42/44
registrations; exact `EPION` has live class 42 software/IT registrations; and exact `EPIOS` has live or pending medical
and software-adjacent records. Exact class-3 `EPIORA` applications also exist in Mexico and India.

Recommended naming package if the owner accepts that risk:

- Product name: **Epiora**
- npm scope: **`@epiora`**, packages `@epiora/tools`, `@epiora/mcp`, `@epiora/cli` (create/reserve the account or org before dependent work)
- Binary/CLI: **`epiora`**
- Domain: **`epiora.org`** (register `.io` and `.app` defensively if budget allows)
- MCP Registry server name: **`org.epiora/mcp`** (reverse-DNS form)
- Hosted endpoint URL: **`https://epiora.org/mcp`**
- GitHub organization: **`epiora-project`** rather than exact `epiora`, because the `EPIORA` user already exists

Fallback if the owner wants lower handle/domain risk: use **Epiora** as the product name but **`@epiora-project`** as the
npm scope, **`epiora-project.org`** as the public domain, **`org.epiora-project/mcp`** as the MCP Registry name, and
**`epiora-project`** as the GitHub organization. This fallback reduces handle/domain fragility but does **not** reduce the
trademark similarity risk. A full rename away from Epiora is not forced by this knockout search, but it remains the
lowest-risk option if legal review rates the EPIONA/EPIONE/EPION/EPIOS families as confusingly close.

## Evidence commands and source limitations

USPTO probes were re-run on 2026-12-06 against the versioned endpoint discovered from the public application's
`configuration.json`. The exact command was:

```sh
python3 - <<'PY'
import json, urllib.request, re
headers={'Accept':'application/json','User-Agent':'Mozilla/5.0 (X11; Linux x86_64) Epiora-D1-research'}
cfg_req=urllib.request.Request('https://tmsearch.uspto.gov/configuration.json',headers=headers)
with urllib.request.urlopen(cfg_req,timeout=20) as r:
    cfg=json.load(r)
url=cfg['serviceUrlSearchElastic'].rstrip('/')+'/tmsearch'
print('endpoint:',url)
def post(body):
    req=urllib.request.Request(url,data=json.dumps(body).encode(),headers={**headers,'Content-Type':'application/json'},method='POST')
    with urllib.request.urlopen(req,timeout=30) as r:
        return r.status,json.load(r)
for q in ['WM:epiora','WM:"epi ora"','WM:epio*']:
    status,d=post({'query':{'query_string':{'query':q}},'from':0,'size':0,'track_total_hits':True})
    print(f'{q}: HTTP {status}, totalValue={d["hits"]["totalValue"]}, totalRelation={d["hits"]["totalRelation"]}')
status,d=post({'query':{'query_string':{'query':'WM:epio*'}},'from':0,'size':100,'track_total_hits':True,'_source':['wordmark','internationalClass'],'sort':[{'id':'asc'}]})
hits=d['hits']['hits']
overlap=[]
for h in hits:
    classes=[]
    for c in h.get('source',{}).get('internationalClass') or []:
        m=re.search(r'(\d+)',str(c))
        if m: classes.append(int(m.group(1)))
    if set(classes)&{9,42,44}: overlap.append(h['id'])
print(f'WM:epio* enumeration: HTTP {status}, returned={len(hits)}, overlap_9_42_44={len(overlap)}')
print('overlap serials:',','.join(overlap))
PY
```

Output:

```text
endpoint: https://tmsearch.uspto.gov/prod-stage-v1-0-0/tmsearch
WM:epiora: HTTP 200, totalValue=0, totalRelation=eq
WM:"epi ora": HTTP 200, totalValue=0, totalRelation=eq
WM:epio*: HTTP 200, totalValue=72, totalRelation=eq
WM:epio* enumeration: HTTP 200, returned=72, overlap_9_42_44=28
overlap serials: 73122266,76054103,76054112,78921450,79125595,79281264,79284334,79314803,85095782,85183120,85932341,86784841,86816575,87357319,87640697,88008238,88061637,88087846,88407563,88555096,88555103,97070064,98358948,98528698,98697984,99415437,99732523,99765222
```

TMview rows above come from the successful same-day UI-backed run. The exact successful enumeration command was:

```sh
python3 - <<'PY'
import requests,re,time
s=requests.Session(); s.headers.update({'User-Agent':'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36','Accept':'application/json','Content-Type':'application/json','Origin':'https://www.tmdn.org','Referer':'https://www.tmdn.org/tmview/'})
s.get('https://www.tmdn.org/tmview/',timeout=20)
api='https://www.tmdn.org/tmview/api/search/results'
def norm(x): return re.sub(r'[^A-Z0-9]','',str(x).upper())
def post(body):
    for attempt in range(3):
        r=s.post(api,json=body,timeout=30)
        try: d=r.json()
        except Exception: d={}
        if r.status_code==200 and 'tradeMarks' in d: return d
        time.sleep(1+attempt)
    return None
for term in ['epiora','epior','epiona','epione','epion','epios']:
    first=post({'page':1,'pageSize':100,'criteria':'C','basicSearch':term})
    total=first['totalResults']; pages=(total+99)//100; marks=list(first['tradeMarks'])
    for p in range(2,pages+1):
        d=post({'page':p,'pageSize':100,'criteria':'C','basicSearch':term})
        marks.extend(d['tradeMarks'])
        time.sleep(.4)
    exact=[x for x in marks if norm(x.get('tmName',''))==norm(term)]
    exact=list({x['ST13']:x for x in exact}.values())
    overlap=[x for x in exact if set(x.get('niceClass') or []) & {9,42,44}]
    print(term,total,len(marks),len(exact),len(overlap),overlap)
PY
```

The earlier same-access attempt for `EPI ORA` used
`{"page":1,"pageSize":100,"criteria":"C","basicSearch":"epi ora"}` and returned HTTP 500 with
`{"message":"Error while retrieving search results from search service.: http://ms-tmdsview-es-adapter-ws-beta:8080/rest/search-engine/search-tmv"}`.

In this fix session the TMview edge again rejected automated access. Exact probe and response (run from the PR checkout):

```sh
curl -sS -m 20 --http1.1 -A 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' -H 'Accept: application/json' -H 'Content-Type: application/json' -H 'Origin: https://www.tmdn.org' -H 'Referer: https://www.tmdn.org/tmview/' -X POST 'https://www.tmdn.org/tmview/api/search/results' --data '{"page":1,"pageSize":30,"criteria":"C","basicSearch":"epiora"}' -o ../tmview-retry.out -w 'HTTP %{http_code} size %{size_download} redirect %{redirect_url}\n'
# HTTP 302 size 0 redirect https://www.tmdn.org/error/revise.html
```

The required `EPI ORA` probe was run separately in the same way and failed at the same edge before reaching the backend:

```sh
curl -sS -m 20 --http1.1 -A 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' -H 'Accept: application/json' -H 'Content-Type: application/json' -H 'Origin: https://www.tmdn.org' -H 'Referer: https://www.tmdn.org/tmview/' -X POST 'https://www.tmdn.org/tmview/api/search/results' --data '{"page":1,"pageSize":30,"criteria":"C","basicSearch":"epi ora"}' -o ../tmview-retry-epiora-space.out -w 'HTTP %{http_code} size %{size_download} redirect %{redirect_url}\n'
# HTTP 302 size 0 redirect https://www.tmdn.org/error/revise.html
```

WIPO rows come from `POST https://api.branddb.wipo.int/search` in the public web session. The exact request body template was:

```json
{"sort":"score desc","rows":100,"start":"<offset>","asStructure":"{\"boolean\":\"AND\",\"bricks\":[{\"key\":\"brandName\",\"strategy\":\"Exact\",\"value\":\"<term>\"}]}","fg":"explore-all"}
```

String offsets were required (`start:"100"` paginates; numeric `100` was ignored by the service). RDAP and npm evidence is
the HTTP status/body at the row URLs above: `.io` 404 bodies had `errorCode:404`, `title:"Object not found"`; the npm
scope probes had `{"error":"Scope not found"}`.

## Immediate owner actions required by D1

1. Decide whether to accept the moderate-high `Epiora` trademark risk, use the fallback naming package, or rename.
2. Run or commission a manual TMview/professional trademark check before filing or directory submission. The manual check
   remains necessary because TMview access was unstable and `EPI ORA` returned HTTP 500 even though other variants were
   searched successfully.
3. Register the chosen domain(s), create/reserve the npm scope or account, and reserve the chosen GitHub organization.
4. Write the final values into `docs/decisions.md` under `### v1.2 Task 1 — names (D1)`.
