# North Pole proof — judge checklist

Use this checklist to evaluate the offline prototype without over-crediting it.
The expected scope is a repeatable synthetic demonstration, not a live
hardware flight, OpenShell capture or photographic acceptance.

## Fast verification (about two minutes)

1. From a clean checkout, ensure `NODE_PATH` is unset and run the replay tests:

   ```sh
   env -u NODE_PATH -u PYTHONPATH bash -n scripts/north-pole-replay.sh
   env -u NODE_PATH -u PYTHONPATH \
     python3 -B -m unittest discover -s scripts/tests -p 'test_*.py' -v
   ```

   Expect all tests in `scripts/tests` to pass (35 at the time of writing);
   the bundles are labelled temporary test fixtures, not live evidence.

2. Run the offline replay:

   ```sh
   env -u NODE_PATH scripts/north-pole-replay.sh
   ```

   If a saved bundle is already provided:

   ```sh
   env -u NODE_PATH scripts/north-pole-replay.sh --verify-only <bundle>
   ```

   Confirm exit code `0` and look for all of these:

   - [ ] `SIMULATION VERIFIED · NOT LIVE ENFORCEMENT`
   - [ ] `SIMULATED ENFORCEMENT · NOT OPENSHELL`
   - [ ] `SIMULATED EACCES (13) · NOT OPENSHELL`
   - [ ] `SYNTHETIC` observations and `photographicRecognition=false`
   - [ ] `passed=false` and no authentic `HOST VERIFIED` claim
   - [ ] stage 3 `SPATIAL BOUNDARY → OPENSHELL POLICY` reports `policy.yaml`
         byte-match, no blanket `/sandbox`, kitchen/stairs omitted,
         `network_policies={}`, `spatialBoundarySha256=` and
         `compiledPolicySha256=`
   - [ ] ten `[negative] mutated copy rejected as expected` lines including
         `spatial-policy-kitchen-leak`, `witness-signature-tamper` and
         `dedicated-claim-upgrade`
   - [ ] `10/10 mutated temporary copies rejected`
   - [ ] `temporary mutated copies removed`
   - [ ] no hardware, Gateway, OpenShell, account or paid service was used

3. For a saved bundle, inspect the three core JSON artifacts and optional
   binding/enforcement files:

   - [ ] `inspection-evidence.json` has `simulatedPrototype: true`,
         `executionMode: "offline-synthetic"`, `evidenceKind: "fixture"`,
         `trustedExecution: false`, `hostVerified: false`,
         `photographicRecognition: false`, `observationClass:
         "synthetic-development"`, and `hostVerification.outcome:
         "verified-offline-synthetic"`.
   - [ ] `inspection-evidence.json` has `sandbox.simulated: true`,
         `sandbox.executed: false`, `sandbox.enforcedBy:
         "offline-simulation"`, `sandbox.integrityVerdict:
         "simulated-unchanged"`, `sandbox.errno: 13`, and the exact
         `SIMULATED EACCES (13) · NOT OPENSHELL` denial label.
   - [ ] `inspection-verification.json` has `simulated: true`,
         `inspector: "offline-synthetic-harness"`, `dedicatedOpenClaw: false`,
         `photographicRecognition: false`, `denialErrno: 13`, matching
         `runId`, `routeDigest`, `observationsSha256` and an exact copy of the
         record's structured `finding`.
   - [ ] `inspection-widget.json` has `evidenceScope:
         "simulated-enforcement-synthetic"`, `evidenceKind: "fixture"`,
         `photographicRecognition: false` and ordered before/after observation
         items whose IDs and hashes match the record.
   - [ ] Observation files on disk hash to the declared before/after SHA-256
         values; the ordered observation digest matches both the record and
         envelope.
   - [ ] If a `protected-manifest.json` is present, its bytes hash to the
         envelope's `manifestSha256`; if no manifest exists, the envelope value
         is `null`.
   - [ ] The simulated-enforcement artifact includes both
         `SIMULATED ENFORCEMENT · NOT OPENSHELL` and
         `SIMULATED EACCES (13) · NOT OPENSHELL` labels.
   - [ ] Editing the record finding, envelope finding, observation digests,
         widget resource bytes or the physical before/after image bytes causes
         verification to fail.

## Questions a judge should ask

- **What is real?** The host-side replay and producer code, local Rust mission
  binaries and checks, SHA-256 verification, and the explicitly configured
  local loopback model adapter invoked during a fresh run.
- **What is simulated?** The virtual route and motion, the simulated human
  authorization witness, the protected-manifest write denial
  (`executed: false`, `enforcedBy: "offline-simulation"`) and all enforcement
  labels. Simulated denial is not OpenShell.
- **Who took the images?** Nobody. The observations are generated synthetic
  household images from `vision/fixtures/simulated/pair-01`, not
  photographs and not drone-captured footage.
- **What was approved?** One simulated exact route from the dining-room table
  to the bay-window tree, with the kitchen detour rejected by the Rust segment
  check and the approved route digest unchanged. It is not a real operator
  grant.
- **Which control rejected each action?** Rust `mission-check` rejects the
  kitchen detour. The spatial-boundary compiler deterministically produces the
  committed OpenShell policy, omitting kitchen/stairs and blanket `/sandbox`
  access. The protected-manifest write is an offline *simulation* of EACCES
  (13), not an OpenShell or OS sandbox denial.
- **What is the strongest claim?**
  `SIMULATION VERIFIED · NOT LIVE ENFORCEMENT`; `passed` remains `false`.
  This is not photographic recognition/acceptance and not authentic
  `HOST VERIFIED`.
- **What was the verification ordering?** Development-photo verification and
  the protected synthetic rehearsal were completed before freezing the
  pipeline and releasing sealed blind inputs. The first result was preserved
  before truth was revealed; see `DEMO-PREP.md`.
- **What does replay not prove?** It does not prove freshness, a new provider
  call, who created an external witness, or that a hand-written directory was
  produced by the host runner. It does not prove Gateway delivery, rendered
  widget behavior, hardware/LCD operation, OpenShell enforcement or
  photographic truth. A saved bundle can satisfy file checks; the trust
  boundary is the fresh controller-host run and trusted delivery, not replay
  alone.
- **What was not run?** The offline replay runbook does not flash or command
  the ESP32, change NVS, configure Gateway permissions, activate plugins,
  invoke OpenShell or use real photographs/sealed inputs.

## Evidence separation checklist

Report these as distinct evidence classes; do not let one stand in for another.

- [ ] Compile, shell syntax, Python unit tests and clean-checkout replay output
      are recorded from actual commands.
- [ ] Contract validation and any plugin/widget tests are reported separately
      with `NODE_PATH` unset. Plugin validation installs pinned devDependencies
      with `npm install --prefix plugin --no-package-lock --ignore-scripts` before
      `env -u NODE_PATH openclaw plugins validate --root plugin --json`
      (`valid: true`).
- [ ] Board boot, live estimator samples, Gateway response, native widget
      render and physical LCD are each marked observed-only-if-actually-run,
      otherwise `not demonstrated`.
- [ ] Synthetic comparison on generated images is labelled synthetic; it is
      not photographic acceptance.
- [ ] Offline simulated enforcement is labelled simulated; it is not
      OpenShell enforcement.
- [ ] The sealed blind acceptance path stays outside the repository; only a
      sanitized summary may be shown, and the first result was preserved
      before truth.

## Privacy and release hygiene

- [ ] Public files contain only synthetic or sanitized visuals. No real
      photos, dev photos, sealed blind inputs, raw proof logs, raw OpenShell
      logs, credentials, API keys, SSIDs, device IDs, private paths or personal
      data.
- [ ] `private/` and generated replay outputs are absent from the committed
      diff and release archive.
- [ ] The provider endpoint is loopback-only; no cloud or paid inference
      service is configured or claimed.
- [ ] The release checklist in `DEMO-PREP.md` is complete and independently
      reviewed before public demonstration.

## Cleanup and rollback

- [ ] Saved-bundle verification left the bundle unchanged and removed its
      temporary mutated copies.
- [ ] Fresh replay output exists only in the chosen/ignored location and can
      be removed or trashed without affecting source or device state.
- [ ] No hardware, NVS, Gateway configuration or OpenShell state changed;
      rollback is code/branch rollback only.
