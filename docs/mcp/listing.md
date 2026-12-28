# Epiora MCP listing pack (v1.2 Task 20)

Ready-to-submit texts for the MCP Registry, the Anthropic connector directory, OpenAI's app directory and
community lists. Submission is a **human step** after the release and after D1's remaining checks — the owner
submits (design §4.7). There is no announcement, blog post or outreach at v1.2: these texts are directory
entries, not launch copy.

Rules for every text below: no claim beyond what the public validation page
(`https://epiora-dev.netlify.app/validation`) states — every statistic the engine emits is checked against a published
reference (R, Epi Info 7, OpenEpi) in CI, and the page lists each method, reference, tolerance class and the
worst error observed. No comparisons, no rankings, no superlatives.

## Facts shared by all directories

- **Name:** Epiora
- **Endpoint (remote, streamable HTTP):** `https://epiora-dev.netlify.app/mcp`
- **MCP Registry server name:** `org.epiora/mcp` (see `docs/mcp/server.json`). MCP Registry submission is on hold: the name `org.epiora/mcp` needs proof of control of `epiora.org`, so there is no MCP Registry submission until the owner controls that domain or chooses another registry name.
- **Repository:** <https://github.com/dorrabbkhan/Epiora> (AGPL-3.0-only)
- **Validation page:** <https://epiora-dev.netlify.app/validation>
- **Privacy page:** <https://github.com/dorrabbkhan/Epiora/blob/main/docs/mcp/privacy.md> (`docs/mcp/privacy.md` in the repository)
- **Support contact:** the issue tracker at <https://github.com/dorrabbkhan/Epiora/issues>
- **Transport:** streamable HTTP, stateless; no authentication, no accounts
- **Cost:** free

## Short description (registry `description` field, directory one-liners)

Validated epidemiological calculators; calculation results carry receipts and validation references.

## Long description (directory detail pages)

Epiora is a local-first, open-source successor to CDC's Epi Info. This hosted MCP endpoint serves its
calculator tools — two-by-two and R×C tables, rates, means, screening, matched case-control, dose-response,
sample size and power, random numbers — the calculators of OpenEpi and Epi Info 7 StatCalc.

Every `run_calculator` answer carries:

- the engine's own numbers, unchanged — the tool layer never rounds, recomputes or reformats a result;
- a receipt with the inputs needed to re-run the computation;
- the validation reference behind each statistic.

Every statistic is checked against a published reference (R, Epi Info 7 or OpenEpi) in continuous
integration; the validation page lists the method, references, tolerance class and worst observed error for
each one.

The endpoint is stateless and stores no request body, no IP address and no user agent. Its only record is
a best-effort anonymous count of tool calls, keyed by UTC date, tool name and outcome class — see the privacy page.

For datasets and analysis procedures (FREQ, TABLES, MEANS, REGRESS, LOGISTIC) on local files, the same tool
surface runs as a local server on the user's own machine (`npx -y @epiora/mcp`), where data never leaves the
computer.

## Anthropic connector directory

- **Connector name:** Epiora
- **Tagline:** Validated epidemiological calculators.
- **Description:** the long description above.
- **Server URL:** `https://epiora-dev.netlify.app/mcp`
- **Category suggestion:** science / research tools (use the directory's closest epidemiology, statistics
  or research category).
- **Privacy URL:** <https://github.com/dorrabbkhan/Epiora/blob/main/docs/mcp/privacy.md>

## OpenAI app directory

- **App name:** Epiora
- **Short description:** the short description above.
- **Description:** the long description above.
- **MCP server URL:** `https://epiora-dev.netlify.app/mcp`
- **Privacy URL:** <https://github.com/dorrabbkhan/Epiora/blob/main/docs/mcp/privacy.md>
- **Support contact:** the issue tracker at <https://github.com/dorrabbkhan/Epiora/issues>.

## Community lists (e.g. awesome-mcp-servers style)

One-line entry:

```
Epiora — validated epidemiological calculators (two-by-two tables, rates, means, screening, sample size,
power) over a stateless streamable-HTTP endpoint; no request data stored. https://epiora-dev.netlify.app/mcp
```

## What is deliberately not said here

No correctness guarantee beyond the validation page's own measured numbers; no comparison with other
servers or tools; no uptime or performance claim; no feature beyond the four hosted calculator tools
(`list_calculators`, `describe_calculator`, `run_calculator`, `which_calculator`); no launch or
announcement wording — v1.2 is a soft launch.
