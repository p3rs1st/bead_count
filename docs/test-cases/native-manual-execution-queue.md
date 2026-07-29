# Native Manual Execution Queue

This short queue is generated from `manual-native-plan.json`, the pending native result draft, the evidence gap report, and the handoff report. It is a device-execution checklist only: it does not execute native picker, document-picker, share-sheet, gesture, responsiveness, or visual-review workflows; it does not edit `manual-native-results.json`; and it must not be treated as completion evidence.

Status: missing_native_manual_evidence
Required cases: 8
Missing evidence files: 175
Capture commands: 31

## Next Actions

1. native-pattern-generated-grid
   - Category: native-pattern-import
   - Fixtures:
     - generated-grid-pattern: docs/test-cases/patterns/generated-grid-pattern.jpg (Known generated native pattern import fixture with expected grid counts F2=40, B2=30, C5=15.)
   - Missing evidence: 14
   - Missing required prompts: 4
   - Capture: `CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence`
   - Notes: `docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.template.txt`
   - Result entry: missing_evidence_files
2. native-pattern-downloaded-webp
   - Category: native-pattern-import
   - Fixtures:
     - pixelbeads-cute-cat-webp: docs/test-cases/patterns/pixelbeads-cute-cat.webp (Downloaded real-world Pixelbeads WebP fixture for platform picker and native image normalization validation.)
   - Missing evidence: 14
   - Missing required prompts: 5
   - Capture: `CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=picker npm run test:native-case-evidence`
   - Notes: `docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-notes.template.txt`
   - Result entry: missing_evidence_files
3. native-excel-import
   - Category: native-inventory-import
   - Fixtures:
     - web-import-deltas: docs/test-cases/ui/web-import-deltas.xlsx (Generated Excel workbook with positive and negative inventory deltas for native DocumentPicker import validation.)
     - web-missing-amount-deltas: docs/test-cases/ui/web-missing-amount-deltas.xlsx (Generated Excel workbook with missing, zero, fractional, and one valid inventory delta row for native import filtering validation.)
     - web-empty-deltas: docs/test-cases/ui/web-empty-deltas.xlsx (Generated Excel workbook without importable bead deltas for native empty-import failure validation.)
   - Missing evidence: 22
   - Missing required prompts: 6
   - Capture: `CASE_ID=native-excel-import CAPTURE_LABEL=before npm run test:native-case-evidence`
   - Notes: `docs/test-cases/native-device-evidence/native-excel-import-notes.template.txt`
   - Result entry: missing_evidence_files
4. native-backup-import
   - Category: native-backup
   - Fixtures:
     - web-import-backup: docs/test-cases/ui/web-import-backup.zip (Generated backup ZIP fixture for native restore into another account.)
     - web-incomplete-backup: docs/test-cases/ui/web-incomplete-backup.zip (Generated incomplete backup ZIP fixture for native DocumentPicker error handling validation.)
     - web-missing-pattern-image-backup: docs/test-cases/ui/web-missing-pattern-image-backup.zip (Generated backup ZIP fixture whose manifest references a missing pattern image, for native partial image-restore validation.)
     - web-dirty-backup: docs/test-cases/ui/web-dirty-backup.zip (Generated backup ZIP fixture with fractional, negative, unknown, and empty rows for native import sanitization validation.)
     - web-invalid-backup: docs/test-cases/ui/web-invalid-backup.zip (Generated non-ZIP backup fixture for native DocumentPicker unreadable-backup error validation.)
     - web-corrupt-manifest-backup: docs/test-cases/ui/web-corrupt-manifest-backup.zip (Generated backup ZIP fixture with corrupt JSON manifest for native DocumentPicker parse-error validation.)
     - web-missing-manifest-backup: docs/test-cases/ui/web-missing-manifest-backup.zip (Generated backup ZIP fixture without bead-count-backup.json for native DocumentPicker missing-manifest validation.)
     - web-incompatible-backup: docs/test-cases/ui/web-incompatible-backup.zip (Generated backup ZIP fixture with incompatible backup version for native DocumentPicker compatibility-error validation.)
   - Missing evidence: 42
   - Missing required prompts: 11
   - Capture: `CASE_ID=native-backup-import CAPTURE_LABEL=before npm run test:native-case-evidence`
   - Notes: `docs/test-cases/native-device-evidence/native-backup-import-notes.template.txt`
   - Result entry: missing_evidence_files
5. native-export-share-sheets
   - Category: native-export
   - Fixtures: none
   - Missing evidence: 22
   - Missing required prompts: 6
   - Capture: `CASE_ID=native-export-share-sheets CAPTURE_LABEL=inventory-share-sheet npm run test:native-case-evidence`
   - Notes: `docs/test-cases/native-device-evidence/native-export-share-sheets-notes.template.txt`
   - Result entry: missing_evidence_files
6. native-runtime-responsiveness
   - Category: native-responsiveness
   - Fixtures:
     - generated-grid-pattern: docs/test-cases/patterns/generated-grid-pattern.jpg (Known generated native pattern import fixture with expected grid counts F2=40, B2=30, C5=15.)
     - web-import-backup: docs/test-cases/ui/web-import-backup.zip (Generated backup ZIP fixture for native restore into another account.)
   - Missing evidence: 21
   - Missing required prompts: 8
   - Capture: `CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=recognition npm run test:native-case-evidence`
   - Notes: `docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.template.txt`
   - Result entry: missing_evidence_files
7. native-zoom-gesture
   - Category: native-gesture
   - Fixtures:
     - generated-grid-pattern: docs/test-cases/patterns/generated-grid-pattern.jpg (Known generated native pattern import fixture with expected grid counts F2=40, B2=30, C5=15.)
   - Missing evidence: 22
   - Missing required prompts: 6
   - Capture: `CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-open npm run test:native-case-evidence`
   - Notes: `docs/test-cases/native-device-evidence/native-zoom-gesture-notes.template.txt`
   - Result entry: missing_evidence_files
8. human-visual-review
   - Category: manual-visual-review
   - Fixtures:
     - saved-web-screenshots: docs/test-cases/ui (Saved desktop and mobile screenshots for human visual review.)
   - Missing evidence: 18
   - Missing required prompts: 8
   - Capture: `CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-inventory npm run test:native-case-evidence`
   - Notes: `docs/test-cases/native-device-evidence/human-visual-review-notes.template.txt`
   - Result entry: missing_evidence_files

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
Fixture files:
- generated-grid-pattern: docs/test-cases/patterns/generated-grid-pattern.jpg (Known generated native pattern import fixture with expected grid counts F2=40, B2=30, C5=15.)
Missing evidence: 14
First capture command: `CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.template.txt`

Code paths:
- App.tsx:onImportPattern
- src/lib/patternRecognition.ts:recognizePatternImage
- src/lib/patternRecognition.ts:recognizePatternImageBase64

Execution steps:
1. Run the Expo app on a native simulator or real device.
2. Open Patterns and choose the generated grid JPEG from the image picker.
3. Watch the import while recognition is running.
4. Open the imported pattern detail after success.

Expected results:
- A visible busy label appears while selecting or recognizing the image.
- Recognition completes without an app freeze or native crash.
- The result shows success with method or note for grid-color-count.
- Recognized counts include F2=40, B2=30, and C5=15.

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
Fixture files:
- pixelbeads-cute-cat-webp: docs/test-cases/patterns/pixelbeads-cute-cat.webp (Downloaded real-world Pixelbeads WebP fixture for platform picker and native image normalization validation.)
Missing evidence: 14
First capture command: `CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=picker npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-notes.template.txt`

Code paths:
- App.tsx:onImportPattern
- src/lib/patternRecognition.ts:recognizePatternImage
- expo-image-picker
- expo-image-manipulator

Execution steps:
1. Run the Expo app on a native simulator or real device.
2. Open Patterns and choose the downloaded Pixelbeads WebP fixture.
3. Record whether the platform picker accepts the WebP directly or exposes a normalized asset.
4. Open the imported pattern detail if recognition succeeds.

Expected results:
- The picker path either imports successfully or produces a documented, user-visible failure.
- If imported, recognition completes and the detail view shows the recognition method or note.
- No silent hang occurs during native image normalization.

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
Fixture files:
- web-import-deltas: docs/test-cases/ui/web-import-deltas.xlsx (Generated Excel workbook with positive and negative inventory deltas for native DocumentPicker import validation.)
- web-missing-amount-deltas: docs/test-cases/ui/web-missing-amount-deltas.xlsx (Generated Excel workbook with missing, zero, fractional, and one valid inventory delta row for native import filtering validation.)
- web-empty-deltas: docs/test-cases/ui/web-empty-deltas.xlsx (Generated Excel workbook without importable bead deltas for native empty-import failure validation.)
Missing evidence: 22
First capture command: `CASE_ID=native-excel-import CAPTURE_LABEL=before npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/native-excel-import-notes.template.txt`

Code paths:
- App.tsx:onImportExcel
- src/lib/files.ts:parseExcelDeltas
- src/lib/files.ts:parseExcelDeltasFromReader
- expo-document-picker

Execution steps:
1. Run the Expo app on a native simulator or real device.
2. Seed or create an account with F2, B2, and C5 inventory so import deltas can be checked before and after.
3. Open Data and import the main Excel delta fixture through the native document picker.
4. Confirm positive and negative deltas are applied and the visible completion notice reports three processed bead colors.
5. Import the missing-amount Excel fixture through the native document picker.
6. Confirm missing, zero, and fractional quantity rows are ignored while the valid B2 delta is applied.
7. Import the empty Excel fixture through the native document picker.
8. Confirm the empty-import friendly failure notice appears and inventory remains unchanged.

Expected results:
- A visible busy label appears while selecting or parsing Excel.
- The main Excel import applies F2 +11, B2 +4, and C5 -2 to the active account.
- The missing-amount Excel import only applies the valid B2 +6 row.
- The empty Excel import fails with a visible actionable error.
- Failed or ignored Excel rows do not create no-op inventory records.
- The app clears busy state and remains responsive after each import.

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
Fixture files:
- web-import-backup: docs/test-cases/ui/web-import-backup.zip (Generated backup ZIP fixture for native restore into another account.)
- web-incomplete-backup: docs/test-cases/ui/web-incomplete-backup.zip (Generated incomplete backup ZIP fixture for native DocumentPicker error handling validation.)
- web-missing-pattern-image-backup: docs/test-cases/ui/web-missing-pattern-image-backup.zip (Generated backup ZIP fixture whose manifest references a missing pattern image, for native partial image-restore validation.)
- web-dirty-backup: docs/test-cases/ui/web-dirty-backup.zip (Generated backup ZIP fixture with fractional, negative, unknown, and empty rows for native import sanitization validation.)
- web-invalid-backup: docs/test-cases/ui/web-invalid-backup.zip (Generated non-ZIP backup fixture for native DocumentPicker unreadable-backup error validation.)
- web-corrupt-manifest-backup: docs/test-cases/ui/web-corrupt-manifest-backup.zip (Generated backup ZIP fixture with corrupt JSON manifest for native DocumentPicker parse-error validation.)
- web-missing-manifest-backup: docs/test-cases/ui/web-missing-manifest-backup.zip (Generated backup ZIP fixture without bead-count-backup.json for native DocumentPicker missing-manifest validation.)
- web-incompatible-backup: docs/test-cases/ui/web-incompatible-backup.zip (Generated backup ZIP fixture with incompatible backup version for native DocumentPicker compatibility-error validation.)
Missing evidence: 42
First capture command: `CASE_ID=native-backup-import CAPTURE_LABEL=before npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/native-backup-import-notes.template.txt`

Code paths:
- App.tsx:onImportBackup
- src/lib/files.ts:parseBackupZip
- src/lib/files.ts:mergeImportedData
- expo-document-picker

Execution steps:
1. Run the Expo app on a native simulator or real device.
2. Create or switch to an account that does not already contain the backup data.
3. Open Data and import the backup ZIP fixture through the document picker.
4. Inspect inventory and imported pattern detail after merge.
5. Import the missing-pattern-image backup ZIP fixture through the document picker.
6. Confirm the app keeps the inventory and pattern records while warning that one pattern image was not restored.
7. Import the dirty backup ZIP fixture through the document picker.
8. Confirm fractional, negative, and unknown inventory rows are sanitized and invalid or empty pattern rows are filtered.
9. Import the invalid non-ZIP, corrupt-manifest, missing-manifest, and incompatible-version backup fixtures through the document picker.
10. Confirm each invalid backup shows the expected friendly failure notice and keeps the account data unchanged.
11. Import the incomplete backup ZIP fixture through the document picker.
12. Confirm the app shows the incomplete-backup failure notice and keeps the account data unchanged.

Expected results:
- A visible busy label appears while importing.
- The backup import completes with a visible completion notice.
- Inventory and patterns from the ZIP merge into the active account.
- Other accounts remain isolated.
- The missing-pattern-image backup imports inventory and pattern data, disables the missing image zoom entry, and shows a visible one-image-not-restored warning.
- The dirty backup imports only valid positive inventory rows and only retains non-empty valid pattern beads.
- The invalid non-ZIP backup fails with the unreadable-backup friendly error and leaves account data unchanged.
- The corrupt-manifest backup fails with the manifest-parse friendly error and leaves account data unchanged.
- The missing-manifest backup fails with the missing-manifest friendly error and leaves account data unchanged.
- The incompatible-version backup fails with the incompatible-format friendly error and leaves account data unchanged.
- The incomplete backup fails with a visible friendly error.
- The failed incomplete backup import does not change inventory, patterns, or the active account.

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

Code paths:
- App.tsx:onExportInventory
- App.tsx:onExportBackup
- App.tsx:onExportPattern
- src/lib/files.ts:shareFile

Execution steps:
1. Run the Expo app on a native simulator or real device with at least one recognized pattern.
2. Export inventory Excel from Data.
3. Export full backup ZIP from Data.
4. Export a pattern workbook from the pattern action panel.
5. Dismiss or complete each native share sheet.

Expected results:
- Each export opens a native share sheet when sharing is available.
- Each export returns to the app without a crash.
- The app shows a visible completion notice after the export action.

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
Missing evidence: 21
First capture command: `CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=recognition npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.template.txt`

Code paths:
- App.tsx busy state
- src/lib/patternRecognition.ts:yieldToUI
- src/lib/files.ts backup import/export helpers

Execution steps:
1. Run pattern recognition using the generated grid fixture.
2. Run backup import using the ZIP fixture.
3. Run backup export on a populated account.
4. During each operation, try switching tabs or tapping a disabled long-action button only after observing the busy state.

Expected results:
- Long actions show clear busy text and do not appear silently stuck.
- The UI remains observably alive while work is pending.
- Buttons that would conflict with the running action are disabled.
- Completion or failure is surfaced in the app.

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
Missing evidence: 22
First capture command: `CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-open npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/native-zoom-gesture-notes.template.txt`

Code paths:
- App.tsx:ZoomableImage
- React Native ScrollView maximumZoomScale/minimumZoomScale

Execution steps:
1. Run the Expo app on a touch-capable native device or simulator.
2. Open a recognized pattern detail.
3. Open the full-screen image viewer.
4. Pinch zoom in and out, then drag the zoomed image.
5. Close the viewer.

Expected results:
- Pinch zoom changes image scale.
- Dragging works while zoomed.
- The close control remains usable and text does not overlap it.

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
Missing evidence: 18
First capture command: `CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-inventory npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/human-visual-review-notes.template.txt`

Code paths:
- docs/test-cases/ui/*.png
- docs/test-cases/visual-review-report.json
- docs/test-cases/ui/*layout-audit-report.json

Execution steps:
1. Open saved desktop and mobile screenshots under docs/test-cases/ui.
2. Inspect native screens used in the cases above.
3. Check for modern visual polish, readable hierarchy, obvious controls, and no incoherent overlap.
4. Record any UI issues that automation would not catch.

Expected results:
- Saved Web screenshots look polished and readable.
- Native screens remain readable on the tested device or simulator.
- No material text clipping, overlap, hidden controls, or confusing long-action state is observed.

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

