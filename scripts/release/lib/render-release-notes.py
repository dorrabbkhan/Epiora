#!/usr/bin/env python3
"""Render target/release/v<version>/release-notes.md from the per-version notes file."""

import os
import re
import sys
from pathlib import Path


def split_notes(path):
    try:
        text = Path(path).read_text(encoding="utf-8")
    except OSError:
        return (
            f"(release notes file {path} is missing — the checkpoint FAIL row must be fixed before publishing)",
            "## Known limitations\n\n- (release notes file missing)",
        )
    match = re.search(r"^## Known limitations\s*$", text, re.M)
    if not match:
        return text.strip(), "## Known limitations\n\n- (release notes file has no ## Known limitations section)"
    return text[: match.start()].strip(), text[match.start() :].strip()


def main(argv):
    if len(argv) != 3:
        print("usage: render-release-notes.py <notes-file> <output-file>", file=sys.stderr)
        return 2
    notes_file, output_file = argv[1], argv[2]
    intro, known = split_notes(notes_file)

    version = os.environ["V"]
    sha = os.environ["HEAD_SHA"]
    blob = os.environ["BLOB"]
    val = os.environ["VAL"]
    evidence = os.environ.get("EVIDENCE_MD", "  - (no verified workflow runs — checkpoint not green)")

    body = f"""{intro}

## Desktop bundles (unsigned)

Verify every download against `SHA256SUMS.txt`
(`sha256sum -c SHA256SUMS.txt`; on Windows
`certutil -hashfile <file> SHA256`).

- **Linux** — `Epiora_{version}_amd64.AppImage` (`chmod +x`, then run),
  `Epiora_{version}_amd64.deb` (`sudo apt install ./Epiora_{version}_amd64.deb`),
  `Epiora-{version}-1.x86_64.rpm`.
- **Windows** — `Epiora_{version}_x64-setup.exe` (NSIS installer) or
  `Epiora_{version}_x64_en-US.msi`. SmartScreen shows "Windows protected your
  PC" for unsigned builds → **More info → Run anyway**.
- **macOS (Apple silicon)** — `Epiora_{version}_aarch64.dmg`. Gatekeeper
  blocks unsigned apps: right-click the app → **Open**, or
  `xattr -dr com.apple.quarantine /Applications/Epiora.app`.

## Evidence (release commit `{sha}`)

- Validation report: [{val}]({blob}/{val})
- CI at the release commit:
{evidence}
- Decision log: [docs/decisions.md]({blob}/docs/decisions.md)
"""

    perf_table = os.environ.get("PERF_TABLE", "")
    if perf_table:
        body += f"\nPerformance — `perf` job of the app run ({os.environ.get('PERF_JOB_URL', '')}):\n\n"
        body += perf_table + "\n"
        perf_failed = os.environ.get("PERF_FAILED", "")
        if perf_failed:
            body += "\nFailed samples (truncated):\n\n" + perf_failed + "\n"
        perf_sizes = os.environ.get("PERF_SIZES", "")
        if perf_sizes:
            body += "\n### Sizes (gzip -9, bytes)\n\n" + perf_sizes + "\n"
        perf_notes = os.environ.get("PERF_NOTES", "")
        if perf_notes:
            body += "\n" + perf_notes + "\n"

    body += f"\n{known}\n"
    Path(output_file).write_text(body, encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
