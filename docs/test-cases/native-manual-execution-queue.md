# Native Manual Execution Queue

This short queue is generated from `manual-native-plan.json`, the pending native result draft, the evidence gap report, and the handoff report. It is a device-execution checklist only: it does not execute native picker, document-picker, share-sheet, gesture, responsiveness, or visual-review workflows; it does not edit `manual-native-results.json`; and it must not be treated as completion evidence.

Status: missing_native_manual_evidence
Required cases: 8
Missing evidence files: 175
Capture commands: 31

## Preparation

```bash
npm run test:native-device-evidence
npm run test:native-fixture-staging
npm run test:native-app-launch-prep
npm run test:native-result-draft
npm run test:native-manual-evidence-gaps
```

## Cases

### 1. native-pattern-generated-grid

Title: Native import of generated grid JPEG
Category: native-pattern-import
Fixtures: generated-grid-pattern
Missing evidence: 14
First capture command: `CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.template.txt`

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
Fixtures: pixelbeads-cute-cat-webp
Missing evidence: 14
First capture command: `CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=picker npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-notes.template.txt`

Required evidence checklist:
- E1: Device or simulator platform and OS version
- E2: Screenshot and UI hierarchy of picker WebP state
- E3: Screenshot and UI hierarchy of success or user-visible failure
- E4: Notes on picker WebP behavior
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
Missing evidence: 22
First capture command: `CASE_ID=native-excel-import CAPTURE_LABEL=before npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/native-excel-import-notes.template.txt`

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
Fixtures: web-import-backup, web-incomplete-backup, web-missing-pattern-image-backup, web-dirty-backup, web-invalid-backup, web-corrupt-manifest-backup, web-missing-manifest-backup, web-incompatible-backup
Missing evidence: 42
First capture command: `CASE_ID=native-backup-import CAPTURE_LABEL=before npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/native-backup-import-notes.template.txt`

Required evidence checklist:
- E1: Device or simulator platform and OS version
- E2: Screenshot and UI hierarchy before import showing target account
- E3: Screenshot and UI hierarchy after import showing inventory or pattern merge
- E4: Screenshot and UI hierarchy of missing-pattern-image warning and retained pattern detail
- E5: Screenshot and UI hierarchy showing dirty backup sanitization results
- E6: Screenshot and UI hierarchy showing invalid non-ZIP backup failure result
- E7: Screenshot and UI hierarchy showing corrupt-manifest backup failure result
- E8: Screenshot and UI hierarchy showing missing-manifest backup failure result
- E9: Screenshot and UI hierarchy showing incompatible-version backup failure result
- E10: Screenshot and UI hierarchy of incomplete-backup failure notice
- E11: Tester notes on picker and responsiveness

Required outcome notes:
- Record the target account before import.
- Record the backup import completion notice.
- Describe the imported inventory or pattern merge result.
- State whether other accounts remained isolated.
- Record the missing-pattern-image backup warning and confirm the pattern detail remains available.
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
Missing evidence: 22
First capture command: `CASE_ID=native-export-share-sheets CAPTURE_LABEL=inventory-share-sheet npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/native-export-share-sheets-notes.template.txt`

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
Missing evidence: 21
First capture command: `CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=recognition npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.template.txt`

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
Missing evidence: 22
First capture command: `CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-open npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/native-zoom-gesture-notes.template.txt`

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
Missing evidence: 18
First capture command: `CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-inventory npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/human-visual-review-notes.template.txt`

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
CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-account-export CAPTURE_VIDEO=1 npm run test:native-case-evidence
```

## Finalization

```bash
npm run test:native-manual-evidence-gaps
MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json npm run test:native-result-readiness
MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json npm run test:native-result-apply
npm run test:native-manual-handoff
npm run test:manual-plan
npm run test:local-audit
npm run test:completion-audit
git diff --check
```

Completion stays blocked until every required native/manual case is executed on a real device or stable simulator, recorded in `manual-native-results.json`, accepted by the readiness/apply helpers, and confirmed by `npm run test:completion-audit`.

