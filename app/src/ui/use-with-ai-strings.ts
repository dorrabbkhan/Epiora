// Use-with-AI page copy (v1.2 plan Task 20, design §7): the local
// MCP server command, client set-up snippets, the hosted endpoint and
// the privacy text of docs/mcp/privacy.md rendered here per spec §4.5
// ("rendered in the app"). Split out of strings.ts so the shared string
// table stays under the ~400-line rule.
export const useWithAiNav = 'Use with AI';

export const useWithAiT = {
  title: 'Use Epiora with AI',
  intro:
    "Epiora's statistics tools are available to AI assistants through the Model Context Protocol (MCP). Calculation results carry the engine's own numbers, a receipt with the inputs needed to re-run them, and the validation reference behind them.",
  localTitle: 'On your computer: the local server',
  localIntro:
    'The local server runs entirely on your machine. It makes no network call after install, and your data never leaves your computer. It can run every calculator and, on files you explicitly allow, open datasets and run the analysis procedures.',
  localCommandLabel: 'Start it with:',
  localCommand: 'npx -y @epiora/mcp',
  localSnippetLabel: 'Client set-up (MCP servers configuration):',
  localSnippet: [
    '{',
    '  "mcpServers": {',
    '    "epiora": {',
    '      "command": "npx",',
    '      "args": ["-y", "@epiora/mcp", "--allow", "/path/to/data"]',
    '    }',
    '  }',
    '}',
  ].join('\n'),
  localAllowNote:
    "Replace /path/to/data with a folder the assistant may read. File access is limited to folders you pass with --allow (or your client's declared roots); every other path is refused. Row-level output is refused unless the server is started with --allow-rows.",
  hostedTitle: 'Online: the hosted calculators',
  hostedIntro:
    'The hosted endpoint runs the calculators only — no datasets, no files, nothing to install. Point your assistant at:',
  hostedUrl: 'https://epiora-dev.netlify.app/mcp',
  hostedSnippetLabel: 'Client set-up (remote MCP server):',
  hostedSnippet: [
    '{',
    '  "mcpServers": {',
    '    "epiora": {',
    '      "type": "http",',
    '      "url": "https://epiora-dev.netlify.app/mcp"',
    '    }',
    '  }',
    '}',
  ].join('\n'),
  privacyTitle: 'Privacy',
  privacyLocalTitle: 'The local server sends nothing',
  privacyLocalIntro:
    'epiora-mcp (and the epiora command line) run entirely on your computer. After install they make no network call at all — the engine ships inside the package. Your data never leaves your machine:',
  privacyLocalBullets: [
    'The server reads only files under the folders you pass with --allow at start-up, or under your MCP client\'s declared roots. Every other path is refused, no matter who supplied it.',
    'Source files are opened read-only; the server never writes to them.',
    'Row-level output is refused unless you start the server with --allow-rows.',
    'The app, the CLI and the local server have no telemetry.',
  ],
  privacyLocalAssistant:
    'What you ask your assistant to compute — the inputs you type into the conversation and the answers the tools return — goes to your assistant and its provider, under their own privacy terms. Epiora does not control that choice or add another recipient.',
  privacyHostedTitle: 'The hosted endpoint counts only',
  privacyHostedIntro:
    'The hosted endpoint at https://epiora-dev.netlify.app/mcp runs the calculators only — no datasets, no files, no accounts. It is stateless.',
  privacyHostedPlatform:
    "The hosting platform (Netlify) sees your IP address to apply the rate limit and to run its network; Epiora's code never reads, stores or logs it.",
  privacyHostedCounts:
    'It stores and logs no request body, no IP address and no user agent. Its only record is a best-effort anonymous count of tool calls, keyed by:',
  privacyHostedBullets: ['the UTC date,', 'the tool name, and', 'the outcome class (ok, engine_error, invalid_input or rate_limited).'],
  privacyHostedExample:
    'A count looks like 2026-12-23 · run_calculator · ok → 41. There is nothing in it that ties back to a person, a machine or a computation. Inputs you send to the hosted endpoint go to your assistant\'s conversation and provider as above; the endpoint itself keeps only the count.',
  privacyContactTitle: 'Contact',
  privacyContactBeforeLink: 'Questions and corrections: the issue tracker at',
  privacyContactLinkLabel: 'github.com/dorrabbkhan/Epiora',
  privacyContactUrl: 'https://github.com/dorrabbkhan/Epiora/issues',
} as const;
