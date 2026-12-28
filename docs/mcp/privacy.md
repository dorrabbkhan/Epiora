# Epiora MCP privacy

This page says exactly what the Epiora MCP servers see, send and keep. The app's Use-with-AI page renders
the same privacy rules.

## The local server sends nothing

`epiora-mcp` (and the `epiora` command line) run entirely on your computer. After install they make **no
network call at all** — the engine ships inside the package. Your data never leaves your machine:

- The server reads only files under the folders you pass with `--allow` at start-up, or under your MCP
  client's declared roots. Every other path is refused, no matter who supplied it.
- Source files are opened read-only; the server never writes to them.
- Row-level output is refused unless you start the server with `--allow-rows`.
- The app, the CLI and the local server have no telemetry.

What you ask your assistant to compute — the inputs you type into the conversation and the answers the
tools return — goes to **your assistant and its provider**, under their own privacy terms. Epiora does not
control that choice or add another recipient.

## The hosted endpoint counts only

The hosted endpoint at `https://epiora-dev.netlify.app/mcp` runs the calculators only — no datasets, no files, no
accounts. It is stateless.

The hosting platform (Netlify) sees your IP address to apply the rate limit and to run its network;
Epiora's code never reads, stores or logs it.

It stores and logs **no request body, no IP address and no user agent**. Its only record is a best-effort anonymous
count of tool calls, keyed by:

- the UTC date,
- the tool name, and
- the outcome class (`ok`, `engine_error`, `invalid_input` or `rate_limited`).

A count looks like `2026-12-23 · run_calculator · ok → 41`. There is nothing in it that ties back to a
person, a machine or a computation. Inputs you send to the hosted endpoint go to your assistant's
conversation and provider as above; the endpoint itself keeps only the count.

## Contact

Questions and corrections: the issue tracker at
[github.com/dorrabbkhan/Epiora](https://github.com/dorrabbkhan/Epiora/issues).
