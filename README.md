# Bead Count

Expo/React Native bead inventory app for tracking bead stock, importing pattern images, estimating required bead counts, and checking whether an account has enough inventory for a pattern.

## Current Verification Status

The authoritative completion gate is:

```bash
npm run test:completion-audit
```

Current audited state:

- Completion is not achieved yet.
- `docs/test-cases/completion-audit-report.json` currently reports 9 blocker groups.
- The next required gate is `native-target-signal`.
- The native/manual blocker action matrix in `docs/test-cases/completion-audit-report.json` maps 9 blocker rows to 8 required native cases, 47 case references, and 7 finalization commands.
- The same action matrix is also exported as focused command guidance in `docs/test-cases/native-manual-blocker-action-matrix.md`, including a stale-source recapture plan and a per-native-case action index for the 8 remaining native/manual cases and all 31 capture commands.
- Local, Web, static, and guardrail evidence is refreshed and saved under `docs/test-cases/`.
- Prompt-to-artifact traceability is saved in `docs/test-cases/completion-traceability-report.json` and cross-checks the 24 explicit objective items against current artifacts, commands, native/manual blockers, and protected-result boundaries.
- Native/manual evidence is still required on a real Android device, KVM-capable host, or stable simulator.
- The current shell can resolve `adb` through `/home/liucaiyu/bin/adb`, but the latest audit still records 0 online adb devices and no `/dev/kvm`.
- If `docs/test-cases/native-target-signal-wait-report.json` still shows a saved `native_target_signal_available` status, treat it as historical wait evidence only. It does not unlock the current `native-target-signal` gate unless a fresh `docs/test-cases/native-target-signal-report.json` also records a current native target signal.

Do not treat generated reports, runbooks, queue files, result-entry checklists, or candidate skeletons as completion evidence. Final completion requires real native/manual capture artifacts for every required case, completed canonical notes, a readiness-accepted completed candidate, applied live results, and a zero-blocker completion audit.

## Rollback Checkpoint

Current stable rollback anchors:

```bash
git tag -l 'checkpoint/*' --format='%(refname:short) %(objectname)'
```

- `checkpoint/native-manual-audit-20260825` points to `323bc7f19bf79f07d17a6603581ab081652c3887` (`test: refresh native manual audit evidence`).
- `checkpoint/readme-rollback-guidance-20260825` points to `abe1230755f924b32a8e3d17fe265cd79492c453` (`docs: record rollback checkpoint guidance`).

These checkpoints are rollback anchors only; they do not mean the final objective is complete while `npm run test:completion-audit` still reports the `native-target-signal` gate.

## Main Commands

Run the app:

```bash
npm run web
```

Core and Web verification:

```bash
npm run typecheck
npm run test:process-cleanup
npm run test:core
npm run test:web-run-report
npm run test:completion-traceability
npm run test:local-audit
npm run test:completion-audit
```

Native/manual target gate:

```bash
npm run test:native-host-capability
NATIVE_TARGET_WAIT_ATTEMPTS=120 NATIVE_TARGET_WAIT_INTERVAL_SECONDS=5 npm run native-target-wait
npm run test:wireless-adb-target
WIRELESS_ADB_PAIR_TARGET=<device-ip:pair-port> WIRELESS_ADB_PAIR_CODE=<pair-code> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target
WIRELESS_ADB_CONNECT_TARGET=<device-ip:connect-port> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target
WIRELESS_ADB_RETRY_HISTORICAL=1 RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target
npm run test:native-target-signal
npm run test:native-unblocker
npm run test:native-target-signal
npm run test:native-manual-session-script
docs/test-cases/native-manual-device-session.sh
npm run native-manual-post-signal-check
NATIVE_SESSION_PHASE=prepare RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh
NATIVE_SESSION_PHASE=prepare RUN_NATIVE_SESSION=1 docs/test-cases/native-manual-device-session.sh
npm run test:native-manual-session-preflight
NATIVE_SESSION_PHASE=capture-preflight RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh
NATIVE_SESSION_PHASE=capture-preflight RUN_NATIVE_SESSION=1 docs/test-cases/native-manual-device-session.sh
NATIVE_SESSION_PHASE=capture-interactive RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh
NATIVE_SESSION_PHASE=capture-interactive RUN_NATIVE_SESSION=1 docs/test-cases/native-manual-device-session.sh
npm run test:native-manual-result-entry-checklist
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply
npm run test:completion-audit
npm run test:native-manual-blocker-action-matrix
npm run native-manual-session
```

After a real device, KVM-capable host, or stable simulator is available, follow:

- `docs/test-cases/native-target-signal.md`
- `docs/test-cases/native-target-signal-wait-report.json`
- `docs/test-cases/native-target-gate.md`
- `docs/test-cases/native-manual-device-session.sh`
- `docs/test-cases/native-manual-session-preflight-report.json`
- `docs/test-cases/native-manual-handoff.md`
- `docs/test-cases/native-manual-runbook.md`
- `docs/test-cases/native-manual-result-entry-checklist.md`

## Evidence Map

- Objective audit: `docs/test-cases/completion-audit-report.json`
- Human-readable audit summary: `docs/test-cases/completion-audit-summary.md`
- Prompt objective traceability: `docs/test-cases/completion-traceability-report.json`
- Native/manual blocker action matrix: `nativeManualBlockerActionMatrix` inside `docs/test-cases/completion-audit-report.json`
- Native/manual blocker action matrix guide with stale-source recapture plan and per-case execution index: `docs/test-cases/native-manual-blocker-action-matrix.md`
- Broad local sweep: `docs/test-cases/local-audit-report.json`
- Process cleanup guardrail: `docs/test-cases/process-cleanup-report.json`
- Web UI run: `docs/test-cases/web-ui-run-report.json`
- Native/manual plan: `docs/test-cases/manual-native-plan.json`
- Native/manual handoff: `docs/test-cases/native-manual-handoff.md`
- Native/manual runbook: `docs/test-cases/native-manual-runbook.md`
- Native device evidence directory: `docs/test-cases/native-device-evidence/`

The live native/manual result file is `docs/test-cases/manual-native-results.json`. Do not edit it directly. Use the completed-candidate flow documented in the native/manual runbook.
