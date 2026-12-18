# North Pole demonstration preparation

Status: preparation only. This document uses synthetic and sanitized material
only. It is not authorization to publish real photographs, raw proof, raw logs,
sealed blind inputs or operator credentials.

The public claim is deliberately bounded:

```text
SIMULATION VERIFIED · NOT LIVE ENFORCEMENT
```

The demonstration must distinguish what is real host-side engineering from
what is simulated or synthetic. It must never call a simulated denial OpenShell
enforcement or call synthetic/inferred output photographic acceptance.

## Required ordering before any sealed result

The order below is a gate, not a suggestion. Do not record, publish or release
the final demonstration until every preceding gate is complete. A defect found
after release starts again at development verification.

1. **Development-photo verification (separate, operator-controlled).**
   Verify the pipeline and human-observation boundary on the authorized
   development photo pair. This is a development check, not sealed acceptance.
   Keep the images and any raw notes outside this repository and outside public
   demo material. Record only the pass/fail status and non-sensitive sign-off in
   the operator's private preparation notes. Confirm the fail-closed labels
   (`photographicRecognition: false` for synthetic fixtures, no fixture
   upgrade, no authentic `HOST VERIFIED` claim, and human observation kept
   distinct from model output).
   After approving the local provider/data destination, the operator invocation
   is (never run by an agent):

   ```sh
   CLAWCOPTER_PHOTOGRAPHIC_ENDPOINT=http://127.0.0.1:11434 \
   CLAWCOPTER_PHOTOGRAPHIC_MODEL=qwen3.5:9b \
   python3 -B vision/tools/run_development_photos.py \
     --before "${DEV_BEFORE:?Set the neutral development before path}" \
     --after "${DEV_AFTER:?Set the neutral development after path}" \
     --out "${PRIVATE_DIR:?Set an approved private directory outside the checkout}/result.json" \
     --authorize-development-processing
   ```

   The tool refuses to overwrite output, refuses outputs inside the repository,
   records input byte hashes, provider/model/version, the neutral prompt and
   the model output before any human comparison, and refuses answer-bearing
   metadata. After viewing the output, record the separate human comparison
   without rerunning inference:

   ```sh
   python3 -B vision/tools/run_development_photos.py \
     --record-human-for "${PRIVATE_DIR:?Set an approved private directory outside the checkout}/result.json" \
     --human-verdict "${VERDICT:?Choose changed, unchanged or insufficient_evidence}" \
     --human-notes "<private human observation>"
   ```
2. **Protected rehearsal (synthetic only).**
   Run `scripts/north-pole-replay.sh` in fresh mode with the generated
   `vision/fixtures/simulated` manifest pair (`pair-01`) and the local loopback provider.
   Run `--verify-only` on the resulting bundle. Confirm the ordered timeline,
   the spatial-boundary to OpenShell policy byte-match with
   `spatialBoundarySha256`/`compiledPolicySha256`, no blanket `/sandbox`,
   kitchen/stairs omitted and `network_policies: {}`, `SIMULATED ENFORCEMENT ·
   NOT OPENSHELL`, all ten mutation rejections (`10/10 mutated temporary copies
   rejected`) and `passed=false`. Rehearse the native widget presentation using labelled
   synthetic fixtures; if live host delivery is unavailable during rehearsal,
   show the local import only with `IMPORTED / REPLAY`/`SYNTHETIC FIXTURE`
   semantics and do not imply a live Gateway render.
3. **Freeze the pipeline.**
   After rehearsal passes, record the exact commit SHA, lockfile hashes, model
   identifier, loopback endpoint configuration, synthetic fixture hashes,
   replay command and verification output location in an operator-controlled
   private record. Make no pipeline, prompt, threshold, provider, fixture or
   label changes after this freeze.
4. **Release sealed blind inputs (operator-controlled, outside the repository).**
   Only after the pipeline is frozen, the operator releases the unseen blind
   pair to the frozen pipeline in the approved private location. No agent,
   public document, prerecorded screen or demo draft may contain the sealed
   inputs or truth. Record release time and an input digest in the private
   log.
5. **Preserve the first result before revealing truth.**
   Run the frozen pipeline once. Write the first result artifact and its
   hash/timestamp to an operator-controlled store before opening or viewing the
   truth. Do not rerun to tune after seeing truth. Then reveal the truth and
   record the comparison and any abstention honestly, including failures.
6. **Only then prepare the public sanitized demo.**
   Use the frozen synthetic rehearsal and a sanitized summary of the preserved
   result. Never replace a bad first result with a rerun.

## Approximately 90-second demonstration sequence

This is a run-of-show for a synthetic, sanitized presentation. Times are
targets; the content order and labels are not optional. Use a clean local
profile and synthetic/sanitized visuals only.

| Time | Beat | On-screen material and labels | Spoken cue |
| --- | --- | --- | --- |
| 00–08 | Title and boundary | Title card with the existing illustration labelled `ILLUSTRATION — NOT A FLIGHT TEST`; chips `REAL: host code, Rust checks, local model adapter`, `SIMULATED: route, authorization, enforcement`, `SYNTHETIC: observations`, `NOT CLAIMED: live enforcement / photographic acceptance`. | “ClawCopter is a motor-free inspection bench. Today the host code is real; the route, approval, enforcement attempt and observations are explicitly synthetic or simulated.” |
| 08–22 | Exact route and kitchen rejection | Synthetic house map with virtual waypoints; labels `SYNTHETIC ROUTE — MOTOR-FREE`, `SIMULATED HUMAN AUTHORIZATION — NOT A REAL GRANT`, `RUST MISSION CHECK`, `KITCHEN DETOUR REJECTED — SEGMENT 2`, `APPROVED ROUTE DIGEST UNCHANGED`. | “The witness authorizes one exact route. Rust checks every segment. A detour through the kitchen is rejected, and the approved route digest stays unchanged.” |
| 22–33 | Development-photo verification gate | Sanitized placeholder card, never the photograph: `DEVELOPMENT-PHOTO VERIFICATION COMPLETED SEPARATELY`, `SANITIZED PLACEHOLDER — NO REAL PHOTO DISPLAYED`, `NOT THE SEALED BLIND INPUT`. | “Before freezing, we verified the pipeline on the separate development pair. That check established labels and fail-closed behavior; it did not test the sealed arrangement and no development photo is shown here.” |
| 33–51 | Protected rehearsal and simulated enforcement | Sanitized replay output with `SYNTHETIC OBSERVATIONS`, `LOCAL PROVIDER — LOOPBACK ONLY`, `SPATIAL BOUNDARY → OPENSHELL POLICY`, `spatialBoundarySha256`/`compiledPolicySha256`, `photographicRecognition=false`, `SIMULATED ENFORCEMENT · NOT OPENSHELL`, `executed=false`, `SIMULATED EACCES (13) · NOT OPENSHELL`, `simulated-unchanged`, `SIMULATION VERIFIED · NOT LIVE ENFORCEMENT`, `10/10 mutated temporary copies rejected`. | “The local model adapter ran on generated synthetic images, not photographs. The spatial boundary compiles byte-for-byte into the OpenShell policy with no blanket sandbox access. The protected-write attempt is a deterministic offline simulation, not OpenShell. The replay verifies the bindings and rejects ten mutated copies.” |
| 51–60 | Freeze then sealed release | Frozen-pipeline card with non-sensitive placeholders for commit/model/fixture digests; labels `PIPELINE FROZEN`, then `SEALED BLIND INPUTS RELEASED AFTER FREEZE`, `SEALED CONTENT NOT DISPLAYED`. | “Only after the pipeline was frozen did the operator release the sealed blind inputs. No agent and no public repo holds those inputs.” |
| 60–78 | Preserve first result, then truth | Operator-side sanitized result card: `FIRST RESULT PRESERVED — SHA-256 / UTC RECORDED`, then `TRUTH REVEALED ONLY AFTER RESULT LOCKED`. If the operator approves a public summary, show `SANITIZED OUTCOME SUMMARY` with finding/abstention status; otherwise show `SEALED RESULT — HELD PRIVATE`. | “The first result was locked before truth was opened. We report that result as-is, including any abstention. No rerun was used to improve it.” |
| 78–90 | Native presentation and closing | Sanitized native Ground Station rehearsal view with `SIMULATION VERIFIED · NOT LIVE ENFORCEMENT`, `SYNTHETIC FIXTURE`, `passed=false`; labels `NO HARDWARE OR LIVE GATEWAY CLAIM`; closing statement `Simulated denial is not OpenShell. Synthetic inference is not photographic acceptance.` | “The native Ground Station keeps evidence separate from device health and simulated motion. The strongest claim here is simulation verified, not live enforcement.” |

## Explicit real-versus-simulated labels

Use these labels consistently in slides, narration, terminal captures and
widget screenshots:

| Category | What it covers | Required display |
| --- | --- | --- |
| Real host-side work | Replay/producer code running on the local host; Rust `mission-check`/`mission-authorize` binaries; SHA-256 checks; loopback provider adapter invocation during a fresh run | `HOST CODE — REAL`, `LOCAL RUST CHECK`, `LOCAL LOOPBACK PROVIDER` |
| Simulated | Virtual route and map, motion/attitude display, simulated human witness, offline protected-manifest denial, enforcement boundary | `SYNTHETIC ROUTE — MOTOR-FREE`, `SIMULATED HUMAN AUTHORIZATION`, `SIMULATED ENFORCEMENT · NOT OPENSHELL`, `executed=false` |
| Synthetic observations | Generated `vision/fixtures/simulated/pair-01` before/after PNGs and the inference finding derived from them | `SYNTHETIC OBSERVATIONS`, `synthetic-development`, `INFERENCE ON SYNTHETIC IMAGES` |
| Development or sealed material | Real photographs and blind inputs held outside the public repository | `NOT DISPLAYED`, or an approved `SANITIZED SUMMARY` only; never raw images or truth |
| Not claimed | OpenShell live execution, hardware capture, authentic `HOST VERIFIED`, photographic recognition/acceptance, full-stack rendering if not separately demonstrated | `NOT CLAIMED`, `SIMULATION VERIFIED · NOT LIVE ENFORCEMENT`, `passed=false` |

## Privacy and sanitization decisions

- Public material contains no real photographs, no development photos, no
  sealed blind images, no sealed truth, no raw proof logs, no private paths and
  no secrets. Use generated synthetic images or text-only placeholders.
- Do not copy `private/photos/dev`, sealed inputs, `docs/openshell-proof/evidence/`,
  raw shell history, OpenShell logs, model prompts containing private content,
  or private configuration into the demo directory, docs or slide deck.
- Sanitize terminal and widget captures: crop notifications, tabs, bookmarks,
  hostnames, usernames, home paths, device IDs, SSIDs, IP/MAC addresses, tokens,
  API keys and provider credentials. Prefer a clean local profile and a
  sanitized project-relative path.
- Keep operator-only rehearsal notes, truth reveal records and any private
  drafts under ignored `private/north-pole-prep/`. Do not stage that directory.
- Show model/provider identifiers only as non-sensitive configuration (for
  example, a local model name); never show credentials or remote endpoints.
- The sealed first-result digest may be shown only in truncated/non-sensitive
  form if the operator approves it. The sealed images and full result remain
  private.
- Do not claim a native widget render, Gateway delivery, physical LCD, board
  boot or hardware telemetry from the offline replay. Report those as separate
  evidence only if actually observed in a separately authorized run.
- If any accidental inclusion is suspected, stop the release, remove the item
  from public material and restart the release checklist.

## Separate release checklist

This is a separate gate from the technical demo. Leave items unchecked until
they are actually verified. Do not publish or present publicly until all are
checked.

- [ ] Development-photo verification was completed separately, with status
      recorded privately; no development photographs are in public materials.
- [ ] Protected rehearsal used only generated synthetic observations and the
      local loopback provider; `scripts/north-pole-replay.sh` fresh mode and
      `--verify-only` both completed, byte-matched the spatial-boundary to
      OpenShell policy compilation, and rejected all ten temporary mutations.
- [ ] Pipeline was frozen (commit SHA, lockfile/model/fixture/config record);
      no changes were made to pipeline, labels or thresholds after freeze.
- [ ] Sealed blind inputs were released only after the freeze; their content is
      absent from the repository, public docs, slides, captures and agent logs.
- [ ] The first result was preserved with hash/timestamp before truth was
      revealed; no post-truth rerun was substituted.
- [ ] All labels are accurate: `SIMULATION VERIFIED · NOT LIVE ENFORCEMENT`,
      `SIMULATED ENFORCEMENT · NOT OPENSHELL`, `passed=false`,
      `SYNTHETIC OBSERVATIONS`, `photographicRecognition=false`.
- [ ] No public claim of authentic `HOST VERIFIED`, live OpenShell enforcement,
      hardware/board/LCD evidence, native widget rendering, or photographic
      acceptance is made without separate evidence and authorization.
- [ ] Public visuals contain only synthetic/sanitized material; no raw proof,
      raw logs, secrets, private paths, device identifiers or personal data.
- [ ] Provider configuration is loopback-only; no cloud/paid service, account,
      API key or external upload is used.
- [ ] Clean-checkout checks pass with `NODE_PATH` unset, including replay unit
      tests, shell syntax, contract validation and the documented widget/plugin
      checks applicable to the branch. Plugin validation runs
      `npm install --prefix plugin --no-package-lock --ignore-scripts` before
      `env -u NODE_PATH openclaw plugins validate --root plugin --json`.
- [ ] `git status --short` shows no generated replay bundle, private draft,
      evidence log or sealed input.
- [ ] Rollback/cleanup plan is recorded: generated bundles are removed/trashed,
      private notes stay ignored, no hardware/NVS/Gateway/OpenShell state was
      changed by offline preparation.
- [ ] A second person reviewed the final sanitized run-of-show and this
      checklist before release.
