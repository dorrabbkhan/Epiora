# Epiora

A local-first, open-core successor to CDC's Epi Info: forms, offline data entry, validated epidemiological
analysis, outbreak tools and reports, from a laptop or a low-end phone.

Status: **v1.2 — AI tools, regression and collection-bridge pre-release.**

- Design and roadmap: [`docs/superpowers/specs/2026-10-28-epiora-platform-design.md`](docs/superpowers/specs/2026-10-28-epiora-platform-design.md)
- Current plan: [`docs/superpowers/plans/2026-10-28-epiora-v0.1-spikes.md`](docs/superpowers/plans/2026-10-28-epiora-v0.1-spikes.md)
- How it's built: [`CONDUCTOR-SETUP.md`](CONDUCTOR-SETUP.md), [`AGENTS.md`](AGENTS.md)

Licence: the open core is licensed under AGPL-3.0-only, see `LICENSE`; bundled third-party code keeps its own licence (for example `crates/epiora-mdb/LICENSE-mdbtools`).

## Use with AI

The v1.2 tool layer exposes the validated engine as a local MCP server and as the `epiora` CLI. Both require
Node.js 24 or later. Data stays on your machine, the tools keep no telemetry, and every result carries its
receipt. File access is explicit: pass every file or directory the assistant may read with `--allow`; row-level
output stays closed unless `--allow-rows` is set.

MCP client configuration:

```json
{
  "mcpServers": {
    "epiora": {
      "command": "npx",
      "args": ["-y", "@epiora/mcp", "--allow", "/path/to/data"]
    }
  }
}
```

CLI examples:

```sh
npx @epiora/cli calc proportion --in numerator=30 --in denominator=100
npx @epiora/cli run analysis.pgm --data data.csv --format text
```

The first `npx` run downloads the packages. For a controlled offline install, install them once with
`npm install -g @epiora/mcp @epiora/cli` and then use the `epiora-mcp` and `epiora` commands; the wasm engine
ships inside `@epiora/tools`, so the tools do not need network access after installation.
