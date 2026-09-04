# Native Manual Execution Queue

This short queue is generated from `manual-native-plan.json`, the pending native result draft, the evidence gap report, and the handoff report. It is a device-execution checklist only: it does not execute native picker, document-picker, share-sheet, gesture, responsiveness, or visual-review workflows; it does not edit `manual-native-results.json`; and it must not be treated as completion evidence.

Status: missing_native_manual_evidence
Required cases: 8
Missing evidence files: 1
Missing E prompts: 55
Missing S prompts: 49
Missing R prompts: 39
Missing Q prompts: 45
Capture commands: 31
Capture manifest ready commands: 0/31
Capture manifest missing artifacts: 0
Capture manifest invalid artifacts: 31
Native rerun gate: blocked_until_new_native_target_signal
Repeat blocked native attempts: false
Native rerun gate reason: Do not repeat prior blocked emulator, package-reuse, quick-capture, picker, share-sheet, gesture, responsiveness, or visual-review attempts before a new native target signal exists.
Acceptable new native target signals:
- An adb device reports state=device and can launch the app UI.
- The host exposes /dev/kvm and emulator -accel-check succeeds.
- A stable simulator session can launch the app UI and collect native picker, share-sheet, gesture, responsiveness, and visual artifacts.

## Verification Commands After A New Signal

Run this complete sequence after a fresh native target signal appears. It is the same native/manual gate sequence exposed by the completion audit and target-gate report.

```bash
npm run test:native-target-signal
npm run test:native-unblocker
npm run test:native-target-signal
npm run test:native-manual-session-script
npm run native-manual-post-signal-check
NATIVE_SESSION_PHASE=prepare RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh
npm run test:native-manual-session-preflight
NATIVE_SESSION_PHASE=capture-preflight RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh
NATIVE_SESSION_PHASE=capture-interactive RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh
npm run test:native-manual-result-entry-checklist
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply
npm run test:completion-audit
```

## Optional Continuous Capture

- Command: `NATIVE_SESSION_PHASE=capture-continuous RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh`
- Use this only after the matching filtered dry run and preflight command set is known to be safe to run without per-capture prompts.
- The post-signal verification sequence keeps interactive capture as the default path.

## Next Actions

1. native-pattern-generated-grid
   - Category: native-pattern-import
   - Fixtures:
     - generated-grid-pattern: docs/test-cases/patterns/generated-grid-pattern.jpg (Known generated native pattern import fixture with expected grid counts F2=40, B2=30, C5=15.)
   - Device fixture targets:
     - generated-grid-pattern: /sdcard/Download/bead-count-test-fixtures/generated-grid-pattern.jpg (47482 bytes, sha256 b0520f2d6d7e29c93dda124c479c075fde361a62f444cc439df7ca7f25b80dc0)
   - Missing evidence: 0
   - Missing evidence recovery: none
   - Missing E prompts: 4
   - Missing S prompts: 4
   - Missing R prompts: 4
   - Missing Q prompts: 4
   - First missing capture: `CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence`
   - Capture manifest: 0/2 ready, 0 missing artifacts, 2 invalid artifacts
   - Capture commands:
     - `CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence`
     - `CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=detail npm run test:native-case-evidence`
   - Capture artifact status:
     - busy: not ready (0 missing artifacts, 1 invalid artifacts)
     - detail: not ready (0 missing artifacts, 1 invalid artifacts)
   - Invalid artifact reasons:
     - busy: docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
     - detail: docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
   - Notes: `docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.template.txt`
   - Result entry: stale_app_source_evidence_needs_recapture
   - Result candidate: initialize `docs/test-cases/manual-native-results.completed-candidate.json` with `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`, replace every TODO, and do not edit `docs/test-cases/manual-native-results.json` directly
   - Canonical notes: `docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.txt`
   - Notes replacement rule: Copy docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.template.txt to docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
   - Candidate evidence uses canonical notes: yes
   - Candidate evidence uses notes template: no
   - Evidence to list in candidate: 21 files including 14 queue artifacts
   - Candidate commands: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`, then `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`, then `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`
   - Required evidence:
     - E1: Device or simulator platform and OS version
     - E2: Screenshot and UI hierarchy of busy/import state during generated grid recognition
     - E3: Screenshot and UI hierarchy of pattern detail counts
     - E4: Tester notes on responsiveness
   - Steps to execute:
     - S1: Run the Expo app on a native simulator or real device.
     - S2: Open Patterns and choose the generated grid JPEG from the image picker.
     - S3: Watch the import while recognition is running.
     - S4: Open the imported pattern detail after success.
   - Expected results:
     - R1: A visible busy label appears while selecting or recognizing the image.
     - R2: Recognition completes without an app freeze or native crash.
     - R3: The result shows success with method or note for grid-color-count.
     - R4: Recognized counts include F2=40, B2=30, and C5=15.
   - Outcome notes to fill:
     - Record the observed recognition method, including grid-color-count if the case passed.
     - Record the expected counts exactly as F2=40, B2=30, and C5=15.
     - Record the busy state, or explain why recognition completed too quickly to capture it.
     - Record responsiveness notes during recognition.
2. native-pattern-downloaded-webp
   - Category: native-pattern-import
   - Fixtures:
     - pixelbeads-cute-cat-webp: docs/test-cases/patterns/pixelbeads-cute-cat.webp (Downloaded real-world Pixelbeads WebP fixture for platform picker and native image normalization validation.)
     - pixelbeads-spongebob-webp: docs/test-cases/patterns/pixelbeads-spongebob.webp (Second downloaded real-world Pixelbeads WebP fixture for broader native picker and image normalization validation.)
   - Device fixture targets:
     - pixelbeads-cute-cat-webp: /sdcard/Download/bead-count-test-fixtures/pixelbeads-cute-cat.webp (290564 bytes, sha256 c53b8d988711f0fbdccd914293079568e073940d989240e01a11f1cccedafcb6)
     - pixelbeads-spongebob-webp: /sdcard/Download/bead-count-test-fixtures/pixelbeads-spongebob.webp (171314 bytes, sha256 580f160fb4cc6fb1213ad19759821891cc8b5f5e93afea58b098f96a768915aa)
   - Missing evidence: 0
   - Missing evidence recovery: none
   - Missing E prompts: 5
   - Missing S prompts: 5
   - Missing R prompts: 3
   - Missing Q prompts: 4
   - First missing capture: `CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=picker npm run test:native-case-evidence`
   - Capture manifest: 0/2 ready, 0 missing artifacts, 2 invalid artifacts
   - Capture commands:
     - `CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=picker npm run test:native-case-evidence`
     - `CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=result npm run test:native-case-evidence`
   - Capture artifact status:
     - picker: not ready (0 missing artifacts, 1 invalid artifacts)
     - result: not ready (0 missing artifacts, 1 invalid artifacts)
   - Invalid artifact reasons:
     - picker: docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-picker-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
     - result: docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-result-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
   - Notes: `docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-notes.template.txt`
   - Result entry: stale_app_source_evidence_needs_recapture
   - Result candidate: initialize `docs/test-cases/manual-native-results.completed-candidate.json` with `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`, replace every TODO, and do not edit `docs/test-cases/manual-native-results.json` directly
   - Canonical notes: `docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-notes.txt`
   - Notes replacement rule: Copy docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-notes.template.txt to docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
   - Candidate evidence uses canonical notes: yes
   - Candidate evidence uses notes template: no
   - Evidence to list in candidate: 21 files including 14 queue artifacts
   - Candidate commands: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`, then `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`, then `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`
   - Required evidence:
     - E1: Device or simulator platform and OS version
     - E2: Screenshot and UI hierarchy of picker WebP state
     - E3: Screenshot and UI hierarchy of success or user-visible failure
     - E4: Notes on cute-cat and SpongeBob picker WebP behavior
     - E5: Tester notes on responsiveness
   - Steps to execute:
     - S1: Run the Expo app on a native simulator or real device.
     - S2: Open Patterns and choose the downloaded cute-cat Pixelbeads WebP fixture.
     - S3: Record whether the platform picker accepts the cute-cat WebP directly or exposes a normalized asset.
     - S4: Repeat the native picker import with the downloaded SpongeBob Pixelbeads WebP fixture.
     - S5: Open the imported pattern detail if recognition succeeds.
   - Expected results:
     - R1: Each downloaded WebP picker path either imports successfully or produces a documented, user-visible failure.
     - R2: If either WebP is imported, recognition completes and the detail view shows the recognition method or note.
     - R3: No silent hang occurs during native image normalization for either downloaded WebP fixture.
   - Outcome notes to fill:
     - Describe the native picker WebP behavior.
     - Record the user-visible success or failure state.
     - State that no silent hang occurred, or mark the case failed/blocked.
     - Record responsiveness notes during image normalization or recognition.
3. native-excel-import
   - Category: native-inventory-import
   - Fixtures:
     - web-import-deltas: docs/test-cases/ui/web-import-deltas.xlsx (Generated Excel workbook with positive and negative inventory deltas for native DocumentPicker import validation.)
     - web-missing-amount-deltas: docs/test-cases/ui/web-missing-amount-deltas.xlsx (Generated Excel workbook with missing, zero, fractional, and one valid inventory delta row for native import filtering validation.)
     - web-empty-deltas: docs/test-cases/ui/web-empty-deltas.xlsx (Generated Excel workbook without importable bead deltas for native empty-import failure validation.)
   - Device fixture targets:
     - web-import-deltas: /sdcard/Download/bead-count-test-fixtures/web-import-deltas.xlsx (16224 bytes, sha256 3f8587774671db7600168debc71c7c90b3b413c8315fe8dd9630e143694738f1)
     - web-missing-amount-deltas: /sdcard/Download/bead-count-test-fixtures/web-missing-amount-deltas.xlsx (16333 bytes, sha256 6854b984b1b63f8a5e8de032920ed6a862dc061fd2cfa44e141194a8cd973890)
     - web-empty-deltas: /sdcard/Download/bead-count-test-fixtures/web-empty-deltas.xlsx (15909 bytes, sha256 9d08eec22996bb42bfc8ed007d721926ae30dbada1353c596581d1c471b46f30)
   - Missing evidence: 0
   - Missing evidence recovery: none
   - Missing E prompts: 6
   - Missing S prompts: 8
   - Missing R prompts: 6
   - Missing Q prompts: 7
   - First missing capture: `CASE_ID=native-excel-import CAPTURE_LABEL=before npm run test:native-case-evidence`
   - Capture manifest: 0/4 ready, 0 missing artifacts, 4 invalid artifacts
   - Capture commands:
     - `CASE_ID=native-excel-import CAPTURE_LABEL=before npm run test:native-case-evidence`
     - `CASE_ID=native-excel-import CAPTURE_LABEL=after-main npm run test:native-case-evidence`
     - `CASE_ID=native-excel-import CAPTURE_LABEL=filtered-rows npm run test:native-case-evidence`
     - `CASE_ID=native-excel-import CAPTURE_LABEL=empty-failure npm run test:native-case-evidence`
   - Capture artifact status:
     - before: not ready (0 missing artifacts, 1 invalid artifacts)
     - after-main: not ready (0 missing artifacts, 1 invalid artifacts)
     - filtered-rows: not ready (0 missing artifacts, 1 invalid artifacts)
     - empty-failure: not ready (0 missing artifacts, 1 invalid artifacts)
   - Invalid artifact reasons:
     - before: docs/test-cases/native-device-evidence/native-excel-import-before-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
     - after-main: docs/test-cases/native-device-evidence/native-excel-import-after-main-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
     - filtered-rows: docs/test-cases/native-device-evidence/native-excel-import-filtered-rows-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
     - empty-failure: docs/test-cases/native-device-evidence/native-excel-import-empty-failure-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
   - Notes: `docs/test-cases/native-device-evidence/native-excel-import-notes.template.txt`
   - Result entry: stale_app_source_evidence_needs_recapture
   - Result candidate: initialize `docs/test-cases/manual-native-results.completed-candidate.json` with `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`, replace every TODO, and do not edit `docs/test-cases/manual-native-results.json` directly
   - Canonical notes: `docs/test-cases/native-device-evidence/native-excel-import-notes.txt`
   - Notes replacement rule: Copy docs/test-cases/native-device-evidence/native-excel-import-notes.template.txt to docs/test-cases/native-device-evidence/native-excel-import-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
   - Candidate evidence uses canonical notes: yes
   - Candidate evidence uses notes template: no
   - Evidence to list in candidate: 35 files including 28 queue artifacts
   - Candidate commands: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`, then `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`, then `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`
   - Required evidence:
     - E1: Device or simulator platform and OS version
     - E2: Screenshot and UI hierarchy before Excel import showing target inventory
     - E3: Screenshot and UI hierarchy after main Excel import showing updated inventory
     - E4: Screenshot and UI hierarchy showing missing, zero, and fractional rows ignored
     - E5: Screenshot and UI hierarchy of empty Excel failure notice and unchanged inventory
     - E6: Tester notes on DocumentPicker behavior and responsiveness
   - Steps to execute:
     - S1: Run the Expo app on a native simulator or real device.
     - S2: Seed or create an account with F2, B2, and C5 inventory so import deltas can be checked before and after.
     - S3: Open Data and import the main Excel delta fixture through the native document picker.
     - S4: Confirm positive and negative deltas are applied and the visible completion notice reports three processed bead colors.
     - S5: Import the missing-amount Excel fixture through the native document picker.
     - S6: Confirm missing, zero, and fractional quantity rows are ignored while the valid B2 delta is applied.
     - S7: Import the empty Excel fixture through the native document picker.
     - S8: Confirm the empty-import friendly failure notice appears and inventory remains unchanged.
   - Expected results:
     - R1: A visible busy label appears while selecting or parsing Excel.
     - R2: The main Excel import applies F2 +11, B2 +4, and C5 -2 to the active account.
     - R3: The missing-amount Excel import only applies the valid B2 +6 row.
     - R4: The empty Excel import fails with a visible actionable error.
     - R5: Failed or ignored Excel rows do not create no-op inventory records.
     - R6: The app clears busy state and remains responsive after each import.
   - Outcome notes to fill:
     - Record the target inventory before Excel import.
     - Record the main Excel import completion notice and the three processed bead colors.
     - Confirm F2 +11, B2 +4, and C5 -2 were applied to the active account.
     - Record that missing, zero, and fractional Excel rows were ignored.
     - Confirm the missing-amount workbook applied only the valid B2 +6 row.
     - Record the empty Excel import failure notice and unchanged inventory.
     - Record DocumentPicker behavior, busy labels, and responsiveness during Excel imports.
4. native-backup-import
   - Category: native-backup
   - Fixtures:
     - web-import-backup: docs/test-cases/ui/web-import-backup.zip (Generated backup ZIP fixture for native restore into another account.)
     - web-incomplete-backup: docs/test-cases/ui/web-incomplete-backup.zip (Generated incomplete backup ZIP fixture for native DocumentPicker error handling validation.)
     - web-missing-pattern-image-backup: docs/test-cases/ui/web-missing-pattern-image-backup.zip (Generated backup ZIP fixture whose manifest references a missing pattern image, for native partial image-restore validation.)
     - web-malformed-pattern-image-map-backup: docs/test-cases/ui/web-malformed-pattern-image-map-backup.zip (Generated backup ZIP fixture whose manifest contains a malformed pattern image mapping, for native partial image-restore validation.)
     - web-dirty-backup: docs/test-cases/ui/web-dirty-backup.zip (Generated backup ZIP fixture with fractional, negative, unknown, and empty rows for native import sanitization validation.)
     - web-invalid-backup: docs/test-cases/ui/web-invalid-backup.zip (Generated non-ZIP backup fixture for native DocumentPicker unreadable-backup error validation.)
     - web-corrupt-manifest-backup: docs/test-cases/ui/web-corrupt-manifest-backup.zip (Generated backup ZIP fixture with corrupt JSON manifest for native DocumentPicker parse-error validation.)
     - web-missing-manifest-backup: docs/test-cases/ui/web-missing-manifest-backup.zip (Generated backup ZIP fixture without bead-count-backup.json for native DocumentPicker missing-manifest validation.)
     - web-incompatible-backup: docs/test-cases/ui/web-incompatible-backup.zip (Generated backup ZIP fixture with incompatible backup version for native DocumentPicker compatibility-error validation.)
   - Device fixture targets:
     - web-import-backup: /sdcard/Download/bead-count-test-fixtures/web-import-backup.zip (111960 bytes, sha256 95bdf5d70b9ecc14666aeaab6e493b4594c3a56edcd52fc5cf51f4eded291691)
     - web-incomplete-backup: /sdcard/Download/bead-count-test-fixtures/web-incomplete-backup.zip (239 bytes, sha256 81de7012ef14f3e451e3d79dbfeff16ddd8090126b377034bbccbe2b2fa1b334)
     - web-missing-pattern-image-backup: /sdcard/Download/bead-count-test-fixtures/web-missing-pattern-image-backup.zip (1298 bytes, sha256 ef0e8b861a42e4e1353242bd2cd0428fffb1d84b7ad29ee194e53969d52e4722)
     - web-malformed-pattern-image-map-backup: /sdcard/Download/bead-count-test-fixtures/web-malformed-pattern-image-map-backup.zip (49003 bytes, sha256 15bb0cd3ef709b57f61150ca9dff4d5eb84ca000659ca2499f0debb551729c2a)
     - web-dirty-backup: /sdcard/Download/bead-count-test-fixtures/web-dirty-backup.zip (223751 bytes, sha256 c1ca15af71a030355cbfb1d3a7f3a8fe23c22dc496de7c9dbccc2c53429fe919)
     - web-invalid-backup: /sdcard/Download/bead-count-test-fixtures/web-invalid-backup.zip (16 bytes, sha256 30465ac646eb6e290ae838d4575f74a408f32f4992ba89e5af3388ab3573bacb)
     - web-corrupt-manifest-backup: /sdcard/Download/bead-count-test-fixtures/web-corrupt-manifest-backup.zip (157 bytes, sha256 4e0799e858de82c511e497a10f7255b313ffebad8b4ecce6326f4e5566e545ba)
     - web-missing-manifest-backup: /sdcard/Download/bead-count-test-fixtures/web-missing-manifest-backup.zip (141 bytes, sha256 f9b268386319ee226fe5bd78ebad49cc07d7785022975ccce0b9e6db1e62196b)
     - web-incompatible-backup: /sdcard/Download/bead-count-test-fixtures/web-incompatible-backup.zip (236 bytes, sha256 88c914997e49496a20261e53ce65822bebe87c2df0dd64e6d3ed362ac155e193)
   - Missing evidence: 0
   - Missing evidence recovery: none
   - Missing E prompts: 12
   - Missing S prompts: 14
   - Missing R prompts: 13
   - Missing Q prompts: 15
   - First missing capture: `CASE_ID=native-backup-import CAPTURE_LABEL=before npm run test:native-case-evidence`
   - Capture manifest: 0/9 ready, 0 missing artifacts, 9 invalid artifacts
   - Capture commands:
     - `CASE_ID=native-backup-import CAPTURE_LABEL=before npm run test:native-case-evidence`
     - `CASE_ID=native-backup-import CAPTURE_LABEL=after npm run test:native-case-evidence`
     - `CASE_ID=native-backup-import CAPTURE_LABEL=missing-image-warning npm run test:native-case-evidence`
     - `CASE_ID=native-backup-import CAPTURE_LABEL=dirty-sanitized npm run test:native-case-evidence`
     - `CASE_ID=native-backup-import CAPTURE_LABEL=invalid-nonzip npm run test:native-case-evidence`
     - `CASE_ID=native-backup-import CAPTURE_LABEL=corrupt-manifest npm run test:native-case-evidence`
     - `CASE_ID=native-backup-import CAPTURE_LABEL=missing-manifest npm run test:native-case-evidence`
     - `CASE_ID=native-backup-import CAPTURE_LABEL=incompatible-version npm run test:native-case-evidence`
     - `CASE_ID=native-backup-import CAPTURE_LABEL=incomplete-failure npm run test:native-case-evidence`
   - Capture artifact status:
     - before: not ready (0 missing artifacts, 1 invalid artifacts)
     - after: not ready (0 missing artifacts, 1 invalid artifacts)
     - missing-image-warning: not ready (0 missing artifacts, 1 invalid artifacts)
     - dirty-sanitized: not ready (0 missing artifacts, 1 invalid artifacts)
     - invalid-nonzip: not ready (0 missing artifacts, 1 invalid artifacts)
     - corrupt-manifest: not ready (0 missing artifacts, 1 invalid artifacts)
     - missing-manifest: not ready (0 missing artifacts, 1 invalid artifacts)
     - incompatible-version: not ready (0 missing artifacts, 1 invalid artifacts)
     - incomplete-failure: not ready (0 missing artifacts, 1 invalid artifacts)
   - Invalid artifact reasons:
     - before: docs/test-cases/native-device-evidence/native-backup-import-before-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
     - after: docs/test-cases/native-device-evidence/native-backup-import-after-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
     - missing-image-warning: docs/test-cases/native-device-evidence/native-backup-import-missing-image-warning-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
     - dirty-sanitized: docs/test-cases/native-device-evidence/native-backup-import-dirty-sanitized-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
     - invalid-nonzip: docs/test-cases/native-device-evidence/native-backup-import-invalid-nonzip-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
     - corrupt-manifest: docs/test-cases/native-device-evidence/native-backup-import-corrupt-manifest-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
     - missing-manifest: docs/test-cases/native-device-evidence/native-backup-import-missing-manifest-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
     - incompatible-version: docs/test-cases/native-device-evidence/native-backup-import-incompatible-version-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
     - incomplete-failure: docs/test-cases/native-device-evidence/native-backup-import-incomplete-failure-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
   - Notes: `docs/test-cases/native-device-evidence/native-backup-import-notes.template.txt`
   - Result entry: stale_app_source_evidence_needs_recapture
   - Result candidate: initialize `docs/test-cases/manual-native-results.completed-candidate.json` with `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`, replace every TODO, and do not edit `docs/test-cases/manual-native-results.json` directly
   - Canonical notes: `docs/test-cases/native-device-evidence/native-backup-import-notes.txt`
   - Notes replacement rule: Copy docs/test-cases/native-device-evidence/native-backup-import-notes.template.txt to docs/test-cases/native-device-evidence/native-backup-import-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
   - Candidate evidence uses canonical notes: yes
   - Candidate evidence uses notes template: no
   - Evidence to list in candidate: 70 files including 63 queue artifacts
   - Candidate commands: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`, then `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`, then `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`
   - Required evidence:
     - E1: Device or simulator platform and OS version
     - E2: Screenshot and UI hierarchy before import showing target account
     - E3: Screenshot and UI hierarchy after import showing inventory or pattern merge
     - E4: Screenshot and UI hierarchy of missing-pattern-image warning and retained pattern detail
     - E5: Screenshot and UI hierarchy of malformed-pattern-image-map warning and retained pattern detail
     - E6: Screenshot and UI hierarchy showing dirty backup sanitization results
     - E7: Screenshot and UI hierarchy showing invalid non-ZIP backup failure result
     - E8: Screenshot and UI hierarchy showing corrupt-manifest backup failure result
     - E9: Screenshot and UI hierarchy showing missing-manifest backup failure result
     - E10: Screenshot and UI hierarchy showing incompatible-version backup failure result
     - E11: Screenshot and UI hierarchy of incomplete-backup failure notice
     - E12: Tester notes on picker and responsiveness
   - Steps to execute:
     - S1: Run the Expo app on a native simulator or real device.
     - S2: Create or switch to an account that does not already contain the backup data.
     - S3: Open Data and import the backup ZIP fixture through the document picker.
     - S4: Inspect inventory and imported pattern detail after merge.
     - S5: Import the missing-pattern-image backup ZIP fixture through the document picker.
     - S6: Confirm the app keeps the inventory and pattern records while warning that one pattern image was not restored.
     - S7: Import the malformed-pattern-image-map backup ZIP fixture through the document picker.
     - S8: Confirm the app treats the malformed pattern image mapping as a missing image while keeping pattern detail available.
     - S9: Import the dirty backup ZIP fixture through the document picker.
     - S10: Confirm fractional, negative, and unknown inventory rows are sanitized and invalid or empty pattern rows are filtered.
     - S11: Import the invalid non-ZIP, corrupt-manifest, missing-manifest, and incompatible-version backup fixtures through the document picker.
     - S12: Confirm each invalid backup shows the expected friendly failure notice and keeps the account data unchanged.
     - S13: Import the incomplete backup ZIP fixture through the document picker.
     - S14: Confirm the app shows the incomplete-backup failure notice and keeps the account data unchanged.
   - Expected results:
     - R1: A visible busy label appears while importing.
     - R2: The backup import completes with a visible completion notice.
     - R3: Inventory and patterns from the ZIP merge into the active account.
     - R4: Other accounts remain isolated.
     - R5: The missing-pattern-image backup imports inventory and pattern data, disables the missing image zoom entry, and shows a visible one-image-not-restored warning.
     - R6: The malformed-pattern-image-map backup imports inventory and pattern data, treats the malformed image mapping as missing, disables the missing image zoom entry, and shows a visible one-image-not-restored warning.
     - R7: The dirty backup imports only valid positive inventory rows and only retains non-empty valid pattern beads.
     - R8: The invalid non-ZIP backup fails with the unreadable-backup friendly error and leaves account data unchanged.
     - R9: The corrupt-manifest backup fails with the manifest-parse friendly error and leaves account data unchanged.
     - R10: The missing-manifest backup fails with the missing-manifest friendly error and leaves account data unchanged.
     - R11: The incompatible-version backup fails with the incompatible-format friendly error and leaves account data unchanged.
     - R12: The incomplete backup fails with a visible friendly error.
     - R13: The failed incomplete backup import does not change inventory, patterns, or the active account.
   - Outcome notes to fill:
     - Record the target account before import.
     - Record the backup import completion notice.
     - Describe the imported inventory or pattern merge result.
     - State whether other accounts remained isolated.
     - Record the missing-pattern-image backup warning and confirm the pattern detail remains available.
     - Record the malformed-pattern-image-map backup warning and confirm the pattern detail remains available.
     - State whether the missing image zoom entry is disabled.
     - Record the dirty backup sanitization result, including filtered fractional, negative, unknown, invalid, or empty rows.
     - Confirm the valid dirty backup pattern remains available after sanitization.
     - Record the invalid non-ZIP backup unreadable-file failure notice and unchanged account data.
     - Record the corrupt-manifest backup parse failure notice and unchanged account data.
     - Record the missing-manifest backup failure notice and unchanged account data.
     - Record the incompatible-version backup failure notice and unchanged account data.
     - Record the incomplete backup failure notice.
     - State whether inventory, patterns, and active account stayed unchanged after the incomplete backup failure.
5. native-export-share-sheets
   - Category: native-export
   - Fixtures: none
   - Missing evidence: 0
   - Missing evidence recovery: none
   - Missing E prompts: 6
   - Missing S prompts: 5
   - Missing R prompts: 3
   - Missing Q prompts: 5
   - First missing capture: `CASE_ID=native-export-share-sheets CAPTURE_LABEL=inventory-share-sheet npm run test:native-case-evidence`
   - Capture manifest: 0/4 ready, 0 missing artifacts, 4 invalid artifacts
   - Capture commands:
     - `CASE_ID=native-export-share-sheets CAPTURE_LABEL=inventory-share-sheet npm run test:native-case-evidence`
     - `CASE_ID=native-export-share-sheets CAPTURE_LABEL=backup-share-sheet npm run test:native-case-evidence`
     - `CASE_ID=native-export-share-sheets CAPTURE_LABEL=pattern-share-sheet npm run test:native-case-evidence`
     - `CASE_ID=native-export-share-sheets CAPTURE_LABEL=completion npm run test:native-case-evidence`
   - Capture artifact status:
     - inventory-share-sheet: not ready (0 missing artifacts, 1 invalid artifacts)
     - backup-share-sheet: not ready (0 missing artifacts, 1 invalid artifacts)
     - pattern-share-sheet: not ready (0 missing artifacts, 1 invalid artifacts)
     - completion: not ready (0 missing artifacts, 1 invalid artifacts)
   - Invalid artifact reasons:
     - inventory-share-sheet: docs/test-cases/native-device-evidence/native-export-share-sheets-inventory-share-sheet-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
     - backup-share-sheet: docs/test-cases/native-device-evidence/native-export-share-sheets-backup-share-sheet-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
     - pattern-share-sheet: docs/test-cases/native-device-evidence/native-export-share-sheets-pattern-share-sheet-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
     - completion: docs/test-cases/native-device-evidence/native-export-share-sheets-completion-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
   - Notes: `docs/test-cases/native-device-evidence/native-export-share-sheets-notes.template.txt`
   - Result entry: stale_app_source_evidence_needs_recapture
   - Result candidate: initialize `docs/test-cases/manual-native-results.completed-candidate.json` with `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`, replace every TODO, and do not edit `docs/test-cases/manual-native-results.json` directly
   - Canonical notes: `docs/test-cases/native-device-evidence/native-export-share-sheets-notes.txt`
   - Notes replacement rule: Copy docs/test-cases/native-device-evidence/native-export-share-sheets-notes.template.txt to docs/test-cases/native-device-evidence/native-export-share-sheets-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
   - Candidate evidence uses canonical notes: yes
   - Candidate evidence uses notes template: no
   - Evidence to list in candidate: 35 files including 28 queue artifacts
   - Candidate commands: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`, then `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`, then `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`
   - Required evidence:
     - E1: Device or simulator platform and OS version
     - E2: Screenshot and UI hierarchy of inventory export native share sheet
     - E3: Screenshot and UI hierarchy of backup export native share sheet
     - E4: Screenshot and UI hierarchy of pattern export native share sheet
     - E5: Screenshot and UI hierarchy of app completion notice after export
     - E6: Notes listing all three export actions and return behavior
   - Steps to execute:
     - S1: Run the Expo app on a native simulator or real device with at least one recognized pattern.
     - S2: Export inventory Excel from Data.
     - S3: Export full backup ZIP from Data.
     - S4: Export a pattern workbook from the pattern action panel.
     - S5: Dismiss or complete each native share sheet.
   - Expected results:
     - R1: Each export opens a native share sheet when sharing is available.
     - R2: Each export returns to the app without a crash.
     - R3: The app shows a visible completion notice after the export action.
   - Outcome notes to fill:
     - List inventory export, backup export, and pattern export outcomes.
     - Confirm the inventory export native share sheet opened and returned to the app.
     - Confirm the backup export native share sheet opened and returned to the app.
     - Confirm the pattern export native share sheet opened and returned to the app.
     - Record the app completion notice after returning from export.
6. native-runtime-responsiveness
   - Category: native-responsiveness
   - Fixtures:
     - generated-grid-pattern: docs/test-cases/patterns/generated-grid-pattern.jpg (Known generated native pattern import fixture with expected grid counts F2=40, B2=30, C5=15.)
     - web-import-backup: docs/test-cases/ui/web-import-backup.zip (Generated backup ZIP fixture for native restore into another account.)
   - Device fixture targets:
     - generated-grid-pattern: /sdcard/Download/bead-count-test-fixtures/generated-grid-pattern.jpg (47482 bytes, sha256 b0520f2d6d7e29c93dda124c479c075fde361a62f444cc439df7ca7f25b80dc0)
     - web-import-backup: /sdcard/Download/bead-count-test-fixtures/web-import-backup.zip (111960 bytes, sha256 95bdf5d70b9ecc14666aeaab6e493b4594c3a56edcd52fc5cf51f4eded291691)
   - Missing evidence: 0
   - Missing evidence recovery: none
   - Missing E prompts: 8
   - Missing S prompts: 4
   - Missing R prompts: 4
   - Missing Q prompts: 3
   - First missing capture: `CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=recognition npm run test:native-case-evidence`
   - Capture manifest: 0/3 ready, 0 missing artifacts, 3 invalid artifacts
   - Capture commands:
     - `CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=recognition npm run test:native-case-evidence`
     - `CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=backup-import npm run test:native-case-evidence`
     - `CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=backup-export CAPTURE_VIDEO=1 npm run test:native-case-evidence`
   - Capture artifact status:
     - recognition: not ready (0 missing artifacts, 1 invalid artifacts)
     - backup-import: not ready (0 missing artifacts, 1 invalid artifacts)
     - backup-export: not ready (0 missing artifacts, 1 invalid artifacts)
   - Invalid artifact reasons:
     - recognition: docs/test-cases/native-device-evidence/native-runtime-responsiveness-recognition-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
     - backup-import: docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-import-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
     - backup-export: docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-export-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
   - Notes: `docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.template.txt`
   - Result entry: stale_app_source_evidence_needs_recapture
   - Result candidate: initialize `docs/test-cases/manual-native-results.completed-candidate.json` with `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`, replace every TODO, and do not edit `docs/test-cases/manual-native-results.json` directly
   - Canonical notes: `docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.txt`
   - Notes replacement rule: Copy docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.template.txt to docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
   - Candidate evidence uses canonical notes: yes
   - Candidate evidence uses notes template: no
   - Evidence to list in candidate: 31 files including 24 queue artifacts
   - Candidate commands: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`, then `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`, then `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`
   - Required evidence:
     - E1: Device or simulator platform and OS version
     - E2: Screenshot or video and UI hierarchy of recognition responsiveness busy state
     - E3: Gfxinfo artifact captured during recognition responsiveness
     - E4: Screenshot or video and UI hierarchy of backup import responsiveness busy state
     - E5: Gfxinfo artifact captured during backup import responsiveness
     - E6: Video and UI hierarchy of backup export responsiveness busy state
     - E7: Screenrecord status and gfxinfo artifact captured during backup export responsiveness
     - E8: Notes for recognition, backup import, and backup export observed delay or duration, disabled conflicting buttons, and completion or failure feedback
   - Steps to execute:
     - S1: Run pattern recognition using the generated grid fixture.
     - S2: Run backup import using the ZIP fixture.
     - S3: Run backup export on a populated account.
     - S4: During each operation, try switching tabs or tapping a disabled long-action button only after observing the busy state.
   - Expected results:
     - R1: Long actions show clear busy text and do not appear silently stuck.
     - R2: The UI remains observably alive while work is pending.
     - R3: Buttons that would conflict with the running action are disabled.
     - R4: Completion or failure is surfaced in the app.
   - Outcome notes to fill:
     - Record recognition, backup import, and backup export responsiveness.
     - Mention visible busy state and disabled conflicting buttons.
     - Record completion or failure feedback and observed delay or duration.
7. native-zoom-gesture
   - Category: native-gesture
   - Fixtures:
     - generated-grid-pattern: docs/test-cases/patterns/generated-grid-pattern.jpg (Known generated native pattern import fixture with expected grid counts F2=40, B2=30, C5=15.)
   - Device fixture targets:
     - generated-grid-pattern: /sdcard/Download/bead-count-test-fixtures/generated-grid-pattern.jpg (47482 bytes, sha256 b0520f2d6d7e29c93dda124c479c075fde361a62f444cc439df7ca7f25b80dc0)
   - Missing evidence: 1
   - Missing evidence recovery:
     - docs/test-cases/native-device-evidence/native-zoom-gesture-notes.txt: Do not pre-create docs/test-cases/native-device-evidence/native-zoom-gesture-notes.txt. After the native case runs on a real device or stable simulator, copy docs/test-cases/native-device-evidence/native-zoom-gesture-notes.template.txt to docs/test-cases/native-device-evidence/native-zoom-gesture-notes.txt, replace every TODO with observed results, and list only the canonical notes file in completed-candidate evidence.
   - Missing E prompts: 6
   - Missing S prompts: 5
   - Missing R prompts: 3
   - Missing Q prompts: 4
   - First missing capture: `CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-open npm run test:native-case-evidence`
   - Capture manifest: 0/4 ready, 0 missing artifacts, 4 invalid artifacts
   - Capture commands:
     - `CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-open npm run test:native-case-evidence`
     - `CASE_ID=native-zoom-gesture CAPTURE_LABEL=pinch-zoomed npm run test:native-case-evidence`
     - `CASE_ID=native-zoom-gesture CAPTURE_LABEL=dragged-zoomed npm run test:native-case-evidence`
     - `CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-closed npm run test:native-case-evidence`
   - Capture artifact status:
     - viewer-open: not ready (0 missing artifacts, 1 invalid artifacts)
     - pinch-zoomed: not ready (0 missing artifacts, 1 invalid artifacts)
     - dragged-zoomed: not ready (0 missing artifacts, 1 invalid artifacts)
     - viewer-closed: not ready (0 missing artifacts, 1 invalid artifacts)
   - Invalid artifact reasons:
     - viewer-open: docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-open-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
     - pinch-zoomed: docs/test-cases/native-device-evidence/native-zoom-gesture-pinch-zoomed-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
     - dragged-zoomed: docs/test-cases/native-device-evidence/native-zoom-gesture-dragged-zoomed-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
     - viewer-closed: docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-closed-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
   - Notes: `docs/test-cases/native-device-evidence/native-zoom-gesture-notes.template.txt`
   - Result entry: missing_evidence_files
   - Result candidate: initialize `docs/test-cases/manual-native-results.completed-candidate.json` with `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`, replace every TODO, and do not edit `docs/test-cases/manual-native-results.json` directly
   - Canonical notes: `docs/test-cases/native-device-evidence/native-zoom-gesture-notes.txt`
   - Notes replacement rule: Copy docs/test-cases/native-device-evidence/native-zoom-gesture-notes.template.txt to docs/test-cases/native-device-evidence/native-zoom-gesture-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
   - Candidate evidence uses canonical notes: yes
   - Candidate evidence uses notes template: no
   - Evidence to list in candidate: 35 files including 28 queue artifacts
   - Candidate commands: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`, then `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`, then `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`
   - Required evidence:
     - E1: Device or simulator platform and OS version
     - E2: Screenshot and UI hierarchy of full-screen viewer opened
     - E3: Screenshot and UI hierarchy after pinch zoom changes image scale
     - E4: Screenshot and UI hierarchy after dragging while zoomed
     - E5: Screenshot and UI hierarchy after closing the viewer
     - E6: Tester notes confirming pinch, drag, close-control behavior, and clipping or overlap observations
   - Steps to execute:
     - S1: Run the Expo app on a touch-capable native device or simulator.
     - S2: Open a recognized pattern detail.
     - S3: Open the full-screen image viewer.
     - S4: Pinch zoom in and out, then drag the zoomed image.
     - S5: Close the viewer.
   - Expected results:
     - R1: Pinch zoom changes image scale.
     - R2: Dragging works while zoomed.
     - R3: The close control remains usable and text does not overlap it.
   - Outcome notes to fill:
     - Confirm pinch zoom changed image scale.
     - Confirm drag worked while zoomed.
     - Confirm the close control remained usable.
     - Record any native viewer clipping or overlap.
8. human-visual-review
   - Category: manual-visual-review
   - Fixtures:
     - saved-web-screenshots: docs/test-cases/ui (Saved desktop and mobile screenshots for human visual review.)
   - Missing evidence: 0
   - Missing evidence recovery: none
   - Missing E prompts: 8
   - Missing S prompts: 4
   - Missing R prompts: 3
   - Missing Q prompts: 3
   - First missing capture: `CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-inventory npm run test:native-case-evidence`
   - Capture manifest: 0/3 ready, 0 missing artifacts, 3 invalid artifacts
   - Capture commands:
     - `CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-inventory npm run test:native-case-evidence`
     - `CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-pattern-detail npm run test:native-case-evidence`
     - `CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-account-export npm run test:native-case-evidence`
   - Capture artifact status:
     - native-visual-review-inventory: not ready (0 missing artifacts, 1 invalid artifacts)
     - native-visual-review-pattern-detail: not ready (0 missing artifacts, 1 invalid artifacts)
     - native-visual-review-account-export: not ready (0 missing artifacts, 1 invalid artifacts)
   - Invalid artifact reasons:
     - native-visual-review-inventory: docs/test-cases/native-device-evidence/native-visual-review-inventory-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
     - native-visual-review-pattern-detail: docs/test-cases/native-device-evidence/native-visual-review-pattern-detail-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
     - native-visual-review-account-export: docs/test-cases/native-device-evidence/native-visual-review-account-export-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
   - Notes: `docs/test-cases/native-device-evidence/human-visual-review-notes.template.txt`
   - Result entry: stale_app_source_evidence_needs_recapture
   - Result candidate: initialize `docs/test-cases/manual-native-results.completed-candidate.json` with `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`, replace every TODO, and do not edit `docs/test-cases/manual-native-results.json` directly
   - Canonical notes: `docs/test-cases/native-device-evidence/human-visual-review-notes.txt`
   - Notes replacement rule: Copy docs/test-cases/native-device-evidence/human-visual-review-notes.template.txt to docs/test-cases/native-device-evidence/human-visual-review-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
   - Candidate evidence uses canonical notes: yes
   - Candidate evidence uses notes template: no
   - Evidence to list in candidate: 30 files including 21 queue artifacts
   - Candidate commands: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`, then `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`, then `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`
   - Required evidence:
     - E1: Reviewer name
     - E2: Review date
     - E3: List of screenshot groups reviewed
     - E4: Saved Web visual review reports
     - E5: Native inventory screen screenshot or video and UI hierarchy
     - E6: Native pattern detail screen screenshot or video and UI hierarchy
     - E7: Native account/export screen screenshot or video and UI hierarchy
     - E8: Notes for pass or each visual issue, including clipping, overlap, hidden controls, and long-action state clarity
   - Steps to execute:
     - S1: Open saved desktop and mobile screenshots under docs/test-cases/ui.
     - S2: Inspect native screens used in the cases above.
     - S3: Check for modern visual polish, readable hierarchy, obvious controls, and no incoherent overlap.
     - S4: Record any UI issues that automation would not catch.
   - Expected results:
     - R1: Saved Web screenshots look polished and readable.
     - R2: Native screens remain readable on the tested device or simulator.
     - R3: No material text clipping, overlap, hidden controls, or confusing long-action state is observed.
   - Outcome notes to fill:
     - Record reviewer identity and review date.
     - List saved Web screenshots and native inventory, pattern detail, and account/export screens reviewed.
     - State the pass/fail visual criteria, including clipping, overlap, hidden controls, and long-action state clarity.

## Preparation

```bash
npm run test:native-device-evidence
npm run test:native-fixture-staging
npm run test:native-app-launch-prep
npm run test:native-result-draft
npm run test:native-manual-evidence-gaps
```

## All Capture Commands

Run this full command list after preparation to collect every required native/manual capture label. The same per-case commands are also repeated inside `Next Actions` for execution without cross-referencing. To avoid copying commands one by one, first run `bash docs/test-cases/native-manual-capture-commands.sh` for a dry run, then run `RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=1 bash docs/test-cases/native-manual-capture-commands.sh` to validate every matched command without adb capture, and only then run `RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_CONFIRM_EACH=1 bash docs/test-cases/native-manual-capture-commands.sh` on a prepared device target so each capture pauses for screen confirmation before adb runs.

The generated capture helper supports `CAPTURE_CASE_ID=<case-id>` and `CAPTURE_LABEL_FILTER=<label>` filters. Keep the dry-run, preflight-only, and execution filters identical so the command set you preflight is the command set you capture. `RUN_NATIVE_CAPTURE_COMMANDS=1 bash docs/test-cases/native-manual-capture-commands.sh` is available for continuous execution only after the device flow has already been confirmed screen by screen.

```bash
CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence
CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=detail npm run test:native-case-evidence
CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=picker npm run test:native-case-evidence
CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=result npm run test:native-case-evidence
CASE_ID=native-excel-import CAPTURE_LABEL=before npm run test:native-case-evidence
CASE_ID=native-excel-import CAPTURE_LABEL=after-main npm run test:native-case-evidence
CASE_ID=native-excel-import CAPTURE_LABEL=filtered-rows npm run test:native-case-evidence
CASE_ID=native-excel-import CAPTURE_LABEL=empty-failure npm run test:native-case-evidence
CASE_ID=native-backup-import CAPTURE_LABEL=before npm run test:native-case-evidence
CASE_ID=native-backup-import CAPTURE_LABEL=after npm run test:native-case-evidence
CASE_ID=native-backup-import CAPTURE_LABEL=missing-image-warning npm run test:native-case-evidence
CASE_ID=native-backup-import CAPTURE_LABEL=dirty-sanitized npm run test:native-case-evidence
CASE_ID=native-backup-import CAPTURE_LABEL=invalid-nonzip npm run test:native-case-evidence
CASE_ID=native-backup-import CAPTURE_LABEL=corrupt-manifest npm run test:native-case-evidence
CASE_ID=native-backup-import CAPTURE_LABEL=missing-manifest npm run test:native-case-evidence
CASE_ID=native-backup-import CAPTURE_LABEL=incompatible-version npm run test:native-case-evidence
CASE_ID=native-backup-import CAPTURE_LABEL=incomplete-failure npm run test:native-case-evidence
CASE_ID=native-export-share-sheets CAPTURE_LABEL=inventory-share-sheet npm run test:native-case-evidence
CASE_ID=native-export-share-sheets CAPTURE_LABEL=backup-share-sheet npm run test:native-case-evidence
CASE_ID=native-export-share-sheets CAPTURE_LABEL=pattern-share-sheet npm run test:native-case-evidence
CASE_ID=native-export-share-sheets CAPTURE_LABEL=completion npm run test:native-case-evidence
CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=recognition npm run test:native-case-evidence
CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=backup-import npm run test:native-case-evidence
CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=backup-export CAPTURE_VIDEO=1 npm run test:native-case-evidence
CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-open npm run test:native-case-evidence
CASE_ID=native-zoom-gesture CAPTURE_LABEL=pinch-zoomed npm run test:native-case-evidence
CASE_ID=native-zoom-gesture CAPTURE_LABEL=dragged-zoomed npm run test:native-case-evidence
CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-closed npm run test:native-case-evidence
CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-inventory npm run test:native-case-evidence
CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-pattern-detail npm run test:native-case-evidence
CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-account-export npm run test:native-case-evidence
```

## Fixture Staging

Fixture staging status: blocked
Fixture staging result: no_adb_device_online_for_native_fixture_staging
Device fixture directory: /sdcard/Download/bead-count-test-fixtures
Fixtures ready on device: no

### native-pattern-generated-grid

- generated-grid-pattern
  - Local: docs/test-cases/patterns/generated-grid-pattern.jpg
  - Device: /sdcard/Download/bead-count-test-fixtures/generated-grid-pattern.jpg
  - Bytes: 47482
  - SHA-256: b0520f2d6d7e29c93dda124c479c075fde361a62f444cc439df7ca7f25b80dc0

### native-pattern-downloaded-webp

- pixelbeads-cute-cat-webp
  - Local: docs/test-cases/patterns/pixelbeads-cute-cat.webp
  - Device: /sdcard/Download/bead-count-test-fixtures/pixelbeads-cute-cat.webp
  - Bytes: 290564
  - SHA-256: c53b8d988711f0fbdccd914293079568e073940d989240e01a11f1cccedafcb6
- pixelbeads-spongebob-webp
  - Local: docs/test-cases/patterns/pixelbeads-spongebob.webp
  - Device: /sdcard/Download/bead-count-test-fixtures/pixelbeads-spongebob.webp
  - Bytes: 171314
  - SHA-256: 580f160fb4cc6fb1213ad19759821891cc8b5f5e93afea58b098f96a768915aa

### native-excel-import

- web-import-deltas
  - Local: docs/test-cases/ui/web-import-deltas.xlsx
  - Device: /sdcard/Download/bead-count-test-fixtures/web-import-deltas.xlsx
  - Bytes: 16224
  - SHA-256: 3f8587774671db7600168debc71c7c90b3b413c8315fe8dd9630e143694738f1
- web-missing-amount-deltas
  - Local: docs/test-cases/ui/web-missing-amount-deltas.xlsx
  - Device: /sdcard/Download/bead-count-test-fixtures/web-missing-amount-deltas.xlsx
  - Bytes: 16333
  - SHA-256: 6854b984b1b63f8a5e8de032920ed6a862dc061fd2cfa44e141194a8cd973890
- web-empty-deltas
  - Local: docs/test-cases/ui/web-empty-deltas.xlsx
  - Device: /sdcard/Download/bead-count-test-fixtures/web-empty-deltas.xlsx
  - Bytes: 15909
  - SHA-256: 9d08eec22996bb42bfc8ed007d721926ae30dbada1353c596581d1c471b46f30

### native-backup-import

- web-import-backup
  - Local: docs/test-cases/ui/web-import-backup.zip
  - Device: /sdcard/Download/bead-count-test-fixtures/web-import-backup.zip
  - Bytes: 111960
  - SHA-256: 95bdf5d70b9ecc14666aeaab6e493b4594c3a56edcd52fc5cf51f4eded291691
- web-incomplete-backup
  - Local: docs/test-cases/ui/web-incomplete-backup.zip
  - Device: /sdcard/Download/bead-count-test-fixtures/web-incomplete-backup.zip
  - Bytes: 239
  - SHA-256: 81de7012ef14f3e451e3d79dbfeff16ddd8090126b377034bbccbe2b2fa1b334
- web-missing-pattern-image-backup
  - Local: docs/test-cases/ui/web-missing-pattern-image-backup.zip
  - Device: /sdcard/Download/bead-count-test-fixtures/web-missing-pattern-image-backup.zip
  - Bytes: 1298
  - SHA-256: ef0e8b861a42e4e1353242bd2cd0428fffb1d84b7ad29ee194e53969d52e4722
- web-malformed-pattern-image-map-backup
  - Local: docs/test-cases/ui/web-malformed-pattern-image-map-backup.zip
  - Device: /sdcard/Download/bead-count-test-fixtures/web-malformed-pattern-image-map-backup.zip
  - Bytes: 49003
  - SHA-256: 15bb0cd3ef709b57f61150ca9dff4d5eb84ca000659ca2499f0debb551729c2a
- web-dirty-backup
  - Local: docs/test-cases/ui/web-dirty-backup.zip
  - Device: /sdcard/Download/bead-count-test-fixtures/web-dirty-backup.zip
  - Bytes: 223751
  - SHA-256: c1ca15af71a030355cbfb1d3a7f3a8fe23c22dc496de7c9dbccc2c53429fe919
- web-invalid-backup
  - Local: docs/test-cases/ui/web-invalid-backup.zip
  - Device: /sdcard/Download/bead-count-test-fixtures/web-invalid-backup.zip
  - Bytes: 16
  - SHA-256: 30465ac646eb6e290ae838d4575f74a408f32f4992ba89e5af3388ab3573bacb
- web-corrupt-manifest-backup
  - Local: docs/test-cases/ui/web-corrupt-manifest-backup.zip
  - Device: /sdcard/Download/bead-count-test-fixtures/web-corrupt-manifest-backup.zip
  - Bytes: 157
  - SHA-256: 4e0799e858de82c511e497a10f7255b313ffebad8b4ecce6326f4e5566e545ba
- web-missing-manifest-backup
  - Local: docs/test-cases/ui/web-missing-manifest-backup.zip
  - Device: /sdcard/Download/bead-count-test-fixtures/web-missing-manifest-backup.zip
  - Bytes: 141
  - SHA-256: f9b268386319ee226fe5bd78ebad49cc07d7785022975ccce0b9e6db1e62196b
- web-incompatible-backup
  - Local: docs/test-cases/ui/web-incompatible-backup.zip
  - Device: /sdcard/Download/bead-count-test-fixtures/web-incompatible-backup.zip
  - Bytes: 236
  - SHA-256: 88c914997e49496a20261e53ce65822bebe87c2df0dd64e6d3ed362ac155e193

### native-export-share-sheets

- No external fixture files required.

### native-runtime-responsiveness

- generated-grid-pattern
  - Local: docs/test-cases/patterns/generated-grid-pattern.jpg
  - Device: /sdcard/Download/bead-count-test-fixtures/generated-grid-pattern.jpg
  - Bytes: 47482
  - SHA-256: b0520f2d6d7e29c93dda124c479c075fde361a62f444cc439df7ca7f25b80dc0
- web-import-backup
  - Local: docs/test-cases/ui/web-import-backup.zip
  - Device: /sdcard/Download/bead-count-test-fixtures/web-import-backup.zip
  - Bytes: 111960
  - SHA-256: 95bdf5d70b9ecc14666aeaab6e493b4594c3a56edcd52fc5cf51f4eded291691

### native-zoom-gesture

- generated-grid-pattern
  - Local: docs/test-cases/patterns/generated-grid-pattern.jpg
  - Device: /sdcard/Download/bead-count-test-fixtures/generated-grid-pattern.jpg
  - Bytes: 47482
  - SHA-256: b0520f2d6d7e29c93dda124c479c075fde361a62f444cc439df7ca7f25b80dc0

### human-visual-review

- No external fixture files required.


## Result Entry Summary

After native execution starts, initialize `docs/test-cases/manual-native-results.completed-candidate.json` with `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init` instead of copying the skeleton by hand. Replace every TODO with observed results, list the canonical notes file plus every queue artifact below, then run readiness before applying. The live `manual-native-results.json` file is only written by the apply helper after validation.

### native-pattern-generated-grid

- Draft source: `docs/test-cases/manual-native-results.device-draft.json`
- Candidate skeleton: `docs/test-cases/manual-native-results.completed-candidate.skeleton.json`
- Suggested candidate: `docs/test-cases/manual-native-results.completed-candidate.json`
- Live target written by apply helper: `docs/test-cases/manual-native-results.json`
- Status when complete: `passed`
- Canonical notes: `docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.txt`
- Notes template: `docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.template.txt`
- Notes replacement rule: Copy docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.template.txt to docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
- Candidate evidence uses canonical notes: yes
- Candidate evidence uses notes template: no
- Required fields to update: status, completionBlockersCoveredWhenPassed, tester, executedAt, environment, evidence, captureCommands, requiredEvidenceChecklist, requiredStepChecklist, expectedResultChecklist, requiredOutcomeNotes, observations
- Evidence entries to keep: 21
- Queue artifact evidence entries: 14
- Queue artifact evidence:
  - docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy.png
  - docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy-focus.txt
  - docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy-activity-top.txt
  - docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy-ui.xml
  - docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy-ui-hierarchy-status.txt
  - docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail.png
  - docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail-focus.txt
  - docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail-activity-top.txt
  - docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail-ui.xml
  - docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail-ui-hierarchy-status.txt
- Candidate commands:
  - `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`
  - `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
  - `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`

### native-pattern-downloaded-webp

- Draft source: `docs/test-cases/manual-native-results.device-draft.json`
- Candidate skeleton: `docs/test-cases/manual-native-results.completed-candidate.skeleton.json`
- Suggested candidate: `docs/test-cases/manual-native-results.completed-candidate.json`
- Live target written by apply helper: `docs/test-cases/manual-native-results.json`
- Status when complete: `passed`
- Canonical notes: `docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-notes.txt`
- Notes template: `docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-notes.template.txt`
- Notes replacement rule: Copy docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-notes.template.txt to docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
- Candidate evidence uses canonical notes: yes
- Candidate evidence uses notes template: no
- Required fields to update: status, completionBlockersCoveredWhenPassed, tester, executedAt, environment, evidence, captureCommands, requiredEvidenceChecklist, requiredStepChecklist, expectedResultChecklist, requiredOutcomeNotes, observations
- Evidence entries to keep: 21
- Queue artifact evidence entries: 14
- Queue artifact evidence:
  - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-picker.png
  - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-picker-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-picker-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-picker-focus.txt
  - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-picker-activity-top.txt
  - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-picker-ui.xml
  - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-picker-ui-hierarchy-status.txt
  - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-result.png
  - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-result-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-result-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-result-focus.txt
  - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-result-activity-top.txt
  - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-result-ui.xml
  - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-result-ui-hierarchy-status.txt
- Candidate commands:
  - `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`
  - `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
  - `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`

### native-excel-import

- Draft source: `docs/test-cases/manual-native-results.device-draft.json`
- Candidate skeleton: `docs/test-cases/manual-native-results.completed-candidate.skeleton.json`
- Suggested candidate: `docs/test-cases/manual-native-results.completed-candidate.json`
- Live target written by apply helper: `docs/test-cases/manual-native-results.json`
- Status when complete: `passed`
- Canonical notes: `docs/test-cases/native-device-evidence/native-excel-import-notes.txt`
- Notes template: `docs/test-cases/native-device-evidence/native-excel-import-notes.template.txt`
- Notes replacement rule: Copy docs/test-cases/native-device-evidence/native-excel-import-notes.template.txt to docs/test-cases/native-device-evidence/native-excel-import-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
- Candidate evidence uses canonical notes: yes
- Candidate evidence uses notes template: no
- Required fields to update: status, completionBlockersCoveredWhenPassed, tester, executedAt, environment, evidence, captureCommands, requiredEvidenceChecklist, requiredStepChecklist, expectedResultChecklist, requiredOutcomeNotes, observations
- Evidence entries to keep: 35
- Queue artifact evidence entries: 28
- Queue artifact evidence:
  - docs/test-cases/native-device-evidence/native-excel-import-before.png
  - docs/test-cases/native-device-evidence/native-excel-import-before-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-excel-import-before-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-excel-import-before-focus.txt
  - docs/test-cases/native-device-evidence/native-excel-import-before-activity-top.txt
  - docs/test-cases/native-device-evidence/native-excel-import-before-ui.xml
  - docs/test-cases/native-device-evidence/native-excel-import-before-ui-hierarchy-status.txt
  - docs/test-cases/native-device-evidence/native-excel-import-after-main.png
  - docs/test-cases/native-device-evidence/native-excel-import-after-main-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-excel-import-after-main-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-excel-import-after-main-focus.txt
  - docs/test-cases/native-device-evidence/native-excel-import-after-main-activity-top.txt
  - docs/test-cases/native-device-evidence/native-excel-import-after-main-ui.xml
  - docs/test-cases/native-device-evidence/native-excel-import-after-main-ui-hierarchy-status.txt
  - docs/test-cases/native-device-evidence/native-excel-import-filtered-rows.png
  - docs/test-cases/native-device-evidence/native-excel-import-filtered-rows-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-excel-import-filtered-rows-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-excel-import-filtered-rows-focus.txt
  - docs/test-cases/native-device-evidence/native-excel-import-filtered-rows-activity-top.txt
  - docs/test-cases/native-device-evidence/native-excel-import-filtered-rows-ui.xml
  - docs/test-cases/native-device-evidence/native-excel-import-filtered-rows-ui-hierarchy-status.txt
  - docs/test-cases/native-device-evidence/native-excel-import-empty-failure.png
  - docs/test-cases/native-device-evidence/native-excel-import-empty-failure-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-excel-import-empty-failure-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-excel-import-empty-failure-focus.txt
  - docs/test-cases/native-device-evidence/native-excel-import-empty-failure-activity-top.txt
  - docs/test-cases/native-device-evidence/native-excel-import-empty-failure-ui.xml
  - docs/test-cases/native-device-evidence/native-excel-import-empty-failure-ui-hierarchy-status.txt
- Candidate commands:
  - `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`
  - `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
  - `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`

### native-backup-import

- Draft source: `docs/test-cases/manual-native-results.device-draft.json`
- Candidate skeleton: `docs/test-cases/manual-native-results.completed-candidate.skeleton.json`
- Suggested candidate: `docs/test-cases/manual-native-results.completed-candidate.json`
- Live target written by apply helper: `docs/test-cases/manual-native-results.json`
- Status when complete: `passed`
- Canonical notes: `docs/test-cases/native-device-evidence/native-backup-import-notes.txt`
- Notes template: `docs/test-cases/native-device-evidence/native-backup-import-notes.template.txt`
- Notes replacement rule: Copy docs/test-cases/native-device-evidence/native-backup-import-notes.template.txt to docs/test-cases/native-device-evidence/native-backup-import-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
- Candidate evidence uses canonical notes: yes
- Candidate evidence uses notes template: no
- Required fields to update: status, completionBlockersCoveredWhenPassed, tester, executedAt, environment, evidence, captureCommands, requiredEvidenceChecklist, requiredStepChecklist, expectedResultChecklist, requiredOutcomeNotes, observations
- Evidence entries to keep: 70
- Queue artifact evidence entries: 63
- Queue artifact evidence:
  - docs/test-cases/native-device-evidence/native-backup-import-before.png
  - docs/test-cases/native-device-evidence/native-backup-import-before-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-backup-import-before-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-backup-import-before-focus.txt
  - docs/test-cases/native-device-evidence/native-backup-import-before-activity-top.txt
  - docs/test-cases/native-device-evidence/native-backup-import-before-ui.xml
  - docs/test-cases/native-device-evidence/native-backup-import-before-ui-hierarchy-status.txt
  - docs/test-cases/native-device-evidence/native-backup-import-after.png
  - docs/test-cases/native-device-evidence/native-backup-import-after-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-backup-import-after-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-backup-import-after-focus.txt
  - docs/test-cases/native-device-evidence/native-backup-import-after-activity-top.txt
  - docs/test-cases/native-device-evidence/native-backup-import-after-ui.xml
  - docs/test-cases/native-device-evidence/native-backup-import-after-ui-hierarchy-status.txt
  - docs/test-cases/native-device-evidence/native-backup-import-missing-image-warning.png
  - docs/test-cases/native-device-evidence/native-backup-import-missing-image-warning-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-backup-import-missing-image-warning-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-backup-import-missing-image-warning-focus.txt
  - docs/test-cases/native-device-evidence/native-backup-import-missing-image-warning-activity-top.txt
  - docs/test-cases/native-device-evidence/native-backup-import-missing-image-warning-ui.xml
  - docs/test-cases/native-device-evidence/native-backup-import-missing-image-warning-ui-hierarchy-status.txt
  - docs/test-cases/native-device-evidence/native-backup-import-dirty-sanitized.png
  - docs/test-cases/native-device-evidence/native-backup-import-dirty-sanitized-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-backup-import-dirty-sanitized-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-backup-import-dirty-sanitized-focus.txt
  - docs/test-cases/native-device-evidence/native-backup-import-dirty-sanitized-activity-top.txt
  - docs/test-cases/native-device-evidence/native-backup-import-dirty-sanitized-ui.xml
  - docs/test-cases/native-device-evidence/native-backup-import-dirty-sanitized-ui-hierarchy-status.txt
  - docs/test-cases/native-device-evidence/native-backup-import-invalid-nonzip.png
  - docs/test-cases/native-device-evidence/native-backup-import-invalid-nonzip-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-backup-import-invalid-nonzip-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-backup-import-invalid-nonzip-focus.txt
  - docs/test-cases/native-device-evidence/native-backup-import-invalid-nonzip-activity-top.txt
  - docs/test-cases/native-device-evidence/native-backup-import-invalid-nonzip-ui.xml
  - docs/test-cases/native-device-evidence/native-backup-import-invalid-nonzip-ui-hierarchy-status.txt
  - docs/test-cases/native-device-evidence/native-backup-import-corrupt-manifest.png
  - docs/test-cases/native-device-evidence/native-backup-import-corrupt-manifest-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-backup-import-corrupt-manifest-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-backup-import-corrupt-manifest-focus.txt
  - docs/test-cases/native-device-evidence/native-backup-import-corrupt-manifest-activity-top.txt
  - docs/test-cases/native-device-evidence/native-backup-import-corrupt-manifest-ui.xml
  - docs/test-cases/native-device-evidence/native-backup-import-corrupt-manifest-ui-hierarchy-status.txt
  - docs/test-cases/native-device-evidence/native-backup-import-missing-manifest.png
  - docs/test-cases/native-device-evidence/native-backup-import-missing-manifest-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-backup-import-missing-manifest-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-backup-import-missing-manifest-focus.txt
  - docs/test-cases/native-device-evidence/native-backup-import-missing-manifest-activity-top.txt
  - docs/test-cases/native-device-evidence/native-backup-import-missing-manifest-ui.xml
  - docs/test-cases/native-device-evidence/native-backup-import-missing-manifest-ui-hierarchy-status.txt
  - docs/test-cases/native-device-evidence/native-backup-import-incompatible-version.png
  - docs/test-cases/native-device-evidence/native-backup-import-incompatible-version-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-backup-import-incompatible-version-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-backup-import-incompatible-version-focus.txt
  - docs/test-cases/native-device-evidence/native-backup-import-incompatible-version-activity-top.txt
  - docs/test-cases/native-device-evidence/native-backup-import-incompatible-version-ui.xml
  - docs/test-cases/native-device-evidence/native-backup-import-incompatible-version-ui-hierarchy-status.txt
  - docs/test-cases/native-device-evidence/native-backup-import-incomplete-failure.png
  - docs/test-cases/native-device-evidence/native-backup-import-incomplete-failure-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-backup-import-incomplete-failure-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-backup-import-incomplete-failure-focus.txt
  - docs/test-cases/native-device-evidence/native-backup-import-incomplete-failure-activity-top.txt
  - docs/test-cases/native-device-evidence/native-backup-import-incomplete-failure-ui.xml
  - docs/test-cases/native-device-evidence/native-backup-import-incomplete-failure-ui-hierarchy-status.txt
- Candidate commands:
  - `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`
  - `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
  - `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`

### native-export-share-sheets

- Draft source: `docs/test-cases/manual-native-results.device-draft.json`
- Candidate skeleton: `docs/test-cases/manual-native-results.completed-candidate.skeleton.json`
- Suggested candidate: `docs/test-cases/manual-native-results.completed-candidate.json`
- Live target written by apply helper: `docs/test-cases/manual-native-results.json`
- Status when complete: `passed`
- Canonical notes: `docs/test-cases/native-device-evidence/native-export-share-sheets-notes.txt`
- Notes template: `docs/test-cases/native-device-evidence/native-export-share-sheets-notes.template.txt`
- Notes replacement rule: Copy docs/test-cases/native-device-evidence/native-export-share-sheets-notes.template.txt to docs/test-cases/native-device-evidence/native-export-share-sheets-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
- Candidate evidence uses canonical notes: yes
- Candidate evidence uses notes template: no
- Required fields to update: status, completionBlockersCoveredWhenPassed, tester, executedAt, environment, evidence, captureCommands, requiredEvidenceChecklist, requiredStepChecklist, expectedResultChecklist, requiredOutcomeNotes, observations
- Evidence entries to keep: 35
- Queue artifact evidence entries: 28
- Queue artifact evidence:
  - docs/test-cases/native-device-evidence/native-export-share-sheets-inventory-share-sheet.png
  - docs/test-cases/native-device-evidence/native-export-share-sheets-inventory-share-sheet-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-export-share-sheets-inventory-share-sheet-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-export-share-sheets-inventory-share-sheet-focus.txt
  - docs/test-cases/native-device-evidence/native-export-share-sheets-inventory-share-sheet-activity-top.txt
  - docs/test-cases/native-device-evidence/native-export-share-sheets-inventory-share-sheet-ui.xml
  - docs/test-cases/native-device-evidence/native-export-share-sheets-inventory-share-sheet-ui-hierarchy-status.txt
  - docs/test-cases/native-device-evidence/native-export-share-sheets-backup-share-sheet.png
  - docs/test-cases/native-device-evidence/native-export-share-sheets-backup-share-sheet-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-export-share-sheets-backup-share-sheet-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-export-share-sheets-backup-share-sheet-focus.txt
  - docs/test-cases/native-device-evidence/native-export-share-sheets-backup-share-sheet-activity-top.txt
  - docs/test-cases/native-device-evidence/native-export-share-sheets-backup-share-sheet-ui.xml
  - docs/test-cases/native-device-evidence/native-export-share-sheets-backup-share-sheet-ui-hierarchy-status.txt
  - docs/test-cases/native-device-evidence/native-export-share-sheets-pattern-share-sheet.png
  - docs/test-cases/native-device-evidence/native-export-share-sheets-pattern-share-sheet-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-export-share-sheets-pattern-share-sheet-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-export-share-sheets-pattern-share-sheet-focus.txt
  - docs/test-cases/native-device-evidence/native-export-share-sheets-pattern-share-sheet-activity-top.txt
  - docs/test-cases/native-device-evidence/native-export-share-sheets-pattern-share-sheet-ui.xml
  - docs/test-cases/native-device-evidence/native-export-share-sheets-pattern-share-sheet-ui-hierarchy-status.txt
  - docs/test-cases/native-device-evidence/native-export-share-sheets-completion.png
  - docs/test-cases/native-device-evidence/native-export-share-sheets-completion-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-export-share-sheets-completion-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-export-share-sheets-completion-focus.txt
  - docs/test-cases/native-device-evidence/native-export-share-sheets-completion-activity-top.txt
  - docs/test-cases/native-device-evidence/native-export-share-sheets-completion-ui.xml
  - docs/test-cases/native-device-evidence/native-export-share-sheets-completion-ui-hierarchy-status.txt
- Candidate commands:
  - `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`
  - `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
  - `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`

### native-runtime-responsiveness

- Draft source: `docs/test-cases/manual-native-results.device-draft.json`
- Candidate skeleton: `docs/test-cases/manual-native-results.completed-candidate.skeleton.json`
- Suggested candidate: `docs/test-cases/manual-native-results.completed-candidate.json`
- Live target written by apply helper: `docs/test-cases/manual-native-results.json`
- Status when complete: `passed`
- Canonical notes: `docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.txt`
- Notes template: `docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.template.txt`
- Notes replacement rule: Copy docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.template.txt to docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
- Candidate evidence uses canonical notes: yes
- Candidate evidence uses notes template: no
- Required fields to update: status, completionBlockersCoveredWhenPassed, tester, executedAt, environment, evidence, captureCommands, requiredEvidenceChecklist, requiredStepChecklist, expectedResultChecklist, requiredOutcomeNotes, observations
- Evidence entries to keep: 31
- Queue artifact evidence entries: 24
- Queue artifact evidence:
  - docs/test-cases/native-device-evidence/native-runtime-responsiveness-recognition.png
  - docs/test-cases/native-device-evidence/native-runtime-responsiveness-recognition-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-runtime-responsiveness-recognition-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-runtime-responsiveness-recognition-focus.txt
  - docs/test-cases/native-device-evidence/native-runtime-responsiveness-recognition-activity-top.txt
  - docs/test-cases/native-device-evidence/native-runtime-responsiveness-recognition-ui.xml
  - docs/test-cases/native-device-evidence/native-runtime-responsiveness-recognition-ui-hierarchy-status.txt
  - docs/test-cases/native-device-evidence/native-runtime-responsiveness-recognition-gfxinfo.txt
  - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-import.png
  - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-import-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-import-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-import-focus.txt
  - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-import-activity-top.txt
  - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-import-ui.xml
  - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-import-ui-hierarchy-status.txt
  - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-import-gfxinfo.txt
  - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-export.mp4
  - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-export-screenrecord-status.txt
  - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-export-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-export-focus.txt
  - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-export-activity-top.txt
  - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-export-ui.xml
  - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-export-ui-hierarchy-status.txt
  - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-export-gfxinfo.txt
- Candidate commands:
  - `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`
  - `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
  - `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`

### native-zoom-gesture

- Draft source: `docs/test-cases/manual-native-results.device-draft.json`
- Candidate skeleton: `docs/test-cases/manual-native-results.completed-candidate.skeleton.json`
- Suggested candidate: `docs/test-cases/manual-native-results.completed-candidate.json`
- Live target written by apply helper: `docs/test-cases/manual-native-results.json`
- Status when complete: `passed`
- Canonical notes: `docs/test-cases/native-device-evidence/native-zoom-gesture-notes.txt`
- Notes template: `docs/test-cases/native-device-evidence/native-zoom-gesture-notes.template.txt`
- Notes replacement rule: Copy docs/test-cases/native-device-evidence/native-zoom-gesture-notes.template.txt to docs/test-cases/native-device-evidence/native-zoom-gesture-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
- Candidate evidence uses canonical notes: yes
- Candidate evidence uses notes template: no
- Required fields to update: status, completionBlockersCoveredWhenPassed, tester, executedAt, environment, evidence, captureCommands, requiredEvidenceChecklist, requiredStepChecklist, expectedResultChecklist, requiredOutcomeNotes, observations
- Evidence entries to keep: 35
- Queue artifact evidence entries: 28
- Queue artifact evidence:
  - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-open.png
  - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-open-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-open-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-open-focus.txt
  - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-open-activity-top.txt
  - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-open-ui.xml
  - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-open-ui-hierarchy-status.txt
  - docs/test-cases/native-device-evidence/native-zoom-gesture-pinch-zoomed.png
  - docs/test-cases/native-device-evidence/native-zoom-gesture-pinch-zoomed-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-zoom-gesture-pinch-zoomed-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-zoom-gesture-pinch-zoomed-focus.txt
  - docs/test-cases/native-device-evidence/native-zoom-gesture-pinch-zoomed-activity-top.txt
  - docs/test-cases/native-device-evidence/native-zoom-gesture-pinch-zoomed-ui.xml
  - docs/test-cases/native-device-evidence/native-zoom-gesture-pinch-zoomed-ui-hierarchy-status.txt
  - docs/test-cases/native-device-evidence/native-zoom-gesture-dragged-zoomed.png
  - docs/test-cases/native-device-evidence/native-zoom-gesture-dragged-zoomed-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-zoom-gesture-dragged-zoomed-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-zoom-gesture-dragged-zoomed-focus.txt
  - docs/test-cases/native-device-evidence/native-zoom-gesture-dragged-zoomed-activity-top.txt
  - docs/test-cases/native-device-evidence/native-zoom-gesture-dragged-zoomed-ui.xml
  - docs/test-cases/native-device-evidence/native-zoom-gesture-dragged-zoomed-ui-hierarchy-status.txt
  - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-closed.png
  - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-closed-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-closed-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-closed-focus.txt
  - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-closed-activity-top.txt
  - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-closed-ui.xml
  - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-closed-ui-hierarchy-status.txt
- Candidate commands:
  - `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`
  - `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
  - `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`

### human-visual-review

- Draft source: `docs/test-cases/manual-native-results.device-draft.json`
- Candidate skeleton: `docs/test-cases/manual-native-results.completed-candidate.skeleton.json`
- Suggested candidate: `docs/test-cases/manual-native-results.completed-candidate.json`
- Live target written by apply helper: `docs/test-cases/manual-native-results.json`
- Status when complete: `passed`
- Canonical notes: `docs/test-cases/native-device-evidence/human-visual-review-notes.txt`
- Notes template: `docs/test-cases/native-device-evidence/human-visual-review-notes.template.txt`
- Notes replacement rule: Copy docs/test-cases/native-device-evidence/human-visual-review-notes.template.txt to docs/test-cases/native-device-evidence/human-visual-review-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
- Candidate evidence uses canonical notes: yes
- Candidate evidence uses notes template: no
- Required fields to update: status, completionBlockersCoveredWhenPassed, tester, executedAt, environment, evidence, captureCommands, requiredEvidenceChecklist, requiredStepChecklist, expectedResultChecklist, requiredOutcomeNotes, observations
- Evidence entries to keep: 30
- Queue artifact evidence entries: 21
- Queue artifact evidence:
  - docs/test-cases/native-device-evidence/native-visual-review-inventory.png
  - docs/test-cases/native-device-evidence/native-visual-review-inventory-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-visual-review-inventory-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-visual-review-inventory-focus.txt
  - docs/test-cases/native-device-evidence/native-visual-review-inventory-activity-top.txt
  - docs/test-cases/native-device-evidence/native-visual-review-inventory-ui.xml
  - docs/test-cases/native-device-evidence/native-visual-review-inventory-ui-hierarchy-status.txt
  - docs/test-cases/native-device-evidence/native-visual-review-pattern-detail.png
  - docs/test-cases/native-device-evidence/native-visual-review-pattern-detail-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-visual-review-pattern-detail-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-visual-review-pattern-detail-focus.txt
  - docs/test-cases/native-device-evidence/native-visual-review-pattern-detail-activity-top.txt
  - docs/test-cases/native-device-evidence/native-visual-review-pattern-detail-ui.xml
  - docs/test-cases/native-device-evidence/native-visual-review-pattern-detail-ui-hierarchy-status.txt
  - docs/test-cases/native-device-evidence/native-visual-review-account-export.png
  - docs/test-cases/native-device-evidence/native-visual-review-account-export-screenshot-status.txt
  - docs/test-cases/native-device-evidence/native-visual-review-account-export-capture-provenance.txt
  - docs/test-cases/native-device-evidence/native-visual-review-account-export-focus.txt
  - docs/test-cases/native-device-evidence/native-visual-review-account-export-activity-top.txt
  - docs/test-cases/native-device-evidence/native-visual-review-account-export-ui.xml
  - docs/test-cases/native-device-evidence/native-visual-review-account-export-ui-hierarchy-status.txt
- Candidate commands:
  - `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`
  - `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
  - `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`


## Capture Evidence Manifest

Each capture command below lists the evidence files the helper should create. Use this to check the device evidence directory before completing `docs/test-cases/manual-native-results.completed-candidate.json`.

### native-pattern-generated-grid

- Command: `CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence`
  - Label: busy
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy.png
    - docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy-focus.txt
    - docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy-activity-top.txt
    - docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy-ui.xml
    - docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy-ui-hierarchy-status.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
- Command: `CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=detail npm run test:native-case-evidence`
  - Label: detail
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail.png
    - docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail-focus.txt
    - docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail-activity-top.txt
    - docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail-ui.xml
    - docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail-ui-hierarchy-status.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d

### native-pattern-downloaded-webp

- Command: `CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=picker npm run test:native-case-evidence`
  - Label: picker
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-picker.png
    - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-picker-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-picker-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-picker-focus.txt
    - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-picker-activity-top.txt
    - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-picker-ui.xml
    - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-picker-ui-hierarchy-status.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-picker-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
- Command: `CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=result npm run test:native-case-evidence`
  - Label: result
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-result.png
    - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-result-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-result-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-result-focus.txt
    - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-result-activity-top.txt
    - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-result-ui.xml
    - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-result-ui-hierarchy-status.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-result-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d

### native-excel-import

- Command: `CASE_ID=native-excel-import CAPTURE_LABEL=before npm run test:native-case-evidence`
  - Label: before
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-excel-import-before.png
    - docs/test-cases/native-device-evidence/native-excel-import-before-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-excel-import-before-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-excel-import-before-focus.txt
    - docs/test-cases/native-device-evidence/native-excel-import-before-activity-top.txt
    - docs/test-cases/native-device-evidence/native-excel-import-before-ui.xml
    - docs/test-cases/native-device-evidence/native-excel-import-before-ui-hierarchy-status.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-excel-import-before-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
- Command: `CASE_ID=native-excel-import CAPTURE_LABEL=after-main npm run test:native-case-evidence`
  - Label: after-main
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-excel-import-after-main.png
    - docs/test-cases/native-device-evidence/native-excel-import-after-main-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-excel-import-after-main-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-excel-import-after-main-focus.txt
    - docs/test-cases/native-device-evidence/native-excel-import-after-main-activity-top.txt
    - docs/test-cases/native-device-evidence/native-excel-import-after-main-ui.xml
    - docs/test-cases/native-device-evidence/native-excel-import-after-main-ui-hierarchy-status.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-excel-import-after-main-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
- Command: `CASE_ID=native-excel-import CAPTURE_LABEL=filtered-rows npm run test:native-case-evidence`
  - Label: filtered-rows
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-excel-import-filtered-rows.png
    - docs/test-cases/native-device-evidence/native-excel-import-filtered-rows-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-excel-import-filtered-rows-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-excel-import-filtered-rows-focus.txt
    - docs/test-cases/native-device-evidence/native-excel-import-filtered-rows-activity-top.txt
    - docs/test-cases/native-device-evidence/native-excel-import-filtered-rows-ui.xml
    - docs/test-cases/native-device-evidence/native-excel-import-filtered-rows-ui-hierarchy-status.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-excel-import-filtered-rows-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
- Command: `CASE_ID=native-excel-import CAPTURE_LABEL=empty-failure npm run test:native-case-evidence`
  - Label: empty-failure
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-excel-import-empty-failure.png
    - docs/test-cases/native-device-evidence/native-excel-import-empty-failure-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-excel-import-empty-failure-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-excel-import-empty-failure-focus.txt
    - docs/test-cases/native-device-evidence/native-excel-import-empty-failure-activity-top.txt
    - docs/test-cases/native-device-evidence/native-excel-import-empty-failure-ui.xml
    - docs/test-cases/native-device-evidence/native-excel-import-empty-failure-ui-hierarchy-status.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-excel-import-empty-failure-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d

### native-backup-import

- Command: `CASE_ID=native-backup-import CAPTURE_LABEL=before npm run test:native-case-evidence`
  - Label: before
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-backup-import-before.png
    - docs/test-cases/native-device-evidence/native-backup-import-before-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-backup-import-before-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-backup-import-before-focus.txt
    - docs/test-cases/native-device-evidence/native-backup-import-before-activity-top.txt
    - docs/test-cases/native-device-evidence/native-backup-import-before-ui.xml
    - docs/test-cases/native-device-evidence/native-backup-import-before-ui-hierarchy-status.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-backup-import-before-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
- Command: `CASE_ID=native-backup-import CAPTURE_LABEL=after npm run test:native-case-evidence`
  - Label: after
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-backup-import-after.png
    - docs/test-cases/native-device-evidence/native-backup-import-after-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-backup-import-after-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-backup-import-after-focus.txt
    - docs/test-cases/native-device-evidence/native-backup-import-after-activity-top.txt
    - docs/test-cases/native-device-evidence/native-backup-import-after-ui.xml
    - docs/test-cases/native-device-evidence/native-backup-import-after-ui-hierarchy-status.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-backup-import-after-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
- Command: `CASE_ID=native-backup-import CAPTURE_LABEL=missing-image-warning npm run test:native-case-evidence`
  - Label: missing-image-warning
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-backup-import-missing-image-warning.png
    - docs/test-cases/native-device-evidence/native-backup-import-missing-image-warning-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-backup-import-missing-image-warning-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-backup-import-missing-image-warning-focus.txt
    - docs/test-cases/native-device-evidence/native-backup-import-missing-image-warning-activity-top.txt
    - docs/test-cases/native-device-evidence/native-backup-import-missing-image-warning-ui.xml
    - docs/test-cases/native-device-evidence/native-backup-import-missing-image-warning-ui-hierarchy-status.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-backup-import-missing-image-warning-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
- Command: `CASE_ID=native-backup-import CAPTURE_LABEL=dirty-sanitized npm run test:native-case-evidence`
  - Label: dirty-sanitized
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-backup-import-dirty-sanitized.png
    - docs/test-cases/native-device-evidence/native-backup-import-dirty-sanitized-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-backup-import-dirty-sanitized-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-backup-import-dirty-sanitized-focus.txt
    - docs/test-cases/native-device-evidence/native-backup-import-dirty-sanitized-activity-top.txt
    - docs/test-cases/native-device-evidence/native-backup-import-dirty-sanitized-ui.xml
    - docs/test-cases/native-device-evidence/native-backup-import-dirty-sanitized-ui-hierarchy-status.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-backup-import-dirty-sanitized-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
- Command: `CASE_ID=native-backup-import CAPTURE_LABEL=invalid-nonzip npm run test:native-case-evidence`
  - Label: invalid-nonzip
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-backup-import-invalid-nonzip.png
    - docs/test-cases/native-device-evidence/native-backup-import-invalid-nonzip-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-backup-import-invalid-nonzip-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-backup-import-invalid-nonzip-focus.txt
    - docs/test-cases/native-device-evidence/native-backup-import-invalid-nonzip-activity-top.txt
    - docs/test-cases/native-device-evidence/native-backup-import-invalid-nonzip-ui.xml
    - docs/test-cases/native-device-evidence/native-backup-import-invalid-nonzip-ui-hierarchy-status.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-backup-import-invalid-nonzip-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
- Command: `CASE_ID=native-backup-import CAPTURE_LABEL=corrupt-manifest npm run test:native-case-evidence`
  - Label: corrupt-manifest
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-backup-import-corrupt-manifest.png
    - docs/test-cases/native-device-evidence/native-backup-import-corrupt-manifest-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-backup-import-corrupt-manifest-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-backup-import-corrupt-manifest-focus.txt
    - docs/test-cases/native-device-evidence/native-backup-import-corrupt-manifest-activity-top.txt
    - docs/test-cases/native-device-evidence/native-backup-import-corrupt-manifest-ui.xml
    - docs/test-cases/native-device-evidence/native-backup-import-corrupt-manifest-ui-hierarchy-status.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-backup-import-corrupt-manifest-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
- Command: `CASE_ID=native-backup-import CAPTURE_LABEL=missing-manifest npm run test:native-case-evidence`
  - Label: missing-manifest
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-backup-import-missing-manifest.png
    - docs/test-cases/native-device-evidence/native-backup-import-missing-manifest-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-backup-import-missing-manifest-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-backup-import-missing-manifest-focus.txt
    - docs/test-cases/native-device-evidence/native-backup-import-missing-manifest-activity-top.txt
    - docs/test-cases/native-device-evidence/native-backup-import-missing-manifest-ui.xml
    - docs/test-cases/native-device-evidence/native-backup-import-missing-manifest-ui-hierarchy-status.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-backup-import-missing-manifest-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
- Command: `CASE_ID=native-backup-import CAPTURE_LABEL=incompatible-version npm run test:native-case-evidence`
  - Label: incompatible-version
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-backup-import-incompatible-version.png
    - docs/test-cases/native-device-evidence/native-backup-import-incompatible-version-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-backup-import-incompatible-version-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-backup-import-incompatible-version-focus.txt
    - docs/test-cases/native-device-evidence/native-backup-import-incompatible-version-activity-top.txt
    - docs/test-cases/native-device-evidence/native-backup-import-incompatible-version-ui.xml
    - docs/test-cases/native-device-evidence/native-backup-import-incompatible-version-ui-hierarchy-status.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-backup-import-incompatible-version-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
- Command: `CASE_ID=native-backup-import CAPTURE_LABEL=incomplete-failure npm run test:native-case-evidence`
  - Label: incomplete-failure
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-backup-import-incomplete-failure.png
    - docs/test-cases/native-device-evidence/native-backup-import-incomplete-failure-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-backup-import-incomplete-failure-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-backup-import-incomplete-failure-focus.txt
    - docs/test-cases/native-device-evidence/native-backup-import-incomplete-failure-activity-top.txt
    - docs/test-cases/native-device-evidence/native-backup-import-incomplete-failure-ui.xml
    - docs/test-cases/native-device-evidence/native-backup-import-incomplete-failure-ui-hierarchy-status.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-backup-import-incomplete-failure-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d

### native-export-share-sheets

- Command: `CASE_ID=native-export-share-sheets CAPTURE_LABEL=inventory-share-sheet npm run test:native-case-evidence`
  - Label: inventory-share-sheet
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-export-share-sheets-inventory-share-sheet.png
    - docs/test-cases/native-device-evidence/native-export-share-sheets-inventory-share-sheet-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-export-share-sheets-inventory-share-sheet-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-export-share-sheets-inventory-share-sheet-focus.txt
    - docs/test-cases/native-device-evidence/native-export-share-sheets-inventory-share-sheet-activity-top.txt
    - docs/test-cases/native-device-evidence/native-export-share-sheets-inventory-share-sheet-ui.xml
    - docs/test-cases/native-device-evidence/native-export-share-sheets-inventory-share-sheet-ui-hierarchy-status.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-export-share-sheets-inventory-share-sheet-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
- Command: `CASE_ID=native-export-share-sheets CAPTURE_LABEL=backup-share-sheet npm run test:native-case-evidence`
  - Label: backup-share-sheet
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-export-share-sheets-backup-share-sheet.png
    - docs/test-cases/native-device-evidence/native-export-share-sheets-backup-share-sheet-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-export-share-sheets-backup-share-sheet-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-export-share-sheets-backup-share-sheet-focus.txt
    - docs/test-cases/native-device-evidence/native-export-share-sheets-backup-share-sheet-activity-top.txt
    - docs/test-cases/native-device-evidence/native-export-share-sheets-backup-share-sheet-ui.xml
    - docs/test-cases/native-device-evidence/native-export-share-sheets-backup-share-sheet-ui-hierarchy-status.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-export-share-sheets-backup-share-sheet-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
- Command: `CASE_ID=native-export-share-sheets CAPTURE_LABEL=pattern-share-sheet npm run test:native-case-evidence`
  - Label: pattern-share-sheet
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-export-share-sheets-pattern-share-sheet.png
    - docs/test-cases/native-device-evidence/native-export-share-sheets-pattern-share-sheet-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-export-share-sheets-pattern-share-sheet-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-export-share-sheets-pattern-share-sheet-focus.txt
    - docs/test-cases/native-device-evidence/native-export-share-sheets-pattern-share-sheet-activity-top.txt
    - docs/test-cases/native-device-evidence/native-export-share-sheets-pattern-share-sheet-ui.xml
    - docs/test-cases/native-device-evidence/native-export-share-sheets-pattern-share-sheet-ui-hierarchy-status.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-export-share-sheets-pattern-share-sheet-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
- Command: `CASE_ID=native-export-share-sheets CAPTURE_LABEL=completion npm run test:native-case-evidence`
  - Label: completion
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-export-share-sheets-completion.png
    - docs/test-cases/native-device-evidence/native-export-share-sheets-completion-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-export-share-sheets-completion-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-export-share-sheets-completion-focus.txt
    - docs/test-cases/native-device-evidence/native-export-share-sheets-completion-activity-top.txt
    - docs/test-cases/native-device-evidence/native-export-share-sheets-completion-ui.xml
    - docs/test-cases/native-device-evidence/native-export-share-sheets-completion-ui-hierarchy-status.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-export-share-sheets-completion-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d

### native-runtime-responsiveness

- Command: `CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=recognition npm run test:native-case-evidence`
  - Label: recognition
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-runtime-responsiveness-recognition.png
    - docs/test-cases/native-device-evidence/native-runtime-responsiveness-recognition-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-runtime-responsiveness-recognition-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-runtime-responsiveness-recognition-focus.txt
    - docs/test-cases/native-device-evidence/native-runtime-responsiveness-recognition-activity-top.txt
    - docs/test-cases/native-device-evidence/native-runtime-responsiveness-recognition-ui.xml
    - docs/test-cases/native-device-evidence/native-runtime-responsiveness-recognition-ui-hierarchy-status.txt
    - docs/test-cases/native-device-evidence/native-runtime-responsiveness-recognition-gfxinfo.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-runtime-responsiveness-recognition-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
- Command: `CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=backup-import npm run test:native-case-evidence`
  - Label: backup-import
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-import.png
    - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-import-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-import-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-import-focus.txt
    - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-import-activity-top.txt
    - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-import-ui.xml
    - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-import-ui-hierarchy-status.txt
    - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-import-gfxinfo.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-import-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
- Command: `CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=backup-export CAPTURE_VIDEO=1 npm run test:native-case-evidence`
  - Label: backup-export
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-export.mp4
    - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-export-screenrecord-status.txt
    - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-export-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-export-focus.txt
    - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-export-activity-top.txt
    - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-export-ui.xml
    - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-export-ui-hierarchy-status.txt
    - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-export-gfxinfo.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-export-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d

### native-zoom-gesture

- Command: `CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-open npm run test:native-case-evidence`
  - Label: viewer-open
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-open.png
    - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-open-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-open-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-open-focus.txt
    - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-open-activity-top.txt
    - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-open-ui.xml
    - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-open-ui-hierarchy-status.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-open-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
- Command: `CASE_ID=native-zoom-gesture CAPTURE_LABEL=pinch-zoomed npm run test:native-case-evidence`
  - Label: pinch-zoomed
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-zoom-gesture-pinch-zoomed.png
    - docs/test-cases/native-device-evidence/native-zoom-gesture-pinch-zoomed-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-zoom-gesture-pinch-zoomed-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-zoom-gesture-pinch-zoomed-focus.txt
    - docs/test-cases/native-device-evidence/native-zoom-gesture-pinch-zoomed-activity-top.txt
    - docs/test-cases/native-device-evidence/native-zoom-gesture-pinch-zoomed-ui.xml
    - docs/test-cases/native-device-evidence/native-zoom-gesture-pinch-zoomed-ui-hierarchy-status.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-zoom-gesture-pinch-zoomed-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
- Command: `CASE_ID=native-zoom-gesture CAPTURE_LABEL=dragged-zoomed npm run test:native-case-evidence`
  - Label: dragged-zoomed
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-zoom-gesture-dragged-zoomed.png
    - docs/test-cases/native-device-evidence/native-zoom-gesture-dragged-zoomed-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-zoom-gesture-dragged-zoomed-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-zoom-gesture-dragged-zoomed-focus.txt
    - docs/test-cases/native-device-evidence/native-zoom-gesture-dragged-zoomed-activity-top.txt
    - docs/test-cases/native-device-evidence/native-zoom-gesture-dragged-zoomed-ui.xml
    - docs/test-cases/native-device-evidence/native-zoom-gesture-dragged-zoomed-ui-hierarchy-status.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-zoom-gesture-dragged-zoomed-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
- Command: `CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-closed npm run test:native-case-evidence`
  - Label: viewer-closed
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-closed.png
    - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-closed-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-closed-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-closed-focus.txt
    - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-closed-activity-top.txt
    - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-closed-ui.xml
    - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-closed-ui-hierarchy-status.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-closed-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d

### human-visual-review

- Command: `CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-inventory npm run test:native-case-evidence`
  - Label: native-visual-review-inventory
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-visual-review-inventory.png
    - docs/test-cases/native-device-evidence/native-visual-review-inventory-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-visual-review-inventory-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-visual-review-inventory-focus.txt
    - docs/test-cases/native-device-evidence/native-visual-review-inventory-activity-top.txt
    - docs/test-cases/native-device-evidence/native-visual-review-inventory-ui.xml
    - docs/test-cases/native-device-evidence/native-visual-review-inventory-ui-hierarchy-status.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-visual-review-inventory-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
- Command: `CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-pattern-detail npm run test:native-case-evidence`
  - Label: native-visual-review-pattern-detail
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-visual-review-pattern-detail.png
    - docs/test-cases/native-device-evidence/native-visual-review-pattern-detail-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-visual-review-pattern-detail-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-visual-review-pattern-detail-focus.txt
    - docs/test-cases/native-device-evidence/native-visual-review-pattern-detail-activity-top.txt
    - docs/test-cases/native-device-evidence/native-visual-review-pattern-detail-ui.xml
    - docs/test-cases/native-device-evidence/native-visual-review-pattern-detail-ui-hierarchy-status.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-visual-review-pattern-detail-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
- Command: `CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-account-export npm run test:native-case-evidence`
  - Label: native-visual-review-account-export
  - Ready: no
  - Invalid artifact count: 1
  - Expected artifacts:
    - docs/test-cases/native-device-evidence/native-visual-review-account-export.png
    - docs/test-cases/native-device-evidence/native-visual-review-account-export-screenshot-status.txt
    - docs/test-cases/native-device-evidence/native-visual-review-account-export-capture-provenance.txt
    - docs/test-cases/native-device-evidence/native-visual-review-account-export-focus.txt
    - docs/test-cases/native-device-evidence/native-visual-review-account-export-activity-top.txt
    - docs/test-cases/native-device-evidence/native-visual-review-account-export-ui.xml
    - docs/test-cases/native-device-evidence/native-visual-review-account-export-ui-hierarchy-status.txt
  - Missing artifacts: none
  - Invalid artifact reasons:
    - docs/test-cases/native-device-evidence/native-visual-review-account-export-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d


## Cases

### 1. native-pattern-generated-grid

Title: Native import of generated grid JPEG
Category: native-pattern-import
Fixtures: generated-grid-pattern
Fixture files:
- generated-grid-pattern: docs/test-cases/patterns/generated-grid-pattern.jpg (Known generated native pattern import fixture with expected grid counts F2=40, B2=30, C5=15.)
Fixture staging targets:
- generated-grid-pattern: /sdcard/Download/bead-count-test-fixtures/generated-grid-pattern.jpg (47482 bytes, sha256 b0520f2d6d7e29c93dda124c479c075fde361a62f444cc439df7ca7f25b80dc0)
Missing evidence: 0
Missing evidence recovery: none
Capture manifest ready: 0/2
Capture manifest missing artifacts: 0
Capture manifest invalid artifacts: 2
First capture command: `CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.template.txt`
Canonical notes: `docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.txt`
Notes replacement rule: Copy docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.template.txt to docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
Candidate evidence uses canonical notes: yes
Candidate evidence uses notes template: no
Result candidate: `docs/test-cases/manual-native-results.completed-candidate.json`
Evidence entries to list: 21
Queue artifacts to list: 14

Code paths:
- App.tsx:onImportPattern
- src/lib/patternRecognition.ts:recognizePatternImage
- src/lib/patternRecognition.ts:recognizePatternImageBase64

Execution steps:
- S1: Run the Expo app on a native simulator or real device.
- S2: Open Patterns and choose the generated grid JPEG from the image picker.
- S3: Watch the import while recognition is running.
- S4: Open the imported pattern detail after success.

Expected results:
- R1: A visible busy label appears while selecting or recognizing the image.
- R2: Recognition completes without an app freeze or native crash.
- R3: The result shows success with method or note for grid-color-count.
- R4: Recognized counts include F2=40, B2=30, and C5=15.

Required evidence checklist:
- E1: Device or simulator platform and OS version
- E2: Screenshot and UI hierarchy of busy/import state during generated grid recognition
- E3: Screenshot and UI hierarchy of pattern detail counts
- E4: Tester notes on responsiveness

Required outcome notes:
- Record the observed recognition method, including grid-color-count if the case passed.
- Record the expected counts exactly as F2=40, B2=30, and C5=15.
- Record the busy state, or explain why recognition completed too quickly to capture it.
- Record responsiveness notes during recognition.

Capture commands:
```bash
CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence
CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=detail npm run test:native-case-evidence
```

### 2. native-pattern-downloaded-webp

Title: Native import of downloaded Pixelbeads WebP
Category: native-pattern-import
Fixtures: pixelbeads-cute-cat-webp, pixelbeads-spongebob-webp
Fixture files:
- pixelbeads-cute-cat-webp: docs/test-cases/patterns/pixelbeads-cute-cat.webp (Downloaded real-world Pixelbeads WebP fixture for platform picker and native image normalization validation.)
- pixelbeads-spongebob-webp: docs/test-cases/patterns/pixelbeads-spongebob.webp (Second downloaded real-world Pixelbeads WebP fixture for broader native picker and image normalization validation.)
Fixture staging targets:
- pixelbeads-cute-cat-webp: /sdcard/Download/bead-count-test-fixtures/pixelbeads-cute-cat.webp (290564 bytes, sha256 c53b8d988711f0fbdccd914293079568e073940d989240e01a11f1cccedafcb6)
- pixelbeads-spongebob-webp: /sdcard/Download/bead-count-test-fixtures/pixelbeads-spongebob.webp (171314 bytes, sha256 580f160fb4cc6fb1213ad19759821891cc8b5f5e93afea58b098f96a768915aa)
Missing evidence: 0
Missing evidence recovery: none
Capture manifest ready: 0/2
Capture manifest missing artifacts: 0
Capture manifest invalid artifacts: 2
First capture command: `CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=picker npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-notes.template.txt`
Canonical notes: `docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-notes.txt`
Notes replacement rule: Copy docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-notes.template.txt to docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
Candidate evidence uses canonical notes: yes
Candidate evidence uses notes template: no
Result candidate: `docs/test-cases/manual-native-results.completed-candidate.json`
Evidence entries to list: 21
Queue artifacts to list: 14

Code paths:
- App.tsx:onImportPattern
- src/lib/patternRecognition.ts:recognizePatternImage
- expo-image-picker
- expo-image-manipulator

Execution steps:
- S1: Run the Expo app on a native simulator or real device.
- S2: Open Patterns and choose the downloaded cute-cat Pixelbeads WebP fixture.
- S3: Record whether the platform picker accepts the cute-cat WebP directly or exposes a normalized asset.
- S4: Repeat the native picker import with the downloaded SpongeBob Pixelbeads WebP fixture.
- S5: Open the imported pattern detail if recognition succeeds.

Expected results:
- R1: Each downloaded WebP picker path either imports successfully or produces a documented, user-visible failure.
- R2: If either WebP is imported, recognition completes and the detail view shows the recognition method or note.
- R3: No silent hang occurs during native image normalization for either downloaded WebP fixture.

Required evidence checklist:
- E1: Device or simulator platform and OS version
- E2: Screenshot and UI hierarchy of picker WebP state
- E3: Screenshot and UI hierarchy of success or user-visible failure
- E4: Notes on cute-cat and SpongeBob picker WebP behavior
- E5: Tester notes on responsiveness

Required outcome notes:
- Describe the native picker WebP behavior.
- Record the user-visible success or failure state.
- State that no silent hang occurred, or mark the case failed/blocked.
- Record responsiveness notes during image normalization or recognition.

Capture commands:
```bash
CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=picker npm run test:native-case-evidence
CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=result npm run test:native-case-evidence
```

### 3. native-excel-import

Title: Native inventory Excel import through DocumentPicker
Category: native-inventory-import
Fixtures: web-import-deltas, web-missing-amount-deltas, web-empty-deltas
Fixture files:
- web-import-deltas: docs/test-cases/ui/web-import-deltas.xlsx (Generated Excel workbook with positive and negative inventory deltas for native DocumentPicker import validation.)
- web-missing-amount-deltas: docs/test-cases/ui/web-missing-amount-deltas.xlsx (Generated Excel workbook with missing, zero, fractional, and one valid inventory delta row for native import filtering validation.)
- web-empty-deltas: docs/test-cases/ui/web-empty-deltas.xlsx (Generated Excel workbook without importable bead deltas for native empty-import failure validation.)
Fixture staging targets:
- web-import-deltas: /sdcard/Download/bead-count-test-fixtures/web-import-deltas.xlsx (16224 bytes, sha256 3f8587774671db7600168debc71c7c90b3b413c8315fe8dd9630e143694738f1)
- web-missing-amount-deltas: /sdcard/Download/bead-count-test-fixtures/web-missing-amount-deltas.xlsx (16333 bytes, sha256 6854b984b1b63f8a5e8de032920ed6a862dc061fd2cfa44e141194a8cd973890)
- web-empty-deltas: /sdcard/Download/bead-count-test-fixtures/web-empty-deltas.xlsx (15909 bytes, sha256 9d08eec22996bb42bfc8ed007d721926ae30dbada1353c596581d1c471b46f30)
Missing evidence: 0
Missing evidence recovery: none
Capture manifest ready: 0/4
Capture manifest missing artifacts: 0
Capture manifest invalid artifacts: 4
First capture command: `CASE_ID=native-excel-import CAPTURE_LABEL=before npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/native-excel-import-notes.template.txt`
Canonical notes: `docs/test-cases/native-device-evidence/native-excel-import-notes.txt`
Notes replacement rule: Copy docs/test-cases/native-device-evidence/native-excel-import-notes.template.txt to docs/test-cases/native-device-evidence/native-excel-import-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
Candidate evidence uses canonical notes: yes
Candidate evidence uses notes template: no
Result candidate: `docs/test-cases/manual-native-results.completed-candidate.json`
Evidence entries to list: 35
Queue artifacts to list: 28

Code paths:
- App.tsx:onImportExcel
- src/lib/files.ts:parseExcelDeltas
- src/lib/files.ts:parseExcelDeltasFromReader
- expo-document-picker

Execution steps:
- S1: Run the Expo app on a native simulator or real device.
- S2: Seed or create an account with F2, B2, and C5 inventory so import deltas can be checked before and after.
- S3: Open Data and import the main Excel delta fixture through the native document picker.
- S4: Confirm positive and negative deltas are applied and the visible completion notice reports three processed bead colors.
- S5: Import the missing-amount Excel fixture through the native document picker.
- S6: Confirm missing, zero, and fractional quantity rows are ignored while the valid B2 delta is applied.
- S7: Import the empty Excel fixture through the native document picker.
- S8: Confirm the empty-import friendly failure notice appears and inventory remains unchanged.

Expected results:
- R1: A visible busy label appears while selecting or parsing Excel.
- R2: The main Excel import applies F2 +11, B2 +4, and C5 -2 to the active account.
- R3: The missing-amount Excel import only applies the valid B2 +6 row.
- R4: The empty Excel import fails with a visible actionable error.
- R5: Failed or ignored Excel rows do not create no-op inventory records.
- R6: The app clears busy state and remains responsive after each import.

Required evidence checklist:
- E1: Device or simulator platform and OS version
- E2: Screenshot and UI hierarchy before Excel import showing target inventory
- E3: Screenshot and UI hierarchy after main Excel import showing updated inventory
- E4: Screenshot and UI hierarchy showing missing, zero, and fractional rows ignored
- E5: Screenshot and UI hierarchy of empty Excel failure notice and unchanged inventory
- E6: Tester notes on DocumentPicker behavior and responsiveness

Required outcome notes:
- Record the target inventory before Excel import.
- Record the main Excel import completion notice and the three processed bead colors.
- Confirm F2 +11, B2 +4, and C5 -2 were applied to the active account.
- Record that missing, zero, and fractional Excel rows were ignored.
- Confirm the missing-amount workbook applied only the valid B2 +6 row.
- Record the empty Excel import failure notice and unchanged inventory.
- Record DocumentPicker behavior, busy labels, and responsiveness during Excel imports.

Capture commands:
```bash
CASE_ID=native-excel-import CAPTURE_LABEL=before npm run test:native-case-evidence
CASE_ID=native-excel-import CAPTURE_LABEL=after-main npm run test:native-case-evidence
CASE_ID=native-excel-import CAPTURE_LABEL=filtered-rows npm run test:native-case-evidence
CASE_ID=native-excel-import CAPTURE_LABEL=empty-failure npm run test:native-case-evidence
```

### 4. native-backup-import

Title: Native backup ZIP import into another account
Category: native-backup
Fixtures: web-import-backup, web-incomplete-backup, web-missing-pattern-image-backup, web-malformed-pattern-image-map-backup, web-dirty-backup, web-invalid-backup, web-corrupt-manifest-backup, web-missing-manifest-backup, web-incompatible-backup
Fixture files:
- web-import-backup: docs/test-cases/ui/web-import-backup.zip (Generated backup ZIP fixture for native restore into another account.)
- web-incomplete-backup: docs/test-cases/ui/web-incomplete-backup.zip (Generated incomplete backup ZIP fixture for native DocumentPicker error handling validation.)
- web-missing-pattern-image-backup: docs/test-cases/ui/web-missing-pattern-image-backup.zip (Generated backup ZIP fixture whose manifest references a missing pattern image, for native partial image-restore validation.)
- web-malformed-pattern-image-map-backup: docs/test-cases/ui/web-malformed-pattern-image-map-backup.zip (Generated backup ZIP fixture whose manifest contains a malformed pattern image mapping, for native partial image-restore validation.)
- web-dirty-backup: docs/test-cases/ui/web-dirty-backup.zip (Generated backup ZIP fixture with fractional, negative, unknown, and empty rows for native import sanitization validation.)
- web-invalid-backup: docs/test-cases/ui/web-invalid-backup.zip (Generated non-ZIP backup fixture for native DocumentPicker unreadable-backup error validation.)
- web-corrupt-manifest-backup: docs/test-cases/ui/web-corrupt-manifest-backup.zip (Generated backup ZIP fixture with corrupt JSON manifest for native DocumentPicker parse-error validation.)
- web-missing-manifest-backup: docs/test-cases/ui/web-missing-manifest-backup.zip (Generated backup ZIP fixture without bead-count-backup.json for native DocumentPicker missing-manifest validation.)
- web-incompatible-backup: docs/test-cases/ui/web-incompatible-backup.zip (Generated backup ZIP fixture with incompatible backup version for native DocumentPicker compatibility-error validation.)
Fixture staging targets:
- web-import-backup: /sdcard/Download/bead-count-test-fixtures/web-import-backup.zip (111960 bytes, sha256 95bdf5d70b9ecc14666aeaab6e493b4594c3a56edcd52fc5cf51f4eded291691)
- web-incomplete-backup: /sdcard/Download/bead-count-test-fixtures/web-incomplete-backup.zip (239 bytes, sha256 81de7012ef14f3e451e3d79dbfeff16ddd8090126b377034bbccbe2b2fa1b334)
- web-missing-pattern-image-backup: /sdcard/Download/bead-count-test-fixtures/web-missing-pattern-image-backup.zip (1298 bytes, sha256 ef0e8b861a42e4e1353242bd2cd0428fffb1d84b7ad29ee194e53969d52e4722)
- web-malformed-pattern-image-map-backup: /sdcard/Download/bead-count-test-fixtures/web-malformed-pattern-image-map-backup.zip (49003 bytes, sha256 15bb0cd3ef709b57f61150ca9dff4d5eb84ca000659ca2499f0debb551729c2a)
- web-dirty-backup: /sdcard/Download/bead-count-test-fixtures/web-dirty-backup.zip (223751 bytes, sha256 c1ca15af71a030355cbfb1d3a7f3a8fe23c22dc496de7c9dbccc2c53429fe919)
- web-invalid-backup: /sdcard/Download/bead-count-test-fixtures/web-invalid-backup.zip (16 bytes, sha256 30465ac646eb6e290ae838d4575f74a408f32f4992ba89e5af3388ab3573bacb)
- web-corrupt-manifest-backup: /sdcard/Download/bead-count-test-fixtures/web-corrupt-manifest-backup.zip (157 bytes, sha256 4e0799e858de82c511e497a10f7255b313ffebad8b4ecce6326f4e5566e545ba)
- web-missing-manifest-backup: /sdcard/Download/bead-count-test-fixtures/web-missing-manifest-backup.zip (141 bytes, sha256 f9b268386319ee226fe5bd78ebad49cc07d7785022975ccce0b9e6db1e62196b)
- web-incompatible-backup: /sdcard/Download/bead-count-test-fixtures/web-incompatible-backup.zip (236 bytes, sha256 88c914997e49496a20261e53ce65822bebe87c2df0dd64e6d3ed362ac155e193)
Missing evidence: 0
Missing evidence recovery: none
Capture manifest ready: 0/9
Capture manifest missing artifacts: 0
Capture manifest invalid artifacts: 9
First capture command: `CASE_ID=native-backup-import CAPTURE_LABEL=before npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/native-backup-import-notes.template.txt`
Canonical notes: `docs/test-cases/native-device-evidence/native-backup-import-notes.txt`
Notes replacement rule: Copy docs/test-cases/native-device-evidence/native-backup-import-notes.template.txt to docs/test-cases/native-device-evidence/native-backup-import-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
Candidate evidence uses canonical notes: yes
Candidate evidence uses notes template: no
Result candidate: `docs/test-cases/manual-native-results.completed-candidate.json`
Evidence entries to list: 70
Queue artifacts to list: 63

Code paths:
- App.tsx:onImportBackup
- src/lib/files.ts:parseBackupZip
- src/lib/files.ts:mergeImportedData
- expo-document-picker

Execution steps:
- S1: Run the Expo app on a native simulator or real device.
- S2: Create or switch to an account that does not already contain the backup data.
- S3: Open Data and import the backup ZIP fixture through the document picker.
- S4: Inspect inventory and imported pattern detail after merge.
- S5: Import the missing-pattern-image backup ZIP fixture through the document picker.
- S6: Confirm the app keeps the inventory and pattern records while warning that one pattern image was not restored.
- S7: Import the malformed-pattern-image-map backup ZIP fixture through the document picker.
- S8: Confirm the app treats the malformed pattern image mapping as a missing image while keeping pattern detail available.
- S9: Import the dirty backup ZIP fixture through the document picker.
- S10: Confirm fractional, negative, and unknown inventory rows are sanitized and invalid or empty pattern rows are filtered.
- S11: Import the invalid non-ZIP, corrupt-manifest, missing-manifest, and incompatible-version backup fixtures through the document picker.
- S12: Confirm each invalid backup shows the expected friendly failure notice and keeps the account data unchanged.
- S13: Import the incomplete backup ZIP fixture through the document picker.
- S14: Confirm the app shows the incomplete-backup failure notice and keeps the account data unchanged.

Expected results:
- R1: A visible busy label appears while importing.
- R2: The backup import completes with a visible completion notice.
- R3: Inventory and patterns from the ZIP merge into the active account.
- R4: Other accounts remain isolated.
- R5: The missing-pattern-image backup imports inventory and pattern data, disables the missing image zoom entry, and shows a visible one-image-not-restored warning.
- R6: The malformed-pattern-image-map backup imports inventory and pattern data, treats the malformed image mapping as missing, disables the missing image zoom entry, and shows a visible one-image-not-restored warning.
- R7: The dirty backup imports only valid positive inventory rows and only retains non-empty valid pattern beads.
- R8: The invalid non-ZIP backup fails with the unreadable-backup friendly error and leaves account data unchanged.
- R9: The corrupt-manifest backup fails with the manifest-parse friendly error and leaves account data unchanged.
- R10: The missing-manifest backup fails with the missing-manifest friendly error and leaves account data unchanged.
- R11: The incompatible-version backup fails with the incompatible-format friendly error and leaves account data unchanged.
- R12: The incomplete backup fails with a visible friendly error.
- R13: The failed incomplete backup import does not change inventory, patterns, or the active account.

Required evidence checklist:
- E1: Device or simulator platform and OS version
- E2: Screenshot and UI hierarchy before import showing target account
- E3: Screenshot and UI hierarchy after import showing inventory or pattern merge
- E4: Screenshot and UI hierarchy of missing-pattern-image warning and retained pattern detail
- E5: Screenshot and UI hierarchy of malformed-pattern-image-map warning and retained pattern detail
- E6: Screenshot and UI hierarchy showing dirty backup sanitization results
- E7: Screenshot and UI hierarchy showing invalid non-ZIP backup failure result
- E8: Screenshot and UI hierarchy showing corrupt-manifest backup failure result
- E9: Screenshot and UI hierarchy showing missing-manifest backup failure result
- E10: Screenshot and UI hierarchy showing incompatible-version backup failure result
- E11: Screenshot and UI hierarchy of incomplete-backup failure notice
- E12: Tester notes on picker and responsiveness

Required outcome notes:
- Record the target account before import.
- Record the backup import completion notice.
- Describe the imported inventory or pattern merge result.
- State whether other accounts remained isolated.
- Record the missing-pattern-image backup warning and confirm the pattern detail remains available.
- Record the malformed-pattern-image-map backup warning and confirm the pattern detail remains available.
- State whether the missing image zoom entry is disabled.
- Record the dirty backup sanitization result, including filtered fractional, negative, unknown, invalid, or empty rows.
- Confirm the valid dirty backup pattern remains available after sanitization.
- Record the invalid non-ZIP backup unreadable-file failure notice and unchanged account data.
- Record the corrupt-manifest backup parse failure notice and unchanged account data.
- Record the missing-manifest backup failure notice and unchanged account data.
- Record the incompatible-version backup failure notice and unchanged account data.
- Record the incomplete backup failure notice.
- State whether inventory, patterns, and active account stayed unchanged after the incomplete backup failure.

Capture commands:
```bash
CASE_ID=native-backup-import CAPTURE_LABEL=before npm run test:native-case-evidence
CASE_ID=native-backup-import CAPTURE_LABEL=after npm run test:native-case-evidence
CASE_ID=native-backup-import CAPTURE_LABEL=missing-image-warning npm run test:native-case-evidence
CASE_ID=native-backup-import CAPTURE_LABEL=dirty-sanitized npm run test:native-case-evidence
CASE_ID=native-backup-import CAPTURE_LABEL=invalid-nonzip npm run test:native-case-evidence
CASE_ID=native-backup-import CAPTURE_LABEL=corrupt-manifest npm run test:native-case-evidence
CASE_ID=native-backup-import CAPTURE_LABEL=missing-manifest npm run test:native-case-evidence
CASE_ID=native-backup-import CAPTURE_LABEL=incompatible-version npm run test:native-case-evidence
CASE_ID=native-backup-import CAPTURE_LABEL=incomplete-failure npm run test:native-case-evidence
```

### 5. native-export-share-sheets

Title: Native inventory, backup, and pattern export share sheets
Category: native-export
Fixtures: none
Missing evidence: 0
Missing evidence recovery: none
Capture manifest ready: 0/4
Capture manifest missing artifacts: 0
Capture manifest invalid artifacts: 4
First capture command: `CASE_ID=native-export-share-sheets CAPTURE_LABEL=inventory-share-sheet npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/native-export-share-sheets-notes.template.txt`
Canonical notes: `docs/test-cases/native-device-evidence/native-export-share-sheets-notes.txt`
Notes replacement rule: Copy docs/test-cases/native-device-evidence/native-export-share-sheets-notes.template.txt to docs/test-cases/native-device-evidence/native-export-share-sheets-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
Candidate evidence uses canonical notes: yes
Candidate evidence uses notes template: no
Result candidate: `docs/test-cases/manual-native-results.completed-candidate.json`
Evidence entries to list: 35
Queue artifacts to list: 28

Code paths:
- App.tsx:onExportInventory
- App.tsx:onExportBackup
- App.tsx:onExportPattern
- src/lib/files.ts:shareFile

Execution steps:
- S1: Run the Expo app on a native simulator or real device with at least one recognized pattern.
- S2: Export inventory Excel from Data.
- S3: Export full backup ZIP from Data.
- S4: Export a pattern workbook from the pattern action panel.
- S5: Dismiss or complete each native share sheet.

Expected results:
- R1: Each export opens a native share sheet when sharing is available.
- R2: Each export returns to the app without a crash.
- R3: The app shows a visible completion notice after the export action.

Required evidence checklist:
- E1: Device or simulator platform and OS version
- E2: Screenshot and UI hierarchy of inventory export native share sheet
- E3: Screenshot and UI hierarchy of backup export native share sheet
- E4: Screenshot and UI hierarchy of pattern export native share sheet
- E5: Screenshot and UI hierarchy of app completion notice after export
- E6: Notes listing all three export actions and return behavior

Required outcome notes:
- List inventory export, backup export, and pattern export outcomes.
- Confirm the inventory export native share sheet opened and returned to the app.
- Confirm the backup export native share sheet opened and returned to the app.
- Confirm the pattern export native share sheet opened and returned to the app.
- Record the app completion notice after returning from export.

Capture commands:
```bash
CASE_ID=native-export-share-sheets CAPTURE_LABEL=inventory-share-sheet npm run test:native-case-evidence
CASE_ID=native-export-share-sheets CAPTURE_LABEL=backup-share-sheet npm run test:native-case-evidence
CASE_ID=native-export-share-sheets CAPTURE_LABEL=pattern-share-sheet npm run test:native-case-evidence
CASE_ID=native-export-share-sheets CAPTURE_LABEL=completion npm run test:native-case-evidence
```

### 6. native-runtime-responsiveness

Title: Native long-action responsiveness
Category: native-responsiveness
Fixtures: generated-grid-pattern, web-import-backup
Fixture files:
- generated-grid-pattern: docs/test-cases/patterns/generated-grid-pattern.jpg (Known generated native pattern import fixture with expected grid counts F2=40, B2=30, C5=15.)
- web-import-backup: docs/test-cases/ui/web-import-backup.zip (Generated backup ZIP fixture for native restore into another account.)
Fixture staging targets:
- generated-grid-pattern: /sdcard/Download/bead-count-test-fixtures/generated-grid-pattern.jpg (47482 bytes, sha256 b0520f2d6d7e29c93dda124c479c075fde361a62f444cc439df7ca7f25b80dc0)
- web-import-backup: /sdcard/Download/bead-count-test-fixtures/web-import-backup.zip (111960 bytes, sha256 95bdf5d70b9ecc14666aeaab6e493b4594c3a56edcd52fc5cf51f4eded291691)
Missing evidence: 0
Missing evidence recovery: none
Capture manifest ready: 0/3
Capture manifest missing artifacts: 0
Capture manifest invalid artifacts: 3
First capture command: `CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=recognition npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.template.txt`
Canonical notes: `docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.txt`
Notes replacement rule: Copy docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.template.txt to docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
Candidate evidence uses canonical notes: yes
Candidate evidence uses notes template: no
Result candidate: `docs/test-cases/manual-native-results.completed-candidate.json`
Evidence entries to list: 31
Queue artifacts to list: 24

Code paths:
- App.tsx busy state
- src/lib/patternRecognition.ts:yieldToUI
- src/lib/files.ts backup import/export helpers

Execution steps:
- S1: Run pattern recognition using the generated grid fixture.
- S2: Run backup import using the ZIP fixture.
- S3: Run backup export on a populated account.
- S4: During each operation, try switching tabs or tapping a disabled long-action button only after observing the busy state.

Expected results:
- R1: Long actions show clear busy text and do not appear silently stuck.
- R2: The UI remains observably alive while work is pending.
- R3: Buttons that would conflict with the running action are disabled.
- R4: Completion or failure is surfaced in the app.

Required evidence checklist:
- E1: Device or simulator platform and OS version
- E2: Screenshot or video and UI hierarchy of recognition responsiveness busy state
- E3: Gfxinfo artifact captured during recognition responsiveness
- E4: Screenshot or video and UI hierarchy of backup import responsiveness busy state
- E5: Gfxinfo artifact captured during backup import responsiveness
- E6: Video and UI hierarchy of backup export responsiveness busy state
- E7: Screenrecord status and gfxinfo artifact captured during backup export responsiveness
- E8: Notes for recognition, backup import, and backup export observed delay or duration, disabled conflicting buttons, and completion or failure feedback

Required outcome notes:
- Record recognition, backup import, and backup export responsiveness.
- Mention visible busy state and disabled conflicting buttons.
- Record completion or failure feedback and observed delay or duration.

Capture commands:
```bash
CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=recognition npm run test:native-case-evidence
CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=backup-import npm run test:native-case-evidence
CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=backup-export CAPTURE_VIDEO=1 npm run test:native-case-evidence
```

### 7. native-zoom-gesture

Title: Native full-screen pattern image pinch zoom and drag
Category: native-gesture
Fixtures: generated-grid-pattern
Fixture files:
- generated-grid-pattern: docs/test-cases/patterns/generated-grid-pattern.jpg (Known generated native pattern import fixture with expected grid counts F2=40, B2=30, C5=15.)
Fixture staging targets:
- generated-grid-pattern: /sdcard/Download/bead-count-test-fixtures/generated-grid-pattern.jpg (47482 bytes, sha256 b0520f2d6d7e29c93dda124c479c075fde361a62f444cc439df7ca7f25b80dc0)
Missing evidence: 1
Missing evidence recovery:
- docs/test-cases/native-device-evidence/native-zoom-gesture-notes.txt: Do not pre-create docs/test-cases/native-device-evidence/native-zoom-gesture-notes.txt. After the native case runs on a real device or stable simulator, copy docs/test-cases/native-device-evidence/native-zoom-gesture-notes.template.txt to docs/test-cases/native-device-evidence/native-zoom-gesture-notes.txt, replace every TODO with observed results, and list only the canonical notes file in completed-candidate evidence.
Capture manifest ready: 0/4
Capture manifest missing artifacts: 0
Capture manifest invalid artifacts: 4
First capture command: `CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-open npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/native-zoom-gesture-notes.template.txt`
Canonical notes: `docs/test-cases/native-device-evidence/native-zoom-gesture-notes.txt`
Notes replacement rule: Copy docs/test-cases/native-device-evidence/native-zoom-gesture-notes.template.txt to docs/test-cases/native-device-evidence/native-zoom-gesture-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
Candidate evidence uses canonical notes: yes
Candidate evidence uses notes template: no
Result candidate: `docs/test-cases/manual-native-results.completed-candidate.json`
Evidence entries to list: 35
Queue artifacts to list: 28

Code paths:
- App.tsx:ZoomableImage
- React Native ScrollView maximumZoomScale/minimumZoomScale

Execution steps:
- S1: Run the Expo app on a touch-capable native device or simulator.
- S2: Open a recognized pattern detail.
- S3: Open the full-screen image viewer.
- S4: Pinch zoom in and out, then drag the zoomed image.
- S5: Close the viewer.

Expected results:
- R1: Pinch zoom changes image scale.
- R2: Dragging works while zoomed.
- R3: The close control remains usable and text does not overlap it.

Required evidence checklist:
- E1: Device or simulator platform and OS version
- E2: Screenshot and UI hierarchy of full-screen viewer opened
- E3: Screenshot and UI hierarchy after pinch zoom changes image scale
- E4: Screenshot and UI hierarchy after dragging while zoomed
- E5: Screenshot and UI hierarchy after closing the viewer
- E6: Tester notes confirming pinch, drag, close-control behavior, and clipping or overlap observations

Required outcome notes:
- Confirm pinch zoom changed image scale.
- Confirm drag worked while zoomed.
- Confirm the close control remained usable.
- Record any native viewer clipping or overlap.

Capture commands:
```bash
CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-open npm run test:native-case-evidence
CASE_ID=native-zoom-gesture CAPTURE_LABEL=pinch-zoomed npm run test:native-case-evidence
CASE_ID=native-zoom-gesture CAPTURE_LABEL=dragged-zoomed npm run test:native-case-evidence
CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-closed npm run test:native-case-evidence
```

### 8. human-visual-review

Title: Human review of saved Web screenshots and native screens
Category: manual-visual-review
Fixtures: saved-web-screenshots
Fixture files:
- saved-web-screenshots: docs/test-cases/ui (Saved desktop and mobile screenshots for human visual review.)
Missing evidence: 0
Missing evidence recovery: none
Capture manifest ready: 0/3
Capture manifest missing artifacts: 0
Capture manifest invalid artifacts: 3
First capture command: `CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-inventory npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/human-visual-review-notes.template.txt`
Canonical notes: `docs/test-cases/native-device-evidence/human-visual-review-notes.txt`
Notes replacement rule: Copy docs/test-cases/native-device-evidence/human-visual-review-notes.template.txt to docs/test-cases/native-device-evidence/human-visual-review-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
Candidate evidence uses canonical notes: yes
Candidate evidence uses notes template: no
Result candidate: `docs/test-cases/manual-native-results.completed-candidate.json`
Evidence entries to list: 30
Queue artifacts to list: 21

Code paths:
- docs/test-cases/ui/*.png
- docs/test-cases/visual-review-report.json
- docs/test-cases/ui/*layout-audit-report.json

Execution steps:
- S1: Open saved desktop and mobile screenshots under docs/test-cases/ui.
- S2: Inspect native screens used in the cases above.
- S3: Check for modern visual polish, readable hierarchy, obvious controls, and no incoherent overlap.
- S4: Record any UI issues that automation would not catch.

Expected results:
- R1: Saved Web screenshots look polished and readable.
- R2: Native screens remain readable on the tested device or simulator.
- R3: No material text clipping, overlap, hidden controls, or confusing long-action state is observed.

Required evidence checklist:
- E1: Reviewer name
- E2: Review date
- E3: List of screenshot groups reviewed
- E4: Saved Web visual review reports
- E5: Native inventory screen screenshot or video and UI hierarchy
- E6: Native pattern detail screen screenshot or video and UI hierarchy
- E7: Native account/export screen screenshot or video and UI hierarchy
- E8: Notes for pass or each visual issue, including clipping, overlap, hidden controls, and long-action state clarity

Required outcome notes:
- Record reviewer identity and review date.
- List saved Web screenshots and native inventory, pattern detail, and account/export screens reviewed.
- State the pass/fail visual criteria, including clipping, overlap, hidden controls, and long-action state clarity.

Capture commands:
```bash
CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-inventory npm run test:native-case-evidence
CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-pattern-detail npm run test:native-case-evidence
CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-account-export npm run test:native-case-evidence
```

## Finalization

```bash
npm run test:native-manual-evidence-gaps
npm run test:native-manual-result-entry-checklist
MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json npm run test:native-result-readiness
MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json npm run test:native-result-apply
npm run test:native-manual-handoff
npm run test:manual-plan
npm run test:local-audit
npm run test:completion-audit
git diff --check
```

Completion stays blocked until every required native/manual case is executed on a real device or stable simulator, recorded in the completed candidate, accepted by readiness, written to `manual-native-results.json` by the apply helper, and confirmed by `npm run test:completion-audit`.

