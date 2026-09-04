# Native Manual Verification Runbook

Updated: 2026-08-19

This runbook is the execution checklist for the native/manual gaps that cannot be proved by Web automation, static native-contract checks, APK build success, or the local no-KVM emulator probes. It is only complete when every required case in `manual-native-plan.json` is executed on a real device or stable simulator, recorded in `docs/test-cases/manual-native-results.completed-candidate.json`, accepted by readiness, written to `docs/test-cases/manual-native-results.json` by the apply helper, and confirmed by `npm run test:completion-audit`.

## Scope

Required plan:

- `docs/test-cases/manual-native-plan.json`

Completed candidate to fill after capture:

- `docs/test-cases/manual-native-results.completed-candidate.json`

Live result written by apply helper:

- `docs/test-cases/manual-native-results.json`

Generated result-entry aids:

- `docs/test-cases/manual-native-results.device-draft.json`
- `docs/test-cases/native-manual-result-draft-report.json`
- `docs/test-cases/native-manual-result-entry-checklist.md`
- `docs/test-cases/native-manual-result-entry-checklist-report.json`
- `docs/test-cases/native-manual-evidence-gaps-report.json`
- `docs/test-cases/native-manual-result-readiness-report.json`
- `docs/test-cases/native-manual-result-readiness-negative-report.json`
- `docs/test-cases/native-manual-result-apply-report.json`
- `docs/test-cases/native-manual-result-apply-negative-report.json`

Evidence directory for device/runtime artifacts:

- `docs/test-cases/native-device-evidence/`

Current local blocker reports remain useful context, but they do not satisfy the manual cases:

- `docs/test-cases/native-unblocker-report.json`
- `docs/test-cases/native-device-evidence-report.json`
- `docs/test-cases/native-fixture-staging-report.json`
- `docs/test-cases/native-app-launch-prep-report.json`
- `docs/test-cases/native-case-evidence-capture-report.json`
- `docs/test-cases/native-manual-handoff-report.json`
- `docs/test-cases/native-manual-next-actions-report.json`
- `docs/test-cases/manual-native-plan-report.json`
- `docs/test-cases/completion-audit-report.json`
- `docs/test-cases/native-manual-device-session.sh`
- `docs/test-cases/native-manual-session-script-report.json`
- `docs/test-cases/native-manual-session-preflight-report.json`

Current native rerun gate from `docs/test-cases/native-manual-next-actions-report.json`:

- Native rerun gate: `blocked_until_new_native_target_signal`
- Repeat blocked native attempts: `false`
- Rerun gate reason: Do not repeat prior blocked emulator, package-reuse, quick-capture, picker, share-sheet, gesture, responsiveness, or visual-review attempts before a new native target signal exists.
- Acceptable new native target signals:
  - An adb device reports state=device and can launch the app UI.
  - The host exposes /dev/kvm and emulator -accel-check succeeds.
  - A stable simulator session can launch the app UI and collect native picker, share-sheet, gesture, responsiveness, and visual artifacts.

Saved wait-report context from `docs/test-cases/native-target-signal-wait-report.json`:

- Saved wait report status: `native_target_signal_available`
- Current wait run: `still_blocked`
- Current wait attempts: `120/120`
- Current wait interval: `5s`
- Current wait signals: onlineAdb=`0`; devKvm=`false`; accel=`false`
- Current wait completion evidence: `false`
- Current wait requires fresh target signal report: `true`

Preserved latest blocked wait-run context:

- Preserved latest wait run: `still_blocked`
- Preserved latest wait attempts: `120/120`
- Preserved latest wait interval: `5s`
- Preserved latest wait signals: onlineAdb=`0`; devKvm=`false`; accel=`false`
- Preserved latest wait completion evidence: `false`
- Preserved latest wait requires fresh target signal report: `true`

The preserved latest blocked run is diagnostic context only.

The saved wait report status is historical gate context only. The current run above is still blocked, is not completion evidence, and does not allow native/manual completion to be claimed.

Do not repeat prior blocked emulator, package-reuse, quick-capture, picker, share-sheet, gesture, responsiveness, or visual-review attempts before a new native target signal exists. Future native attempts require one of these signals first: an adb device reports `state=device` and can launch the app UI, the host exposes `/dev/kvm` and emulator acceleration succeeds, or a stable simulator session can collect native picker, share-sheet, gesture, responsiveness, and visual artifacts.

## Before Device Execution

1. Connect a real Android device with USB debugging enabled, or start a stable Android emulator on a host that can run it interactively.
2. Confirm the target is online:

```bash
adb devices -l
```

The generated native/manual helper scripts bootstrap `/data00/home/liucaiyu/Android/Sdk/platform-tools` onto `PATH` before adb-backed phases, so this runbook uses `adb` as the execution command.

3. Build or reuse the debug APK recorded by `docs/test-cases/native-direct-build-attempt-report.json`. The default current-source APK path used by the launch helper is read from that report. To use another APK, set `APK_PATH=/absolute/path/to/app.apk`.

4. Install or launch the app on that target. The package and activity expected by the evidence collector are:

```text
com.anonymous.bead_count
com.anonymous.bead_count/.MainActivity
```

Run the audited install and foreground helper:

```bash
npm run test:native-app-launch-prep
```

When an adb target is online, this installs the APK, starts `com.anonymous.bead_count/.MainActivity`, captures focus/activity/logcat/screenshot artifacts under `docs/test-cases/native-device-evidence/`, and writes `docs/test-cases/native-app-launch-prep-report.json`. It does not execute picker, document-picker, share-sheet, gesture, responsiveness, or visual-review workflows.

5. Run the base evidence collector:

```bash
npm run test:native-device-evidence
```

This collector records adb, device, package, foreground, screenshot, UI hierarchy XML, and logcat artifacts when a device is online. It does not execute native picker, share-sheet, gesture, responsiveness, or visual-review cases by itself.

6. Stage the required fixture files into the Android Download directory:

```bash
npm run test:native-fixture-staging
```

When a target is online, this pushes `generated-grid-pattern.jpg`, `pixelbeads-cute-cat.webp`, `pixelbeads-spongebob.webp`, `web-import-deltas.xlsx`, `web-missing-amount-deltas.xlsx`, `web-empty-deltas.xlsx`, `web-import-backup.zip`, `web-incomplete-backup.zip`, `web-missing-pattern-image-backup.zip`, `web-malformed-pattern-image-map-backup.zip`, `web-dirty-backup.zip`, `web-invalid-backup.zip`, `web-corrupt-manifest-backup.zip`, `web-missing-manifest-backup.zip`, and `web-incompatible-backup.zip` to `/sdcard/Download/bead-count-test-fixtures/`. It only prepares files for picker selection and does not execute the manual cases.

7. Regenerate the pending result-entry draft:

```bash
npm run test:native-result-draft
```

The draft pre-fills case ids, suggested evidence paths, and TODO fields in `manual-native-results.device-draft.json`. It is not the live result file and must not be treated as execution evidence.

8. Generate the native/manual evidence gap report:

```bash
npm run test:native-manual-evidence-gaps
```

This read-only report compares `manual-native-plan.json` and `manual-native-results.device-draft.json` with the files currently present under `docs/test-cases/native-device-evidence/`, then writes `docs/test-cases/native-manual-evidence-gaps-report.json`. It lists present evidence, missing evidence, required `E*:` checklist items still needing human observations, and next capture commands for each case. It does not execute picker, document-picker, share-sheet, gesture, responsiveness, or visual-review workflows, does not edit `manual-native-results.json`, and must not be treated as completion evidence.

9. Generate the short execution queue:

```bash
npm run test:native-manual-execution-queue
```

This read-only report writes `docs/test-cases/native-manual-execution-queue-report.json`. It derives the preparation commands, every case capture command, the current first missing capture command, notes template, missing evidence counts, and finalization commands from the plan, pending result draft, evidence gap report, and handoff report. It does not execute picker, document-picker, share-sheet, gesture, responsiveness, or visual-review workflows, does not edit `manual-native-results.json`, and must not be treated as completion evidence.

10. Generate and preflight the batch capture helper before collecting native evidence:

```bash
npm run test:native-manual-capture-commands
bash docs/test-cases/native-manual-capture-commands.sh
RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=1 bash docs/test-cases/native-manual-capture-commands.sh
RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_CONFIRM_EACH=1 bash docs/test-cases/native-manual-capture-commands.sh
```

The dry run prints the matched command set without adb capture. The preflight-only mode runs `CAPTURE_VALIDATE_ONLY=1` for every matched command and exits before adb capture, so invalid `CASE_ID`, `CAPTURE_LABEL`, or missing required `CAPTURE_VIDEO=1` settings fail before any partial device evidence is collected. The helper also supports `CAPTURE_CASE_ID=<case-id>` and `CAPTURE_LABEL_FILTER=<label>`; keep the same filters for dry run, preflight-only, and execution so the command set you validate is the command set you capture.

For full-device capture, prefer `RUN_NATIVE_CAPTURE_CONFIRM_EACH=1` unless a filtered command set is known to be safe to run continuously. The helper prints the next `CASE_ID`, `CAPTURE_LABEL`, and command, then waits for Enter so the tester can put the native app on the matching screen before each adb-backed capture.

When the target is prepared and the matching manual screens are ready, run the same helper with execution enabled:

```bash
RUN_NATIVE_CAPTURE_COMMANDS=1 bash docs/test-cases/native-manual-capture-commands.sh
```

11. Use the phase-gated session helper when you want one resumable entry point for preparation, capture, and result finalization:

```bash
NATIVE_TARGET_WAIT_ATTEMPTS=120 NATIVE_TARGET_WAIT_INTERVAL_SECONDS=5 npm run native-target-wait
npm run test:wireless-adb-target
WIRELESS_ADB_PAIR_TARGET=<device-ip:pair-port> WIRELESS_ADB_PAIR_CODE=<pair-code> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target
WIRELESS_ADB_CONNECT_TARGET=<device-ip:connect-port> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target
WIRELESS_ADB_RETRY_HISTORICAL=1 RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target
npm run test:native-target-signal
npm run test:native-unblocker
npm run test:native-target-signal
npm run test:native-manual-session-script
bash docs/test-cases/native-manual-device-session.sh
npm run native-manual-post-signal-check
NATIVE_SESSION_PHASE=prepare RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh
npm run test:native-manual-session-preflight
NATIVE_SESSION_PHASE=capture-preflight RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh
NATIVE_SESSION_PHASE=capture-interactive RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh
NATIVE_SESSION_PHASE=capture-continuous RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh
NATIVE_SESSION_PHASE=finalize RUN_NATIVE_SESSION=1 MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json bash docs/test-cases/native-manual-device-session.sh
NATIVE_SESSION_PHASE=all RUN_NATIVE_SESSION=1 RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE=1 MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json bash docs/test-cases/native-manual-device-session.sh
```

The default session helper invocation prints the current plan without running adb commands. Run the bounded native-target wait helper while connecting the target, run `npm run test:wireless-adb-target` if USB adb is not already online, and use the guarded `WIRELESS_ADB_PAIR_TARGET`, `WIRELESS_ADB_CONNECT_TARGET`, or `WIRELESS_ADB_RETRY_HISTORICAL=1 RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target` commands only with `RUN_WIRELESS_ADB=1` for a real device; pair codes are redacted from saved wireless ADB reports, and historical retries write sidecar diagnostic evidence only. Then refresh `npm run test:native-target-signal` after a target signal appears, run `npm run test:native-unblocker`, rerun `npm run test:native-target-signal` to confirm the refreshed unblocker signal, and regenerate the phase-gated session helper. Run `npm run native-manual-post-signal-check` after regenerating the session helper and before the `prepare` phase so target-signal, unblocker, readiness, handoff, and session preflight gates refresh together before device execution starts. After `prepare` refreshes device evidence, fixture staging, and app launch reports for the selected target, rerun `npm run test:native-manual-session-preflight` before capture; that second pass is the device-readiness gate and should report `ready_for_native_manual_capture` before `capture-preflight` or `capture-interactive`. `RUN_NATIVE_SESSION=1` is required before preparation, capture execution, or finalization commands run. `NATIVE_SESSION_PHASE=finalize` requires `MANUAL_NATIVE_RESULTS_PATH`, and `NATIVE_SESSION_PHASE=all` additionally requires `RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE=1` before continuing from interactive capture into result finalization. The session helper still does not execute picker, document-picker, share-sheet, gesture, responsiveness, or visual-review workflows by itself; it only sequences the existing preparation, capture-helper, and result-application guardrails.

If only stale App source fingerprint evidence needs recapture, use the `STALE_SOURCE_ONLY=1` session variants after the same dry-run and preflight gates. This narrows the capture helper to cases whose current `readyForResultEntry` is `stale_app_source_evidence_needs_recapture`; it is still a capture aid only and does not create completion evidence:

```bash
STALE_SOURCE_ONLY=1 NATIVE_SESSION_PHASE=capture-dry-run bash docs/test-cases/native-manual-device-session.sh
STALE_SOURCE_ONLY=1 NATIVE_SESSION_PHASE=capture-preflight RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh
STALE_SOURCE_ONLY=1 NATIVE_SESSION_PHASE=capture-interactive RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh
```

Do not stop after `STALE_SOURCE_ONLY=1` if the handoff or session helper lists shortcut-excluded cases. Those cases have stronger non-stale-only blockers such as missing evidence files, so run their filtered dry run, preflight, and interactive capture commands separately or run the full capture helper after the shortcut.

Artifact-level stale App source recapture actions:

Do not edit the fingerprint inside stale provenance or notes files by hand; rerun each listed command on a real device or stable simulator, regenerate capture provenance from the current app source, and replace canonical notes from observed results before using them in the completed candidate.

- native-pattern-generated-grid: `docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy-capture-provenance.txt` -> `CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.txt`
- native-pattern-generated-grid: `docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail-capture-provenance.txt` -> `CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=detail npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.txt`
- native-pattern-generated-grid: `docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.txt` -> `CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.txt`
- native-pattern-downloaded-webp: `docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-picker-capture-provenance.txt` -> `CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=picker npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-notes.txt`
- native-pattern-downloaded-webp: `docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-result-capture-provenance.txt` -> `CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=result npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-notes.txt`
- native-pattern-downloaded-webp: `docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-notes.txt` -> `CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=picker npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-notes.txt`
- native-excel-import: `docs/test-cases/native-device-evidence/native-excel-import-before-capture-provenance.txt` -> `CASE_ID=native-excel-import CAPTURE_LABEL=before npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-excel-import-notes.txt`
- native-excel-import: `docs/test-cases/native-device-evidence/native-excel-import-after-main-capture-provenance.txt` -> `CASE_ID=native-excel-import CAPTURE_LABEL=after-main npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-excel-import-notes.txt`
- native-excel-import: `docs/test-cases/native-device-evidence/native-excel-import-filtered-rows-capture-provenance.txt` -> `CASE_ID=native-excel-import CAPTURE_LABEL=filtered-rows npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-excel-import-notes.txt`
- native-excel-import: `docs/test-cases/native-device-evidence/native-excel-import-empty-failure-capture-provenance.txt` -> `CASE_ID=native-excel-import CAPTURE_LABEL=empty-failure npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-excel-import-notes.txt`
- native-excel-import: `docs/test-cases/native-device-evidence/native-excel-import-notes.txt` -> `CASE_ID=native-excel-import CAPTURE_LABEL=before npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-excel-import-notes.txt`
- native-backup-import: `docs/test-cases/native-device-evidence/native-backup-import-before-capture-provenance.txt` -> `CASE_ID=native-backup-import CAPTURE_LABEL=before npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-backup-import-notes.txt`
- native-backup-import: `docs/test-cases/native-device-evidence/native-backup-import-after-capture-provenance.txt` -> `CASE_ID=native-backup-import CAPTURE_LABEL=after npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-backup-import-notes.txt`
- native-backup-import: `docs/test-cases/native-device-evidence/native-backup-import-missing-image-warning-capture-provenance.txt` -> `CASE_ID=native-backup-import CAPTURE_LABEL=missing-image-warning npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-backup-import-notes.txt`
- native-backup-import: `docs/test-cases/native-device-evidence/native-backup-import-dirty-sanitized-capture-provenance.txt` -> `CASE_ID=native-backup-import CAPTURE_LABEL=dirty-sanitized npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-backup-import-notes.txt`
- native-backup-import: `docs/test-cases/native-device-evidence/native-backup-import-invalid-nonzip-capture-provenance.txt` -> `CASE_ID=native-backup-import CAPTURE_LABEL=invalid-nonzip npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-backup-import-notes.txt`
- native-backup-import: `docs/test-cases/native-device-evidence/native-backup-import-corrupt-manifest-capture-provenance.txt` -> `CASE_ID=native-backup-import CAPTURE_LABEL=corrupt-manifest npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-backup-import-notes.txt`
- native-backup-import: `docs/test-cases/native-device-evidence/native-backup-import-missing-manifest-capture-provenance.txt` -> `CASE_ID=native-backup-import CAPTURE_LABEL=missing-manifest npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-backup-import-notes.txt`
- native-backup-import: `docs/test-cases/native-device-evidence/native-backup-import-incompatible-version-capture-provenance.txt` -> `CASE_ID=native-backup-import CAPTURE_LABEL=incompatible-version npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-backup-import-notes.txt`
- native-backup-import: `docs/test-cases/native-device-evidence/native-backup-import-incomplete-failure-capture-provenance.txt` -> `CASE_ID=native-backup-import CAPTURE_LABEL=incomplete-failure npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-backup-import-notes.txt`
- native-backup-import: `docs/test-cases/native-device-evidence/native-backup-import-notes.txt` -> `CASE_ID=native-backup-import CAPTURE_LABEL=before npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-backup-import-notes.txt`
- native-export-share-sheets: `docs/test-cases/native-device-evidence/native-export-share-sheets-inventory-share-sheet-capture-provenance.txt` -> `CASE_ID=native-export-share-sheets CAPTURE_LABEL=inventory-share-sheet npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-export-share-sheets-notes.txt`
- native-export-share-sheets: `docs/test-cases/native-device-evidence/native-export-share-sheets-backup-share-sheet-capture-provenance.txt` -> `CASE_ID=native-export-share-sheets CAPTURE_LABEL=backup-share-sheet npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-export-share-sheets-notes.txt`
- native-export-share-sheets: `docs/test-cases/native-device-evidence/native-export-share-sheets-pattern-share-sheet-capture-provenance.txt` -> `CASE_ID=native-export-share-sheets CAPTURE_LABEL=pattern-share-sheet npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-export-share-sheets-notes.txt`
- native-export-share-sheets: `docs/test-cases/native-device-evidence/native-export-share-sheets-completion-capture-provenance.txt` -> `CASE_ID=native-export-share-sheets CAPTURE_LABEL=completion npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-export-share-sheets-notes.txt`
- native-export-share-sheets: `docs/test-cases/native-device-evidence/native-export-share-sheets-notes.txt` -> `CASE_ID=native-export-share-sheets CAPTURE_LABEL=inventory-share-sheet npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-export-share-sheets-notes.txt`
- native-runtime-responsiveness: `docs/test-cases/native-device-evidence/native-runtime-responsiveness-recognition-capture-provenance.txt` -> `CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=recognition npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.txt`
- native-runtime-responsiveness: `docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-import-capture-provenance.txt` -> `CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=backup-import npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.txt`
- native-runtime-responsiveness: `docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-export-capture-provenance.txt` -> `CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=backup-export CAPTURE_VIDEO=1 npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.txt`
- native-runtime-responsiveness: `docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.txt` -> `CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=recognition npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.txt`
- native-zoom-gesture: `docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-open-capture-provenance.txt` -> `CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-open npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-zoom-gesture-notes.txt`
- native-zoom-gesture: `docs/test-cases/native-device-evidence/native-zoom-gesture-pinch-zoomed-capture-provenance.txt` -> `CASE_ID=native-zoom-gesture CAPTURE_LABEL=pinch-zoomed npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-zoom-gesture-notes.txt`
- native-zoom-gesture: `docs/test-cases/native-device-evidence/native-zoom-gesture-dragged-zoomed-capture-provenance.txt` -> `CASE_ID=native-zoom-gesture CAPTURE_LABEL=dragged-zoomed npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-zoom-gesture-notes.txt`
- native-zoom-gesture: `docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-closed-capture-provenance.txt` -> `CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-closed npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/native-zoom-gesture-notes.txt`
- human-visual-review: `docs/test-cases/native-device-evidence/human-visual-review-notes.txt` -> `CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-inventory npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/human-visual-review-notes.txt`
- human-visual-review: `docs/test-cases/native-device-evidence/native-visual-review-inventory-capture-provenance.txt` -> `CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-inventory npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/human-visual-review-notes.txt`
- human-visual-review: `docs/test-cases/native-device-evidence/native-visual-review-pattern-detail-capture-provenance.txt` -> `CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-pattern-detail npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/human-visual-review-notes.txt`
- human-visual-review: `docs/test-cases/native-device-evidence/native-visual-review-account-export-capture-provenance.txt` -> `CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-account-export npm run test:native-case-evidence`; notes `docs/test-cases/native-device-evidence/human-visual-review-notes.txt`

The session plan also prints the result-entry checklist command and artifact paths so the tester can review `docs/test-cases/native-manual-result-entry-checklist.md` before finalization. The checklist is a result-entry aid only; it does not execute native workflows, create or apply a completed candidate, edit `manual-native-results.json`, or provide completion evidence.

## Verification Commands After A New Signal

After a real adb device, KVM-capable host, or stable simulator signal appears, run this full ordered sequence. Keep the order intact so the target signal, unblocker, session helper, native/manual capture gates, result candidate, apply helper, and final completion audit all use the same fresh state.

1. `npm run test:native-target-signal`
2. `npm run test:native-unblocker`
3. `npm run test:native-target-signal`
4. `npm run test:native-manual-session-script`
5. `npm run native-manual-post-signal-check`
6. `NATIVE_SESSION_PHASE=prepare RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh`
7. `npm run test:native-manual-session-preflight`
8. `NATIVE_SESSION_PHASE=capture-preflight RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh`
9. `NATIVE_SESSION_PHASE=capture-interactive RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh`
10. `npm run test:native-manual-result-entry-checklist`
11. `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`
12. `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
13. `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`
14. `npm run test:completion-audit`

## Finalization Sequence

After native/manual capture is complete, use this ordered sequence to move from collected evidence to a completion audit. Do not skip ahead: each later command depends on the earlier gate being satisfied.

1. Check the lightweight native target signal.
   - Command: `npm run test:native-target-signal`
   - Evidence: `docs/test-cases/native-target-signal-report.json`
   - Gate: records the current adb/KVM/simulator signal without launching or repeating blocked native attempts.
2. Confirm native/manual execution may continue.
   - Command: `npm run test:native-unblocker`
   - Evidence: `docs/test-cases/native-unblocker-report.json`
   - Gate: a real adb device, KVM-capable host, or stable simulator can launch the app UI and collect native picker, share-sheet, gesture, responsiveness, and visual artifacts.
3. Run the session preflight before capture.
   - Command: `npm run test:native-manual-session-preflight`
   - Evidence: `docs/test-cases/native-manual-session-preflight-report.json`
   - Gate: the selected device, APK, fixtures, generated session helper, and clean-state checks are ready for native/manual capture.
4. Capture every required native/manual artifact and canonical notes file.
   - Command: `NATIVE_SESSION_PHASE=capture-interactive RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh`
   - Evidence: `docs/test-cases/native-manual-execution-queue-report.json`, `docs/test-cases/native-device-evidence/`, and `docs/test-cases/native-manual-result-entry-checklist.md`
   - Gate: every capture command in the execution queue has the required screenshot, video when requested, UI hierarchy, foreground/focus, gfxinfo where required, and canonical notes artifacts.
5. Initialize the completed-candidate result file after the capture artifacts and canonical notes exist.
   - Command: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`
   - Evidence: `docs/test-cases/manual-native-results.completed-candidate.json` and `docs/test-cases/native-manual-result-candidate-init-report.json`
   - Gate: the candidate exists outside the live result file and every TODO has been replaced with real execution data.
6. Verify the completed candidate is ready to apply.
   - Command: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
   - Evidence: `docs/test-cases/manual-native-results.completed-candidate.json` and `docs/test-cases/native-manual-result-readiness-report.json`
   - Gate: readiness reports `readyForApply=true` after validating evidence completeness, source fingerprints, reviewed evidence, capture provenance, foreground artifacts, notes, and `npm run test:manual-plan`.
7. Apply the completed candidate to the live result file.
   - Command: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`
   - Evidence: `docs/test-cases/manual-native-results.completed-candidate.json`, `docs/test-cases/manual-native-results.json`, and `docs/test-cases/native-manual-result-apply-report.json`
   - Gate: apply reports `applied=true` and the live `manual-native-results.json` contains the accepted completed native/manual results.
8. Run the zero-blocker completion audit.
   - Command: `npm run test:completion-audit`
   - Evidence: `docs/test-cases/completion-audit-report.json`
   - Gate: `completionAchieved=true`, `blockerCount=0`, and every completion exit criterion is satisfied.

Only the final zero-blocker completion audit can be treated as completion evidence for the overall objective. Candidate initialization, readiness, apply, runbook, queue, handoff, and capture-helper reports are guardrails or handoff aids until the final audit passes.

12. When a manual case reaches a relevant screen, capture case-specific device artifacts:

```bash
CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=detail npm run test:native-case-evidence
```

Use the case id from `manual-native-plan.json` and a short `CAPTURE_LABEL`, for example `busy`, `detail`, `share-sheet`, `after-import`, or `viewer`. This helper writes a current screenshot, UI hierarchy XML, gfxinfo performance output, focus/activity output, and logcat tail under `docs/test-cases/native-device-evidence/`, then refreshes `docs/test-cases/native-case-evidence-capture-report.json`. It still does not execute picker, document-picker, share-sheet, gesture, responsiveness, or visual-review workflows, and it never updates `manual-native-results.json` or marks a case as passed.

For responsiveness or visual-review evidence that is clearer as motion, set `CAPTURE_VIDEO=1`. The helper records a short adb `screenrecord`, pulls the MP4 into `docs/test-cases/native-device-evidence/`, and writes the matching `-screenrecord-status.txt` artifact with the adb `screenrecord` command, adb `pull` command, output byte count, and output sha256 required by `npm run test:manual-plan`. The default video length is 8 seconds; set `CAPTURE_VIDEO_SECONDS=1..30` to adjust it.

When `CASE_ID` is provided, the helper also refreshes case-specific notes templates such as `docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.template.txt`. Do not list a `.template.txt` file as `passed` evidence. After executing the native/manual workflow, copy the completed observations into the canonical notes file such as `docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.txt`, replace every TODO line with the real tester or reviewer, ISO-like timestamp, native environment including app package `com.anonymous.bead_count`, the `Evidence reviewed:` summary, the `Reviewed evidence files` list, required evidence notes, execution step notes, expected result notes, outcome notes, and observations, then use that canonical notes file in a `passed` result.

The required notes must keep the exact numbered checklist prefixes generated from `manual-native-plan.json`, for example `E1: Device or simulator platform and OS version`, `S1: Import ...`, and `R1: ...`. A `passed` result is rejected unless its notes or observations explicitly answer every `E*:` required-evidence item, every `S*:` execution step, and every `R*:` expected result for that case.

## Evidence Naming

Save case-specific screenshots, videos, performance output, and notes under `docs/test-cases/native-device-evidence/`. Use names that include the case id so the result file is easy to audit. For case-specific `.png` screenshots, keep the matching `-screenshot-status.txt` artifact from the capture helper and list both files when marking a case as `passed`. For `.mp4` videos, keep the matching `-screenrecord-status.txt` artifact that records the adb `screenrecord` and `pull` commands, output byte count, and output sha256. For `native-runtime-responsiveness`, keep the case-specific `-gfxinfo.txt` artifact from the capture helper.

For every case, including `human-visual-review`, the generated draft must include the base device evidence paths `adb-devices.txt`, `device-props.txt`, `screenshot-status.txt`, `current-screen.png`, `ui-hierarchy-status.txt`, and `current-ui.xml`. Every non-visual-review case must also include at least one case-specific image or video evidence path, one case-specific UI hierarchy XML path with its `-ui-hierarchy-status.txt` artifact, and one case-specific notes file.

Suggested names:

| Case id | Suggested evidence files |
| --- | --- |
| `native-pattern-generated-grid` | `native-pattern-generated-grid-busy.png`, `native-pattern-generated-grid-busy-ui.xml`, `native-pattern-generated-grid-detail.png`, `native-pattern-generated-grid-detail-ui.xml`, `native-pattern-generated-grid-notes.txt` |
| `native-pattern-downloaded-webp` | `native-pattern-downloaded-webp-picker.png`, `native-pattern-downloaded-webp-picker-ui.xml`, `native-pattern-downloaded-webp-result.png`, `native-pattern-downloaded-webp-result-ui.xml`, `native-pattern-downloaded-webp-notes.txt` |
| `native-excel-import` | `native-excel-import-before.png`, `native-excel-import-before-ui.xml`, `native-excel-import-after-main.png`, `native-excel-import-after-main-ui.xml`, `native-excel-import-filtered-rows.png`, `native-excel-import-filtered-rows-ui.xml`, `native-excel-import-empty-failure.png`, `native-excel-import-empty-failure-ui.xml`, `native-excel-import-notes.txt` |
| `native-backup-import` | `native-backup-import-before.png`, `native-backup-import-before-ui.xml`, `native-backup-import-after.png`, `native-backup-import-after-ui.xml`, `native-backup-import-missing-image-warning.png`, `native-backup-import-missing-image-warning-ui.xml`, `native-backup-import-dirty-sanitized.png`, `native-backup-import-dirty-sanitized-ui.xml`, `native-backup-import-invalid-nonzip.png`, `native-backup-import-invalid-nonzip-ui.xml`, `native-backup-import-corrupt-manifest.png`, `native-backup-import-corrupt-manifest-ui.xml`, `native-backup-import-missing-manifest.png`, `native-backup-import-missing-manifest-ui.xml`, `native-backup-import-incompatible-version.png`, `native-backup-import-incompatible-version-ui.xml`, `native-backup-import-incomplete-failure.png`, `native-backup-import-incomplete-failure-ui.xml`, `native-backup-import-notes.txt` |
| `native-export-share-sheets` | `native-export-share-sheets-inventory-share-sheet.png`, `native-export-share-sheets-inventory-share-sheet-ui.xml`, `native-export-share-sheets-backup-share-sheet.png`, `native-export-share-sheets-backup-share-sheet-ui.xml`, `native-export-share-sheets-pattern-share-sheet.png`, `native-export-share-sheets-pattern-share-sheet-ui.xml`, `native-export-share-sheets-completion.png`, `native-export-share-sheets-completion-ui.xml`, `native-export-share-sheets-notes.txt` |
| `native-runtime-responsiveness` | `native-runtime-responsiveness-recognition.png`, `native-runtime-responsiveness-recognition-ui.xml`, `native-runtime-responsiveness-recognition-gfxinfo.txt`, `native-runtime-responsiveness-backup-import.png`, `native-runtime-responsiveness-backup-import-ui.xml`, `native-runtime-responsiveness-backup-import-gfxinfo.txt`, `native-runtime-responsiveness-backup-export.mp4` plus `native-runtime-responsiveness-backup-export-screenrecord-status.txt`, `native-runtime-responsiveness-backup-export-ui.xml`, `native-runtime-responsiveness-backup-export-gfxinfo.txt`, `native-runtime-responsiveness-notes.txt` |
| `native-zoom-gesture` | `native-zoom-gesture-viewer-open.png`, `native-zoom-gesture-viewer-open-ui.xml`, `native-zoom-gesture-pinch-zoomed.png`, `native-zoom-gesture-pinch-zoomed-ui.xml`, `native-zoom-gesture-dragged-zoomed.png`, `native-zoom-gesture-dragged-zoomed-ui.xml`, `native-zoom-gesture-viewer-closed.png`, `native-zoom-gesture-viewer-closed-ui.xml`, `native-zoom-gesture-notes.txt` |
| `human-visual-review` | `human-visual-review-notes.txt`, `native-visual-review-inventory.png`, `native-visual-review-inventory-ui.xml`, `native-visual-review-pattern-detail.png`, `native-visual-review-pattern-detail-ui.xml`, `native-visual-review-account-export.png`, `native-visual-review-account-export-ui.xml`; videos also need matching `-screenrecord-status.txt` |

Every `passed` result must include at least as many evidence entries as the `requiredEvidence` list for that case in `manual-native-plan.json`. Evidence paths must be supported repo-relative paths under `docs/`, `src/`, or `scripts/`, or the root `App.tsx`; absolute paths and ad-hoc relative paths are rejected. For example:

```json
"evidence": [
  "docs/test-cases/native-device-evidence/adb-devices.txt",
  "docs/test-cases/native-device-evidence/device-props.txt",
  "docs/test-cases/native-device-evidence/screenshot-status.txt",
  "docs/test-cases/native-device-evidence/current-screen.png",
  "docs/test-cases/native-device-evidence/ui-hierarchy-status.txt",
  "docs/test-cases/native-device-evidence/current-ui.xml",
  "docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy.png",
  "docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy-screenshot-status.txt",
  "docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail.png",
  "docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail-screenshot-status.txt",
  "docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail-ui.xml",
  "docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail-ui-hierarchy-status.txt",
  "docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.txt"
]
```

For `passed` cases, `npm run test:manual-plan` validates evidence substance, not just path existence:

- Repo-relative evidence must be a file, not a directory.
- `.png` evidence must have a valid PNG signature and positive width and height.
- `.png` evidence must not be visually flat, mostly blank white, or mostly blank dark.
- `.json` evidence must be parseable JSON.
- `.txt`, `.md`, `.csv`, `.log`, `.xml`, `.ts`, and `.tsx` evidence must contain nonblank text.
- Case-specific notes evidence must live under `docs/test-cases/native-device-evidence/` and must not contain TODO placeholders or the generated notes-template warning.
- `.mp4` evidence must be at least 1024 bytes and start with an MP4 `ftyp` box. Other binary evidence must be at least 1024 bytes.
- UI hierarchy XML evidence must have an XML declaration, a `<hierarchy>` root, at least one `<node>`, and at least one `text`, `content-desc`, or `resource-id` attribute.
- Every `passed` result must list base device evidence with the saved `adb devices -l` command output, a successful adb exit code, an online adb device row, saved `getprop` command output from the same online adb device serial with non-placeholder populated device properties, a successful `adb exec-out screencap -p` status from the same online adb device serial writing to `current-screen.png`, a successful `uiautomator dump` plus `adb pull` status from the same online adb device serial writing to `current-ui.xml`, `outputBytes`, `outputSha256`, the current native screen capture, and the current UI hierarchy XML. Every non-visual-review `passed` result must also include at least one case-specific native image or video evidence file and at least one case-specific UI hierarchy XML evidence file under `docs/test-cases/native-device-evidence/`.
- Every case-specific `.png` evidence file in a non-visual-review `passed` result must have a matching `-screenshot-status.txt` artifact showing a successful `adb exec-out screencap -p` command from the same online adb device serial writing to that `.png`, with `outputBytes` and `outputSha256` matching the saved PNG file.
- Every visual-review `.png` evidence file in a `human-visual-review` `passed` result must also have a matching `-screenshot-status.txt` artifact from the same online adb device serial writing to that `.png`, with `outputBytes` and `outputSha256` matching the saved PNG file.
- Every `.mp4` evidence file in a `passed` result must have a matching `-screenrecord-status.txt` artifact showing successful adb `screenrecord` and `pull` commands from the same online adb device serial, pulling to that `.mp4`, with `outputBytes` and `outputSha256` matching the saved MP4 file.
- Every case-specific `-ui.xml` evidence file in a `passed` result must have a matching `-ui-hierarchy-status.txt` artifact showing successful adb `uiautomator dump` and `pull` commands from the same online adb device serial, pulling to that XML file, with `outputBytes` and `outputSha256` matching the saved XML file.
- Every capture label in a `passed` result must include matching `-focus.txt` and `-activity-top.txt` foreground artifacts from the same online adb device serial, and those artifacts must show `com.anonymous.bead_count` in the current focus or top activity at capture time.
- A `passed` `native-pattern-generated-grid` result must include native media and UI hierarchy XML evidence for busy and detail states.
- A `passed` `native-pattern-downloaded-webp` result must include native media and UI hierarchy XML evidence for picker and result states.
- A `passed` `native-excel-import` result must include native media and UI hierarchy XML evidence for before, after-main, filtered-rows, and empty-failure states.
- A `passed` `native-backup-import` result must include native media and UI hierarchy XML evidence for before, after, missing-image-warning, dirty-sanitized, invalid-nonzip, corrupt-manifest, missing-manifest, incompatible-version, and incomplete-failure states.
- A `passed` `native-export-share-sheets` result must include native media and UI hierarchy XML evidence for inventory-share-sheet, backup-share-sheet, pattern-share-sheet, and completion states.
- A `passed` `native-runtime-responsiveness` result must include case-specific media, UI hierarchy XML, and `-gfxinfo.txt` artifacts for recognition, backup import, and backup export. Each `-gfxinfo.txt` artifact must come from `adb shell dumpsys gfxinfo com.anonymous.bead_count` on the same online adb device serial, with successful exitCode and Android frame timing output.
- A `passed` `native-zoom-gesture` result must include native media and UI hierarchy XML evidence for viewer-open, pinch-zoomed, dragged-zoomed, and viewer-closed states.
- A `passed` `human-visual-review` result must include the saved Web visual review reports and native visual-review media plus UI hierarchy XML evidence for inventory, pattern detail, and account/export screens under `docs/test-cases/native-device-evidence/`, using the `native-visual-review-inventory`, `native-visual-review-pattern-detail`, and `native-visual-review-account-export` evidence groups.
- For `passed` cases, the verifier also checks the case-specific notes or observations for required evidence checklist coverage, plan step coverage, expected result coverage, and required outcome details. Record the literal required-evidence checklist entries with their `E*:` prefixes, execution steps with their `S*:` prefixes, expected results with their `R*:` prefixes, and outcome words that matter for each case, such as `grid-color-count`, `F2=40`, `native share sheet`, `busy state`, `pinch zoom`, and `native screens`.

## Case Execution Checklist

For each case, follow the `steps` and `expectedResults` in `manual-native-plan.json`, then record the executed result in `docs/test-cases/manual-native-results.completed-candidate.json`. Do not edit `docs/test-cases/manual-native-results.json` directly; the live result file is only written by the apply helper after readiness accepts the completed candidate.

`native-pattern-generated-grid`:

- Completion blockers covered when passed: `方便使用：常用流程可快捷完成且状态清晰`, `导入拼豆图纸并自动识别数量`, `多次测试并保证功能正确性`, `测试所有功能`, `测试所有 UI`, `测试用例尽可能覆盖`.
- Import `docs/test-cases/patterns/generated-grid-pattern.jpg` through the native image picker.
- Capture busy/import state when possible and the recognized pattern detail.
- Suggested capture commands: `CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence` and `CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=detail npm run test:native-case-evidence`.
- Keep the screenshot, matching screenshot status, UI hierarchy XML, and matching UI hierarchy status for both busy and detail states.
- Confirm `grid-color-count` and counts for `F2=40`, `B2=30`, and `C5=15`.

`native-pattern-downloaded-webp`:

- Completion blockers covered when passed: `方便使用：常用流程可快捷完成且状态清晰`, `导入拼豆图纸并自动识别数量`, `多次测试并保证功能正确性`, `测试所有功能`, `测试所有 UI`, `测试用例尽可能覆盖`.
- Import `docs/test-cases/patterns/pixelbeads-cute-cat.webp` through the native image picker.
- Record whether the picker accepts the cute-cat WebP directly or returns a normalized asset.
- Repeat the native picker import with `docs/test-cases/patterns/pixelbeads-spongebob.webp`.
- Record whether the picker accepts the SpongeBob WebP directly or returns a normalized asset.
- Suggested capture commands: `CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=picker npm run test:native-case-evidence` and `CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=result npm run test:native-case-evidence`.
- Keep the screenshot, matching screenshot status, UI hierarchy XML, and matching UI hierarchy status for both picker and result states.
- Capture success or the user-visible failure state; a silent hang is a failure.

`native-excel-import`:

- Completion blockers covered when passed: `方便使用：常用流程可快捷完成且状态清晰`, `多次测试并保证功能正确性`, `测试所有功能`, `测试所有 UI`, `测试用例尽可能覆盖`.
- Create or use an account with visible F2, B2, and C5 inventory before import.
- Import `docs/test-cases/ui/web-import-deltas.xlsx` through the native document picker.
- Import `docs/test-cases/ui/web-missing-amount-deltas.xlsx` through the native document picker.
- Import `docs/test-cases/ui/web-empty-deltas.xlsx` through the native document picker.
- Suggested capture commands: `CASE_ID=native-excel-import CAPTURE_LABEL=before npm run test:native-case-evidence`, `CASE_ID=native-excel-import CAPTURE_LABEL=after-main npm run test:native-case-evidence`, `CASE_ID=native-excel-import CAPTURE_LABEL=filtered-rows npm run test:native-case-evidence`, and `CASE_ID=native-excel-import CAPTURE_LABEL=empty-failure npm run test:native-case-evidence`.
- Keep the screenshot, matching screenshot status, UI hierarchy XML, and matching UI hierarchy status for each Excel state.
- Capture that the main Excel import applies F2 +11, B2 +4, and C5 -2 and shows the three-color completion notice.
- Capture that missing, zero, and fractional quantity rows are ignored while only the valid B2 +6 row is applied.
- Capture the empty Excel failure notice and confirm inventory remains unchanged.

`native-backup-import`:

- Completion blockers covered when passed: `方便使用：常用流程可快捷完成且状态清晰`, `支持导入导出账号内容`, `多次测试并保证功能正确性`, `测试所有功能`, `测试所有 UI`, `测试用例尽可能覆盖`.
- Switch to or create an account that does not already contain the backup data.
- Import `docs/test-cases/ui/web-import-backup.zip` through the native document picker.
- Import `docs/test-cases/ui/web-missing-pattern-image-backup.zip` through the native document picker.
- Import `docs/test-cases/ui/web-malformed-pattern-image-map-backup.zip` through the native document picker.
- Import `docs/test-cases/ui/web-dirty-backup.zip` through the native document picker.
- Import `docs/test-cases/ui/web-invalid-backup.zip`, `docs/test-cases/ui/web-corrupt-manifest-backup.zip`, `docs/test-cases/ui/web-missing-manifest-backup.zip`, and `docs/test-cases/ui/web-incompatible-backup.zip` through the native document picker.
- Import `docs/test-cases/ui/web-incomplete-backup.zip` through the native document picker.
- Suggested capture commands: `CASE_ID=native-backup-import CAPTURE_LABEL=before npm run test:native-case-evidence`, `CASE_ID=native-backup-import CAPTURE_LABEL=after npm run test:native-case-evidence`, `CASE_ID=native-backup-import CAPTURE_LABEL=missing-image-warning npm run test:native-case-evidence`, `CASE_ID=native-backup-import CAPTURE_LABEL=dirty-sanitized npm run test:native-case-evidence`, `CASE_ID=native-backup-import CAPTURE_LABEL=invalid-nonzip npm run test:native-case-evidence`, `CASE_ID=native-backup-import CAPTURE_LABEL=corrupt-manifest npm run test:native-case-evidence`, `CASE_ID=native-backup-import CAPTURE_LABEL=missing-manifest npm run test:native-case-evidence`, `CASE_ID=native-backup-import CAPTURE_LABEL=incompatible-version npm run test:native-case-evidence`, and `CASE_ID=native-backup-import CAPTURE_LABEL=incomplete-failure npm run test:native-case-evidence`.
- Keep the screenshot, matching screenshot status, UI hierarchy XML, and matching UI hierarchy status for each backup state: before, after, missing-image-warning, dirty-sanitized, invalid-nonzip, corrupt-manifest, missing-manifest, incompatible-version, and incomplete-failure.
- Capture the target account before import and inventory or pattern detail after merge.
- Capture the missing-pattern-image warning, confirm the pattern detail remains available, and confirm the missing image zoom entry is disabled.
- Capture the malformed-pattern-image-map warning, confirm the pattern detail remains available, and confirm the missing image zoom entry is disabled.
- Capture the dirty backup sanitization result, confirm invalid fractional, negative, unknown, and empty rows are filtered, and confirm the valid dirty backup pattern remains available.
- Capture invalid, corrupt-manifest, missing-manifest, and incompatible-version backup failure notices, and confirm each one leaves inventory, patterns, and active account unchanged.
- Capture the incomplete-backup failure notice and confirm inventory, patterns, and active account stay unchanged.

`native-export-share-sheets`:

- Completion blockers covered when passed: `方便使用：常用流程可快捷完成且状态清晰`, `支持导入导出账号内容`, `多次测试并保证功能正确性`, `测试所有功能`, `测试所有 UI`, `测试用例尽可能覆盖`.
- On an account with inventory and at least one recognized pattern, export inventory Excel, full backup ZIP, and a pattern workbook.
- Capture the inventory export native share sheet, backup export native share sheet, pattern export native share sheet, and app completion notice after returning.
- Suggested capture commands: `CASE_ID=native-export-share-sheets CAPTURE_LABEL=inventory-share-sheet npm run test:native-case-evidence`, `CASE_ID=native-export-share-sheets CAPTURE_LABEL=backup-share-sheet npm run test:native-case-evidence`, `CASE_ID=native-export-share-sheets CAPTURE_LABEL=pattern-share-sheet npm run test:native-case-evidence`, and `CASE_ID=native-export-share-sheets CAPTURE_LABEL=completion npm run test:native-case-evidence`.
- Keep the screenshot, matching screenshot status, UI hierarchy XML, and matching UI hierarchy status for each share sheet and completion state.
- Notes must list all three export actions and whether each share sheet opened and returned cleanly.

`native-runtime-responsiveness`:

- Completion blockers covered when passed: `方便使用：常用流程可快捷完成且状态清晰`, `使用功能按钮时不能无提示卡住，长操作完成时提示`, `多次测试并保证功能正确性`, `测试所有功能`, `测试所有 UI`, `测试用例尽可能覆盖`.
- Run generated-grid recognition, backup import, and backup export.
- Observe busy labels, disabled conflicting buttons, completion/failure notices, and approximate delay.
- Suggested capture commands: `CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=recognition npm run test:native-case-evidence`, `CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=backup-import npm run test:native-case-evidence`, and `CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=backup-export CAPTURE_VIDEO=1 npm run test:native-case-evidence`.
- Keep the screenshot or video, matching capture status, UI hierarchy XML, matching UI hierarchy status, and gfxinfo performance artifact for recognition, backup import, and backup export. Backup export must keep the MP4 and matching screenrecord status when video is used.
- Write notes for all three long actions covering observed delay or duration, disabled conflicting buttons, and completion or failure feedback.

`native-zoom-gesture`:

- Completion blockers covered when passed: `方便使用：常用流程可快捷完成且状态清晰`, `UI 符合现代审美且可读`, `多次测试并保证功能正确性`, `测试所有功能`, `测试所有 UI`, `测试用例尽可能覆盖`.
- Open a recognized pattern detail, then open the full-screen image viewer.
- Pinch zoom, drag while zoomed, and close the viewer.
- Suggested capture commands: `CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-open npm run test:native-case-evidence`, `CASE_ID=native-zoom-gesture CAPTURE_LABEL=pinch-zoomed npm run test:native-case-evidence`, `CASE_ID=native-zoom-gesture CAPTURE_LABEL=dragged-zoomed npm run test:native-case-evidence`, and `CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-closed npm run test:native-case-evidence`.
- Keep the screenshot, matching screenshot status, UI hierarchy XML, and matching UI hierarchy status for viewer-open, pinch-zoomed, dragged-zoomed, and viewer-closed states.
- Capture the opened viewer, zoomed state, dragged-while-zoomed state, and closed/returned state, then write notes confirming pinch, drag, close-control behavior, and any clipping or overlap.

`human-visual-review`:

- Completion blockers covered when passed: `方便使用：常用流程可快捷完成且状态清晰`, `UI 符合现代审美且可读`, `多次测试并保证功能正确性`, `测试所有功能`, `测试所有 UI`, `测试用例尽可能覆盖`.
- Review the saved Web screenshot matrix in `docs/test-cases/ui/`.
- Review the native inventory, pattern detail, and account/export screens exercised above on the tested device or simulator.
- Suggested capture commands: `CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-inventory npm run test:native-case-evidence`, `CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-pattern-detail npm run test:native-case-evidence`, and `CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-account-export npm run test:native-case-evidence`.
- Keep the screenshot or video, matching capture status, UI hierarchy XML, and matching UI hierarchy status for native inventory, pattern detail, and account/export screens. Videos must keep matching screenrecord status.
- Record reviewer, date, reviewed Web screenshot groups, reviewed native inventory, pattern detail, and account/export screen groups, and any visual issues. If it passes, state why there is no material clipping, overlap, hidden control, or confusing long-action state.

## Filling the completed candidate

Use `docs/test-cases/manual-native-results.template.json` for shape reference, but do not update `docs/test-cases/manual-native-results.json` directly. The live file is only written by the apply helper after readiness accepts a separate completed-candidate JSON.

`docs/test-cases/manual-native-results.device-draft.json` can be used as a shape reference after device execution because it already includes the required case ids and suggested evidence paths. Copy the executed case data into `docs/test-cases/manual-native-results.completed-candidate.json`, not the live result file, only after replacing every TODO with real tester or reviewer, ISO-like timestamp, native environment including app package `com.anonymous.bead_count`, reviewed evidence, required evidence notes, execution step notes, expected result notes, outcome notes, and observations.

The generated draft exposes `requiredEvidenceChecklist`, `requiredStepChecklist`, and `expectedResultChecklist` prompts. Keep the exact `E*`, `S*`, and `R*` prefixes when transferring completed notes into the completed candidate.

The draft also includes `requiredEvidenceChecklist` and `requiredOutcomeNotes` for each case. These are prompts for what the real notes or observations must say; they are not execution evidence by themselves.

For a safer write path, initialize a separate completed-candidate JSON from the generated skeleton, fill it outside the live file, then run:

```bash
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init
```

The initializer copies the pending TODO skeleton at `docs/test-cases/manual-native-results.completed-candidate.skeleton.json` only when the candidate target does not already exist. It refuses to create the default suggested candidate until all native/manual capture artifacts and canonical notes exist, refuses to overwrite files, symlinks, hardlinks to protected sources, or directories, refuses the live/template/draft/skeleton paths, writes `docs/test-cases/native-manual-result-candidate-init-report.json`, and does not edit `manual-native-results.json`. The initialized candidate is still not completion evidence: it must keep `overallStatus: pending` until a tester replaces every TODO with observed real native execution evidence, then runs readiness before apply.

Before replacing TODO values in the completed candidate, regenerate the result-entry checklist:

```bash
npm run test:native-manual-result-entry-checklist
```

This writes `docs/test-cases/native-manual-result-entry-checklist.md` and `docs/test-cases/native-manual-result-entry-checklist-report.json`. Use it while filling the candidate so every case updates `status`, `tester`, `executedAt`, `environment`, `evidence`, `captureCommands`, `requiredEvidenceChecklist`, `requiredStepChecklist`, `expectedResultChecklist`, `requiredOutcomeNotes`, and `observations`, and so the canonical notes file plus every queue artifact evidence file are listed. The checklist remains blocked while evidence files are missing and must not be treated as completion evidence.

After replacing every TODO in the candidate with observed native/manual results, run the read-only readiness preflight:

```bash
MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json npm run test:native-result-readiness
```

It writes `docs/test-cases/native-manual-result-readiness-report.json`, rejects unsafe result sources, placeholder or pending-only candidates, and keeps `readyForApply=false` while the execution queue still has missing evidence files. It does not edit `manual-native-results.json` and must not be treated as completion evidence.

Only after readiness succeeds, run:

```bash
MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json npm run test:native-result-apply
```

The apply helper first runs `MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:manual-plan` with its apply-only completion gate, rejects symlink or directory candidates, `manual-native-results.template.json`, `manual-native-results.device-draft.json`, `manual-native-results.completed-candidate.skeleton.json`, the live `manual-native-results.json`, candidate-init/apply/queue/readiness report-shaped files, and malformed manual summaries or result objects as direct sources, and only then replaces `docs/test-cases/manual-native-results.json`. Without `MANUAL_NATIVE_RESULTS_PATH`, it writes a no-op report and does not update the live result file.

Run `npm run test:native-result-readiness-negative` and `npm run test:native-result-apply-negative` before relying on this write path. The readiness negative verifier rejects live, template, generated-draft, candidate-skeleton, candidate-init/apply/queue/readiness report path, copied-placeholder, invalid-JSON, symlink, hardlink-to-disallowed-source, directory, report-shaped, missing or wrong schema version, non-object candidate, missing or non-object summary, missing or non-array result entries, malformed-summary, malformed-result, pending-only, duplicate-case, unknown-case, missing-required-case, passed-evidence, passed stale app source fingerprint, passed blocked runtime language, passed missing capture commands, passed duplicate capture commands, passed mismatched capture commands, passed environment missing app package, passed invalid capture provenance evidence, passed missing reviewed evidence files, passed missing reviewed base device evidence files, passed reviewed evidence mentioned only in notes prose, passed missing reviewed notes evidence files, passed undeclared reviewed evidence files, duplicate result evidence paths, passed duplicate reviewed evidence file paths, passed duplicate reviewed evidence sections, passed missing evidence review summary, passed thin evidence review summary, passed missing notes app source fingerprint, passed flat screenshot evidence, passed invalid video evidence, passed wrong output video status evidence, passed serial mismatch video status evidence, passed pull serial mismatch video status evidence, passed stale video status evidence, passed missing human review native screen evidence, passed human review notes missing reviewed Web report evidence, passed missing human review account/export UI status evidence, passed invalid gfxinfo evidence, passed invalid UI hierarchy evidence, passed invalid device props evidence, passed stale base screenshot status evidence, passed stale base UI hierarchy status evidence, passed stale case screenshot status evidence, passed wrong output case screenshot status evidence, passed serial mismatch case screenshot status evidence, passed wrong app foreground evidence, passed missing foreground focus evidence, missing, queue-incomplete, capture-manifest-incomplete, and capture-artifact-file-missing candidates, then resets the no-op readiness report without modifying `manual-native-results.json`. The apply negative verifier rejects live, template, generated-draft, candidate-skeleton, candidate-init/apply/queue/readiness report path, copied-placeholder, invalid-JSON, symlink, hardlink-to-disallowed-source, directory, report-shaped, missing or wrong schema version, non-object candidate, missing or non-object summary, missing or non-array result entries, malformed-summary, malformed-result, pending-only, duplicate-case, unknown-case, missing-required-case, passed-evidence, passed stale app source fingerprint, passed blocked runtime language, passed missing capture commands, passed duplicate capture commands, passed mismatched capture commands, passed environment missing app package, passed invalid capture provenance evidence, passed missing reviewed evidence files, passed missing reviewed base device evidence files, passed reviewed evidence mentioned only in notes prose, passed missing reviewed notes evidence files, passed undeclared reviewed evidence files, duplicate result evidence paths, passed duplicate reviewed evidence file paths, passed duplicate reviewed evidence sections, passed missing evidence review summary, passed thin evidence review summary, passed missing notes app source fingerprint, passed flat screenshot evidence, passed invalid video evidence, passed wrong output video status evidence, passed serial mismatch video status evidence, passed pull serial mismatch video status evidence, passed stale video status evidence, passed missing human review native screen evidence, passed human review notes missing reviewed Web report evidence, passed missing human review account/export UI status evidence, passed invalid gfxinfo evidence, passed invalid UI hierarchy evidence, passed invalid device props evidence, passed stale base screenshot status evidence, passed stale base UI hierarchy status evidence, passed stale case screenshot status evidence, passed wrong output case screenshot status evidence, passed serial mismatch case screenshot status evidence, passed wrong app foreground evidence, passed missing foreground focus evidence, queue-incomplete, capture-manifest-incomplete, capture-artifact-file-missing, incomplete, and missing candidates, verifies post-apply verification failures roll back, then resets the no-op apply report without modifying `manual-native-results.json`.

Before finalizing a handoff or relying on a completed candidate, run:

```bash
npm run test:native-manual-evidence-gaps
npm run test:native-manual-handoff
```

The gap report verifies what evidence is still missing before result entry. The handoff verifier checks that the plan, runbook, generated draft, gap report, capture helper, fixture staging, app launch prep, safe apply helper, apply-negative guardrails, local audit, and completion audit all agree on required cases, evidence names, fixture staging, command flow, and completion boundaries. Neither command executes picker, document-picker, share-sheet, gesture, responsiveness, or visual-review workflows, and neither command must be treated as completion evidence.

For every executed case:

- Set `status` to `passed`, `failed`, or `blocked`.
- Fill `tester`, `executedAt`, and `environment`. For `passed` results, `environment` must identify the Android device or stable simulator model, Android OS or SDK version, app package `com.anonymous.bead_count`, the app build or source revision under test, and the current `App source fingerprint` value from `docs/test-cases/manual-native-plan-report.json`.
- Use an ISO-like timestamp for `executedAt`, for example `2026-07-28T09:30:00+08:00`.
- Add repo-relative evidence paths.
- Write concrete observations. For `passed`, do not leave blocked-runtime language such as no-device, FallbackHome, ANR, pending, or cannot execute.
- Keep and answer every `requiredEvidenceChecklist` item with the exact `E*:` prefix in the case notes or observations.

When every required case has passed, update:

- `summary.overallStatus` to `passed`
- `summary.completionClaim` to a short claim tied to the recorded device/manual evidence
- `summary.testedBy`, `summary.executionWindow`, and `summary.environments`. For a `passed` summary, each `summary.environments` entry must identify the Android device or stable simulator model, Android OS or SDK version, app package `com.anonymous.bead_count`, the app build or source revision under test, and the current `App source fingerprint` value from `docs/test-cases/manual-native-plan-report.json`.

`summary.overallStatus` must match the recorded case statuses: any `blocked` case means `blocked`; otherwise any `failed` case means `failed`; otherwise any `pending` case means `pending`; only all `passed` cases can make it `passed`. A `passed` summary must not retain blocked-runtime language such as no-device, FallbackHome, ANR, pending, or cannot execute. For executed results, `summary.executionWindow` must be a start/end ISO-like timestamp range such as `2026-07-28T09:30:00+08:00/2026-07-28T10:15:00+08:00`; the start must not be after the end, and every executed case `executedAt` must fall inside that window.

Do not mark a case as `passed` from collector output alone. The collector is base evidence; the case still needs the native workflow steps and human-observed result.

## Final Verification Commands

Run these after updating results and adding evidence files:

```bash
npm run typecheck
npm run test:native-app-launch-prep
npm run test:native-device-evidence
npm run test:native-result-draft
npm run test:native-manual-evidence-gaps
npm run test:native-manual-result-entry-checklist
MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json npm run test:native-result-readiness
MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json npm run test:native-result-apply
npm run test:native-result-readiness
npm run test:native-result-readiness-negative
npm run test:native-result-apply-negative
npm run test:native-case-evidence
npm run test:native-manual-capture-commands
npm run test:native-manual-session-script
npm run test:native-manual-session-preflight
npm run test:native-manual-runbook
npm run test:native-manual-handoff
npm run test:native-manual-execution-queue
npm run test:manual-plan
npm run test:local-audit
npm run test:completion-audit
git diff --check
```

Expected status while any case is still pending, blocked, or failed:

- `manual-native-plan-report.json` has `"manualCompletionAchieved": false`
- `completion-audit-report.json` has `"completionAchieved": false`

Expected status only after every required manual/native case passes with evidence:

- `manual-native-plan-report.json` has `"manualCompletionAchieved": true`
- `completion-audit-report.json` no longer lists native/manual blocker groups
