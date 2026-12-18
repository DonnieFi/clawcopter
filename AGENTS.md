# Agent Instructions

## ClawCopter mission and proof standard

Run real ESP-Drone estimation and a native OpenClaw node on one ESP32. Keep the
motor-free simulator permanent and the development LCD optional. The Ground
Station is a native Dashboard gallery widget, not a separate website. Preserve
the bench demo without requiring an aircraft, camera, Android logs or video.

Show device diagnostics separately from simulated motion. Label recorded,
reconstructed and fixture data at the point of display. Never substitute a
fixture for missing live data. A connected board does not prove estimator
progress. Report compile, host test, board boot, Gateway response, rendered
widget and physical LCD inspection as distinct evidence.

Follow the README demo contract. Prioritize the NVIDIA North Pole Security
Award. Preserve the same-chip bench. Defer flight, streaming, model training,
further Rust or TypeScript migration, UI redesign and broader security work.
Never publish private photos, raw proof or local planning material.

## Architecture and language choices

- firmware/: C with ESP-IDF 5.5.x. Keep upstream revisions explicit, adapters
  isolated and saved identity, calibration and pairing intact. Never auto-erase
  NVS. Test both LCD profiles. Do not move stabilization into the host.
- plugin/: existing JavaScript is the working baseline. Target strict TypeScript
  compiled to a loader-compatible JS entry. Only this adapter owns OpenClaw
  lifecycle, node binding, permissions and read-only node invocation. Never
  discover an arbitrary fallback board, queue requests or replay on reconnect.
- Rust supplies an opt-in telemetry core, not a replacement for ESP-IDF or the Gateway.
  Start with pure telemetry validation and state transitions. Use versioned,
  size-limited local stdio, explicit deadlines, stderr logs and deterministic
  clocks. No credentials in IPC. Fail visibly if the worker dies. Keep JS
  selectable until parity, packaging, latency and rollback are demonstrated.
- widget/src/: browser UI moving to TypeScript and CSS. Generate plugin browser
  assets from one source. Keep gallery and expanded views accessible. Introduce
  WASM or native video dependencies only for a measured need.
- docs/contract/: JSON Schema, fixtures and Python validation define the wire
  contract. Change producers, consumers, fixtures and compatibility notes
  together. Track sample advancement separately from receipt time.

## Work, branches and publication

1. Check git status -sb, git worktree list, git branch -avv and the task base.
   Use clean wave/feature branches off main for development waves and keep
   main for reviewed publication. Verify ancestry before integration:
   historical branches may contain private Beads records. Never merge private
   history into the publication line. Apply only reviewed paths or clean
   commits based on the intended target.
2. Run bd prime, bd ready, bd show ID and bd update ID --claim. Record measurable
   acceptance criteria and blockers. Use bd dep add CHILD PREREQUISITE. Keep
   Beads local; no tracker sync, exports or planning files in published Git.
3. Reuse the checkout. Use a temporary detached worktree only if needed.
   Never clone another copy. Assign non-overlapping paths; when delegated,
   use opencode-go/deepseek-v4.1-flash unless Donnie specifies otherwise.
   Review each diff independently. Stop on conflicting edits or scope changes.
4. Stage explicit paths only. Inspect git diff --cached --check and the entire
   staged diff, including generated assets. Exclude .openclaw/, private/,
   node_modules/, local logs, footage, backups, binaries and obsolete bundles.
   Commit and push each completed development wave on its wave branch once all
   gates, pr-simplify, and @anomaly/tear pass. Never force push, merge to main,
   tag, or publish a release without separate authorization.
5. Before every branch push or merge to main run pr-simplify and @anomaly/tear,
   resolve findings, rerun gates and verify target remote, branch and outgoing
   history. Stop if required tools are unavailable. Verify remote SHA after a
   push.
   Flash, Gateway configuration, plugin activation and broader permissions
   require separate authorization. Never include device secrets in reports.

## Verification and handoff

From the implementation root run applicable gates:

    node --test plugin/tests/*.test.cjs widget/test/*.test.js
    python3 -B docs/contract/validate.py
    bash firmware/tests/run_host_tests.sh
    git diff --check

Use Python jsonschema. Follow firmware/README.md for ESP-IDF builds and
plugin/PACKAGING.md for packaging. Check clean archive contents, manifest
hashes and actual mounted UI, not only source tests. Once Rust and TypeScript
exist, run cargo fmt --check, cargo clippy --all-targets -- -D warnings,
cargo test --locked and the package typecheck. Test malformed, duplicate,
late, frozen, reboot and offline cases. Keep powered Wi-Fi loss distinct
from power cycling. Record results, outstanding hardware checks and rollback
instructions in Beads. Close only verified work. Report paths, branch, tests,
unverified claims and publication status.

## Repository Beads reference

This project uses **bd** (beads) for issue tracking. Run `bd prime` for full workflow context.

> **Architecture in one line:** Issues live in a local Dolt database
> (`.beads/dolt/`); cross-machine sync uses `bd dolt push/pull` (a
> git-compatible protocol), stored under `refs/dolt/data` on your git
> remote — separate from `refs/heads/*` where your code lives.
> `.beads/issues.jsonl` is a passive export, not the wire protocol.
>
> See [SYNC_CONCEPTS.md](https://github.com/gastownhall/beads/blob/main/docs/SYNC_CONCEPTS.md)
> for the one-screen overview and anti-patterns (don't treat JSONL as the
> source of truth; don't `bd import` during normal operation; don't
> reach for third-party Dolt hosting before trying the default).

## Quick Reference

```bash
bd ready              # Find available work
bd show <id>          # View issue details
bd update <id> --claim  # Claim work atomically
bd close <id>         # Complete work
bd dolt push          # Push beads data to remote
```

## Non-Interactive Shell Commands

**ALWAYS use non-interactive flags** with file operations to avoid hanging on confirmation prompts.

Shell commands like `cp`, `mv`, and `rm` may be aliased to include `-i` (interactive) mode on some systems, causing the agent to hang indefinitely waiting for y/n input.

**Use these forms instead:**
```bash
# Force overwrite without prompting
cp -f source dest           # NOT: cp source dest
mv -f source dest           # NOT: mv source dest
rm -f file                  # NOT: rm file

# For recursive operations
rm -rf directory            # NOT: rm -r directory
cp -rf source dest          # NOT: cp -r source dest
```

**Other commands that may prompt:**
- `scp` - use `-o BatchMode=yes` for non-interactive
- `ssh` - use `-o BatchMode=yes` to fail instead of prompting
- `apt-get` - use `-y` flag
- `brew` - use `HOMEBREW_NO_AUTO_UPDATE=1` env var

<!-- BEGIN BEADS INTEGRATION v:1 profile:minimal hash:6cd5cc61 -->
## Beads Issue Tracker

This project uses **bd (beads)** for issue tracking. Run `bd prime` to see full workflow context and commands.

### Quick Reference

```bash
bd ready              # Find available work
bd show <id>          # View issue details
bd update <id> --claim  # Claim work
bd close <id>         # Complete work
```

### Rules

- Use `bd` for ALL task tracking — do NOT use TodoWrite, TaskCreate, or markdown TODO lists
- Run `bd prime` for detailed command reference and session close protocol
- Use `bd remember` for persistent knowledge — do NOT use MEMORY.md files

**Architecture in one line:** issues live in a local Dolt DB; sync uses `refs/dolt/data` on your git remote; `.beads/issues.jsonl` is a passive export. See https://github.com/gastownhall/beads/blob/main/docs/SYNC_CONCEPTS.md for details and anti-patterns.

## Agent Context Profiles

The managed Beads block is task-tracking guidance, not permission to override repository, user, or orchestrator instructions.

- **Conservative (default)**: Use `bd` for task tracking. Do not run git commits, git pushes, or Dolt remote sync unless explicitly asked. At handoff, report changed files, validation, and suggested next commands.
- **Minimal**: Keep tool instruction files as pointers to `bd prime`; use the same conservative git policy unless active instructions say otherwise.
- **Team-maintainer**: Only when the repository explicitly opts in, agents may close beads, run quality gates, commit, and push as part of session close. A current "do not commit" or "do not push" instruction still wins.

## Session Completion

This protocol applies when ending a Beads implementation workflow. It is subordinate to explicit user, repository, and orchestrator instructions.

1. **File issues for remaining work** - Create beads for anything that needs follow-up
2. **Run quality gates** (if code changed) - Tests, linters, builds
3. **Update issue status** - Close finished work, update in-progress items
4. **Handle git/sync by active profile**:
   ```bash
   # Conservative/minimal/default: report status and proposed commands; wait for approval.
   git status

   # Team-maintainer opt-in only, unless current instructions forbid it:
   git pull --rebase
   git push
   git status
   ```
5. **Hand off** - Summarize changes, validation, issue status, and any blocked sync/commit/push step

**Critical rules:**
- Explicit user or orchestrator instructions override this Beads block.
- Do not commit or push without clear authority from the active profile or the current user request.
- If a required sync or push is blocked, stop and report the exact command and error.
<!-- END BEADS INTEGRATION -->

<!-- BEGIN BEADS CODEX SETUP: generated by bd setup codex -->
## Beads Issue Tracker

Use Beads (`bd`) for durable task tracking in repositories that include it. Use the `beads` skill at `.agents/skills/beads/SKILL.md` (project install) or `~/.agents/skills/beads/SKILL.md` (global install) for Beads workflow guidance, then use the `bd` CLI for issue operations.

### Quick Reference

```bash
bd ready                # Find available work
bd show <id>            # View issue details
bd update <id> --claim  # Claim work
bd close <id>           # Complete work
bd prime                # Refresh Beads context
```

### Rules

- Use `bd` for all task tracking; do not create markdown TODO lists.
- Run `bd prime` when Beads context is missing or stale. Codex 0.129.0+ can load Beads context automatically through native hooks; use `/hooks` to inspect or toggle them.
- Keep persistent project memory in Beads via `bd remember`; do not create ad hoc memory files.

**Architecture in one line:** issues live in a local Dolt DB; sync uses `refs/dolt/data` on your git remote; `.beads/issues.jsonl` is a passive export. See https://github.com/gastownhall/beads/blob/main/docs/SYNC_CONCEPTS.md for details and anti-patterns.
<!-- END BEADS CODEX SETUP -->
