# Native Manual Result Entry Checklist

This checklist is generated from the native/manual execution queue, next-actions report, pending candidate skeleton, and clean-state report. It is a result-entry aid only: it does not connect to a device, collect evidence, edit `manual-native-results.json`, apply a result candidate, or provide native/manual completion evidence.

Status: missing_native_manual_evidence
Required cases: 8
Capture commands: 31
Pending skeleton cases: 8
Blocked result-entry cases: 8
Required fields per case: 12
Required E prompts: 55
Required S prompts: 49
Required R prompts: 39
Required Q prompts: 45
Completion blocker references: 47
Evidence entries to keep: 278
Queue artifact evidence entries: 220
Capture manifest ready commands: 0/31
Capture manifest missing artifacts: 0
Capture manifest invalid artifacts: 31
Default completed candidate exists: no
Native rerun gate: blocked_until_new_native_target_signal
Repeat blocked native attempts: false
Native rerun gate reason: Do not repeat prior blocked emulator, package-reuse, quick-capture, picker, share-sheet, gesture, responsiveness, or visual-review attempts before a new native target signal exists.
Acceptable new native target signals:
- An adb device reports state=device and can launch the app UI.
- The host exposes /dev/kvm and emulator -accel-check succeeds.
- A stable simulator session can launch the app UI and collect native picker, share-sheet, gesture, responsiveness, and visual artifacts.
Completion evidence: no
Completion boundary: A native target signal is available, every native/manual case has real device or stable simulator capture artifacts, completed canonical notes, a readiness-accepted completed candidate, applied live results, and a zero-blocker completion audit.
Current app source fingerprint: 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
Current app source fingerprint source: `docs/test-cases/manual-native-plan-report.json`

## Candidate Flow

- Draft source: `docs/test-cases/manual-native-results.device-draft.json`
- Candidate skeleton: `docs/test-cases/manual-native-results.completed-candidate.skeleton.json`
- Suggested candidate: `docs/test-cases/manual-native-results.completed-candidate.json`
- Live result file written by apply helper: `docs/test-cases/manual-native-results.json`
- Candidate checks now: `blocked_missing_evidence_files`
- Candidate checks blocked reason: Default candidate init, readiness, and apply are blocked until every native/manual capture artifact exists and every canonical notes file is completed.
- Candidate case readiness blockers: 8
  - `native-pattern-generated-grid`: case=`stale_app_source_evidence_needs_recapture`, candidate=`blocked_missing_evidence_files`
    - blocked while case reports: `stale_app_source_evidence_needs_recapture`
    - reason: Candidate init, readiness, and apply are blocked for native-pattern-generated-grid until every listed capture artifact exists and docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.txt is completed.
  - `native-pattern-downloaded-webp`: case=`stale_app_source_evidence_needs_recapture`, candidate=`blocked_missing_evidence_files`
    - blocked while case reports: `stale_app_source_evidence_needs_recapture`
    - reason: Candidate init, readiness, and apply are blocked for native-pattern-downloaded-webp until every listed capture artifact exists and docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-notes.txt is completed.
  - `native-excel-import`: case=`stale_app_source_evidence_needs_recapture`, candidate=`blocked_missing_evidence_files`
    - blocked while case reports: `stale_app_source_evidence_needs_recapture`
    - reason: Candidate init, readiness, and apply are blocked for native-excel-import until every listed capture artifact exists and docs/test-cases/native-device-evidence/native-excel-import-notes.txt is completed.
  - `native-backup-import`: case=`stale_app_source_evidence_needs_recapture`, candidate=`blocked_missing_evidence_files`
    - blocked while case reports: `stale_app_source_evidence_needs_recapture`
    - reason: Candidate init, readiness, and apply are blocked for native-backup-import until every listed capture artifact exists and docs/test-cases/native-device-evidence/native-backup-import-notes.txt is completed.
  - `native-export-share-sheets`: case=`stale_app_source_evidence_needs_recapture`, candidate=`blocked_missing_evidence_files`
    - blocked while case reports: `stale_app_source_evidence_needs_recapture`
    - reason: Candidate init, readiness, and apply are blocked for native-export-share-sheets until every listed capture artifact exists and docs/test-cases/native-device-evidence/native-export-share-sheets-notes.txt is completed.
  - `native-runtime-responsiveness`: case=`stale_app_source_evidence_needs_recapture`, candidate=`blocked_missing_evidence_files`
    - blocked while case reports: `stale_app_source_evidence_needs_recapture`
    - reason: Candidate init, readiness, and apply are blocked for native-runtime-responsiveness until every listed capture artifact exists and docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.txt is completed.
  - `native-zoom-gesture`: case=`missing_evidence_files`, candidate=`blocked_missing_evidence_files`
    - blocked while case reports: `missing_evidence_files`
    - reason: Candidate init, readiness, and apply are blocked for native-zoom-gesture until every listed capture artifact exists and docs/test-cases/native-device-evidence/native-zoom-gesture-notes.txt is completed.
  - `human-visual-review`: case=`stale_app_source_evidence_needs_recapture`, candidate=`blocked_missing_evidence_files`
    - blocked while case reports: `stale_app_source_evidence_needs_recapture`
    - reason: Candidate init, readiness, and apply are blocked for human-visual-review until every listed capture artifact exists and docs/test-cases/native-device-evidence/human-visual-review-notes.txt is completed.
- Summary requirements before readiness/apply:
  - Set summary.overallStatus to passed only after every required native/manual case result is passed.
  - Set summary.testedBy to include each executed result tester exactly; separate multiple testers with commas, semicolons, or new lines.
  - Set summary.executionWindow to an ISO timestamp range that contains every executedAt value.
  - Set summary.environments to include each executed result environment exactly.
  - Every passed summary environment and result environment must include App source fingerprint: 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d (current value from docs/test-cases/manual-native-plan-report.json; verify before readiness/apply).
  - Keep summary.completionClaim concrete and free of blocked, pending, no-device, or no-evidence language when claiming passed.
- Initialize only after real native/manual capture artifacts and notes exist: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`
- Readiness: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
- Apply: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`

## Stale Source Recapture Shortcut

Use this only after dry-run and preflight when a real native target is available. It narrows the capture helper to cases whose current evidence is stale for the current app source fingerprint.

Gate: `STALE_SOURCE_ONLY=1`
Cases: 7
Capture commands: 27
Completion evidence: no
Rule: Use STALE_SOURCE_ONLY=1 to limit the capture helper to queue cases whose readyForResultEntry is stale_app_source_evidence_needs_recapture; rerun dry run and preflight before adb-backed capture.

Commands:
```bash
STALE_SOURCE_ONLY=1 bash docs/test-cases/native-manual-capture-commands.sh
STALE_SOURCE_ONLY=1 RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_PREFLIGHT_ONLY=1 bash docs/test-cases/native-manual-capture-commands.sh
STALE_SOURCE_ONLY=1 RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_CONFIRM_EACH=1 bash docs/test-cases/native-manual-capture-commands.sh
STALE_SOURCE_ONLY=1 RUN_NATIVE_CAPTURE_COMMANDS=1 bash docs/test-cases/native-manual-capture-commands.sh
```

Cases covered by this shortcut:
- `native-pattern-generated-grid`: 2 commands, next=`CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence`, notes=`docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.txt`
- `native-pattern-downloaded-webp`: 2 commands, next=`CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=picker npm run test:native-case-evidence`, notes=`docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-notes.txt`
- `native-excel-import`: 4 commands, next=`CASE_ID=native-excel-import CAPTURE_LABEL=before npm run test:native-case-evidence`, notes=`docs/test-cases/native-device-evidence/native-excel-import-notes.txt`
- `native-backup-import`: 9 commands, next=`CASE_ID=native-backup-import CAPTURE_LABEL=before npm run test:native-case-evidence`, notes=`docs/test-cases/native-device-evidence/native-backup-import-notes.txt`
- `native-export-share-sheets`: 4 commands, next=`CASE_ID=native-export-share-sheets CAPTURE_LABEL=inventory-share-sheet npm run test:native-case-evidence`, notes=`docs/test-cases/native-device-evidence/native-export-share-sheets-notes.txt`
- `native-runtime-responsiveness`: 3 commands, next=`CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=recognition npm run test:native-case-evidence`, notes=`docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.txt`
- `human-visual-review`: 3 commands, next=`CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-inventory npm run test:native-case-evidence`, notes=`docs/test-cases/native-device-evidence/human-visual-review-notes.txt`

## Case Next Steps

Blocked cases now: 8/8
Candidate checks now: `blocked_missing_evidence_files`
Completion evidence: no

- `native-pattern-generated-grid`: stale_app_source_evidence_needs_recapture
  - next capture: `CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence`
  - canonical notes: `docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.txt`
  - candidate blocked while case reports: `stale_app_source_evidence_needs_recapture`
- `native-pattern-downloaded-webp`: stale_app_source_evidence_needs_recapture
  - next capture: `CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=picker npm run test:native-case-evidence`
  - canonical notes: `docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-notes.txt`
  - candidate blocked while case reports: `stale_app_source_evidence_needs_recapture`
- `native-excel-import`: stale_app_source_evidence_needs_recapture
  - next capture: `CASE_ID=native-excel-import CAPTURE_LABEL=before npm run test:native-case-evidence`
  - canonical notes: `docs/test-cases/native-device-evidence/native-excel-import-notes.txt`
  - candidate blocked while case reports: `stale_app_source_evidence_needs_recapture`
- `native-backup-import`: stale_app_source_evidence_needs_recapture
  - next capture: `CASE_ID=native-backup-import CAPTURE_LABEL=before npm run test:native-case-evidence`
  - canonical notes: `docs/test-cases/native-device-evidence/native-backup-import-notes.txt`
  - candidate blocked while case reports: `stale_app_source_evidence_needs_recapture`
- `native-export-share-sheets`: stale_app_source_evidence_needs_recapture
  - next capture: `CASE_ID=native-export-share-sheets CAPTURE_LABEL=inventory-share-sheet npm run test:native-case-evidence`
  - canonical notes: `docs/test-cases/native-device-evidence/native-export-share-sheets-notes.txt`
  - candidate blocked while case reports: `stale_app_source_evidence_needs_recapture`
- `native-runtime-responsiveness`: stale_app_source_evidence_needs_recapture
  - next capture: `CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=recognition npm run test:native-case-evidence`
  - canonical notes: `docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.txt`
  - candidate blocked while case reports: `stale_app_source_evidence_needs_recapture`
- `native-zoom-gesture`: missing_evidence_files
  - next capture: `CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-open npm run test:native-case-evidence`
  - canonical notes: `docs/test-cases/native-device-evidence/native-zoom-gesture-notes.txt`
  - candidate blocked while case reports: `missing_evidence_files`
- `human-visual-review`: stale_app_source_evidence_needs_recapture
  - next capture: `CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-inventory npm run test:native-case-evidence`
  - canonical notes: `docs/test-cases/native-device-evidence/human-visual-review-notes.txt`
  - candidate blocked while case reports: `stale_app_source_evidence_needs_recapture`

## Completion Blocker Coverage

Use this matrix before filling the completed candidate to confirm every remaining objective blocker is covered by at least one passed native/manual case.

### 方便使用：常用流程可快捷完成且状态清晰

Cases to pass: `native-pattern-generated-grid`, `native-pattern-downloaded-webp`, `native-excel-import`, `native-backup-import`, `native-export-share-sheets`, `native-runtime-responsiveness`, `native-zoom-gesture`, `human-visual-review`
Blocked cases now: 8/8
Next capture commands:
- `CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence`
- `CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=picker npm run test:native-case-evidence`
- `CASE_ID=native-excel-import CAPTURE_LABEL=before npm run test:native-case-evidence`
- `CASE_ID=native-backup-import CAPTURE_LABEL=before npm run test:native-case-evidence`
- `CASE_ID=native-export-share-sheets CAPTURE_LABEL=inventory-share-sheet npm run test:native-case-evidence`
- `CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=recognition npm run test:native-case-evidence`
- `CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-open npm run test:native-case-evidence`
- `CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-inventory npm run test:native-case-evidence`
Readiness after evidence: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
Apply after readiness: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`

### 导入拼豆图纸并自动识别数量

Cases to pass: `native-pattern-generated-grid`, `native-pattern-downloaded-webp`
Blocked cases now: 2/2
Next capture commands:
- `CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence`
- `CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=picker npm run test:native-case-evidence`
Readiness after evidence: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
Apply after readiness: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`

### 多次测试并保证功能正确性

Cases to pass: `native-pattern-generated-grid`, `native-pattern-downloaded-webp`, `native-excel-import`, `native-backup-import`, `native-export-share-sheets`, `native-runtime-responsiveness`, `native-zoom-gesture`, `human-visual-review`
Blocked cases now: 8/8
Next capture commands:
- `CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence`
- `CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=picker npm run test:native-case-evidence`
- `CASE_ID=native-excel-import CAPTURE_LABEL=before npm run test:native-case-evidence`
- `CASE_ID=native-backup-import CAPTURE_LABEL=before npm run test:native-case-evidence`
- `CASE_ID=native-export-share-sheets CAPTURE_LABEL=inventory-share-sheet npm run test:native-case-evidence`
- `CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=recognition npm run test:native-case-evidence`
- `CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-open npm run test:native-case-evidence`
- `CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-inventory npm run test:native-case-evidence`
Readiness after evidence: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
Apply after readiness: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`

### 测试所有功能

Cases to pass: `native-pattern-generated-grid`, `native-pattern-downloaded-webp`, `native-excel-import`, `native-backup-import`, `native-export-share-sheets`, `native-runtime-responsiveness`, `native-zoom-gesture`, `human-visual-review`
Blocked cases now: 8/8
Next capture commands:
- `CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence`
- `CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=picker npm run test:native-case-evidence`
- `CASE_ID=native-excel-import CAPTURE_LABEL=before npm run test:native-case-evidence`
- `CASE_ID=native-backup-import CAPTURE_LABEL=before npm run test:native-case-evidence`
- `CASE_ID=native-export-share-sheets CAPTURE_LABEL=inventory-share-sheet npm run test:native-case-evidence`
- `CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=recognition npm run test:native-case-evidence`
- `CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-open npm run test:native-case-evidence`
- `CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-inventory npm run test:native-case-evidence`
Readiness after evidence: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
Apply after readiness: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`

### 测试所有 UI

Cases to pass: `native-pattern-generated-grid`, `native-pattern-downloaded-webp`, `native-excel-import`, `native-backup-import`, `native-export-share-sheets`, `native-runtime-responsiveness`, `native-zoom-gesture`, `human-visual-review`
Blocked cases now: 8/8
Next capture commands:
- `CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence`
- `CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=picker npm run test:native-case-evidence`
- `CASE_ID=native-excel-import CAPTURE_LABEL=before npm run test:native-case-evidence`
- `CASE_ID=native-backup-import CAPTURE_LABEL=before npm run test:native-case-evidence`
- `CASE_ID=native-export-share-sheets CAPTURE_LABEL=inventory-share-sheet npm run test:native-case-evidence`
- `CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=recognition npm run test:native-case-evidence`
- `CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-open npm run test:native-case-evidence`
- `CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-inventory npm run test:native-case-evidence`
Readiness after evidence: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
Apply after readiness: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`

### 测试用例尽可能覆盖

Cases to pass: `native-pattern-generated-grid`, `native-pattern-downloaded-webp`, `native-excel-import`, `native-backup-import`, `native-export-share-sheets`, `native-runtime-responsiveness`, `native-zoom-gesture`, `human-visual-review`
Blocked cases now: 8/8
Next capture commands:
- `CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence`
- `CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=picker npm run test:native-case-evidence`
- `CASE_ID=native-excel-import CAPTURE_LABEL=before npm run test:native-case-evidence`
- `CASE_ID=native-backup-import CAPTURE_LABEL=before npm run test:native-case-evidence`
- `CASE_ID=native-export-share-sheets CAPTURE_LABEL=inventory-share-sheet npm run test:native-case-evidence`
- `CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=recognition npm run test:native-case-evidence`
- `CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-open npm run test:native-case-evidence`
- `CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-inventory npm run test:native-case-evidence`
Readiness after evidence: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
Apply after readiness: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`

### 支持导入导出账号内容

Cases to pass: `native-backup-import`, `native-export-share-sheets`
Blocked cases now: 2/2
Next capture commands:
- `CASE_ID=native-backup-import CAPTURE_LABEL=before npm run test:native-case-evidence`
- `CASE_ID=native-export-share-sheets CAPTURE_LABEL=inventory-share-sheet npm run test:native-case-evidence`
Readiness after evidence: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
Apply after readiness: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`

### 使用功能按钮时不能无提示卡住，长操作完成时提示

Cases to pass: `native-runtime-responsiveness`
Blocked cases now: 1/1
Next capture commands:
- `CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=recognition npm run test:native-case-evidence`
Readiness after evidence: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
Apply after readiness: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`

### UI 符合现代审美且可读

Cases to pass: `native-zoom-gesture`, `human-visual-review`
Blocked cases now: 2/2
Next capture commands:
- `CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-open npm run test:native-case-evidence`
- `CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-inventory npm run test:native-case-evidence`
Readiness after evidence: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
Apply after readiness: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`

## Case Entry Checklist

### 1. native-pattern-generated-grid

Title: Native import of generated grid JPEG
Category: native-pattern-import
Candidate status now: `pending`
Ready for result entry now: `stale_app_source_evidence_needs_recapture`
Next capture: `CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.template.txt`
Canonical notes: `docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.txt`
Notes replacement rule: Copy docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.template.txt to docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
Candidate evidence uses canonical notes: yes
Candidate evidence uses notes template: no
Candidate checks now: `blocked_missing_evidence_files`
Candidate checks blocked while case reports: `stale_app_source_evidence_needs_recapture`
Candidate checks blocked reason: Candidate init, readiness, and apply are blocked for native-pattern-generated-grid until every listed capture artifact exists and docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.txt is completed.
Missing evidence recovery: none
Completion blockers covered when passed: `方便使用：常用流程可快捷完成且状态清晰`, `导入拼豆图纸并自动识别数量`, `多次测试并保证功能正确性`, `测试所有功能`, `测试所有 UI`, `测试用例尽可能覆盖`
Evidence entries to keep: 21
Queue artifact evidence entries: 14
Capture manifest missing artifacts: 0
Capture manifest invalid artifacts: 2

Required fields to replace in candidate:
- status
- completionBlockersCoveredWhenPassed
- tester
- executedAt
- environment
- evidence
- captureCommands
- requiredEvidenceChecklist
- requiredStepChecklist
- expectedResultChecklist
- requiredOutcomeNotes
- observations

Capture commands:
```bash
CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence
CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=detail npm run test:native-case-evidence
```

Required evidence:
- E1: Device or simulator platform and OS version
- E2: Screenshot and UI hierarchy of busy/import state during generated grid recognition
- E3: Screenshot and UI hierarchy of pattern detail counts
- E4: Tester notes on responsiveness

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

Outcome notes:
- Record the observed recognition method, including grid-color-count if the case passed.
- Record the expected counts exactly as F2=40, B2=30, and C5=15.
- Record the busy state, or explain why recognition completed too quickly to capture it.
- Record responsiveness notes during recognition.

Queue artifact evidence:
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

Capture manifest rows:
- busy: ready=false, missing=0/7, invalid=1, command=`CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy.png
  - present: docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy-focus.txt
  - present: docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy-ui.xml
  - present: docs/test-cases/native-device-evidence/native-pattern-generated-grid-busy-ui-hierarchy-status.txt
- detail: ready=false, missing=0/7, invalid=1, command=`CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=detail npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail.png
  - present: docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail-focus.txt
  - present: docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail-ui.xml
  - present: docs/test-cases/native-device-evidence/native-pattern-generated-grid-detail-ui-hierarchy-status.txt

Notes review guardrails:
- Copy docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.template.txt to docs/test-cases/native-device-evidence/native-pattern-generated-grid-notes.txt only after real-device execution, then replace every TODO.
- The canonical notes file must include exactly one Evidence reviewed summary with concrete observations, not placeholder text.
- The canonical notes file must include exactly one Reviewed evidence files section.
- Reviewed evidence files must list every candidate evidence path for this case, including base device evidence, queue artifacts, and the canonical notes file.
- Reviewed evidence files must not list undeclared files, templates, draft reports, or narrative-only references.
- Each -capture-provenance.txt file must record the matching Case, Capture label, Selected adb serial, package, App source fingerprint, captured media path, and non-completion Boundary text.
- Environment or notes must include app package com.anonymous.bead_count and App source fingerprint: 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d (current value from docs/test-cases/manual-native-plan-report.json; verify before readiness/apply).
- Canonical notes must include App source fingerprint files: App.tsx, app.json, package.json, package-lock.json, tsconfig.json, src/lib/files.ts, src/lib/inventory.ts, src/lib/palette.ts, src/lib/patternRecognition.ts, src/lib/storage.ts, src/lib/types.ts (current file list from docs/test-cases/manual-native-plan-report.json; verify before readiness/apply).
- Candidate captureCommands must match the queue commands exactly before running readiness.
- Run MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness before apply; readiness rejects stale screenshots, UI hierarchy XML, videos, gfxinfo, focus files, serial mismatches, invalid capture provenance, and thin notes.

Candidate checks are listed for after real-device evidence is complete. They are blocked now while this case reports `stale_app_source_evidence_needs_recapture`.

Candidate checks:
```bash
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply
```

### 2. native-pattern-downloaded-webp

Title: Native import of downloaded Pixelbeads WebP
Category: native-pattern-import
Candidate status now: `pending`
Ready for result entry now: `stale_app_source_evidence_needs_recapture`
Next capture: `CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=picker npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-notes.template.txt`
Canonical notes: `docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-notes.txt`
Notes replacement rule: Copy docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-notes.template.txt to docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
Candidate evidence uses canonical notes: yes
Candidate evidence uses notes template: no
Candidate checks now: `blocked_missing_evidence_files`
Candidate checks blocked while case reports: `stale_app_source_evidence_needs_recapture`
Candidate checks blocked reason: Candidate init, readiness, and apply are blocked for native-pattern-downloaded-webp until every listed capture artifact exists and docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-notes.txt is completed.
Missing evidence recovery: none
Completion blockers covered when passed: `方便使用：常用流程可快捷完成且状态清晰`, `导入拼豆图纸并自动识别数量`, `多次测试并保证功能正确性`, `测试所有功能`, `测试所有 UI`, `测试用例尽可能覆盖`
Evidence entries to keep: 21
Queue artifact evidence entries: 14
Capture manifest missing artifacts: 0
Capture manifest invalid artifacts: 2

Required fields to replace in candidate:
- status
- completionBlockersCoveredWhenPassed
- tester
- executedAt
- environment
- evidence
- captureCommands
- requiredEvidenceChecklist
- requiredStepChecklist
- expectedResultChecklist
- requiredOutcomeNotes
- observations

Capture commands:
```bash
CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=picker npm run test:native-case-evidence
CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=result npm run test:native-case-evidence
```

Required evidence:
- E1: Device or simulator platform and OS version
- E2: Screenshot and UI hierarchy of picker WebP state
- E3: Screenshot and UI hierarchy of success or user-visible failure
- E4: Notes on cute-cat and SpongeBob picker WebP behavior
- E5: Tester notes on responsiveness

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

Outcome notes:
- Describe the native picker WebP behavior.
- Record the user-visible success or failure state.
- State that no silent hang occurred, or mark the case failed/blocked.
- Record responsiveness notes during image normalization or recognition.

Queue artifact evidence:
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

Capture manifest rows:
- picker: ready=false, missing=0/7, invalid=1, command=`CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=picker npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-picker-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-picker-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-picker.png
  - present: docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-picker-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-picker-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-picker-focus.txt
  - present: docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-picker-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-picker-ui.xml
  - present: docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-picker-ui-hierarchy-status.txt
- result: ready=false, missing=0/7, invalid=1, command=`CASE_ID=native-pattern-downloaded-webp CAPTURE_LABEL=result npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-result-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-result-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-result.png
  - present: docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-result-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-result-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-result-focus.txt
  - present: docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-result-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-result-ui.xml
  - present: docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-result-ui-hierarchy-status.txt

Notes review guardrails:
- Copy docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-notes.template.txt to docs/test-cases/native-device-evidence/native-pattern-downloaded-webp-notes.txt only after real-device execution, then replace every TODO.
- The canonical notes file must include exactly one Evidence reviewed summary with concrete observations, not placeholder text.
- The canonical notes file must include exactly one Reviewed evidence files section.
- Reviewed evidence files must list every candidate evidence path for this case, including base device evidence, queue artifacts, and the canonical notes file.
- Reviewed evidence files must not list undeclared files, templates, draft reports, or narrative-only references.
- Each -capture-provenance.txt file must record the matching Case, Capture label, Selected adb serial, package, App source fingerprint, captured media path, and non-completion Boundary text.
- Environment or notes must include app package com.anonymous.bead_count and App source fingerprint: 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d (current value from docs/test-cases/manual-native-plan-report.json; verify before readiness/apply).
- Canonical notes must include App source fingerprint files: App.tsx, app.json, package.json, package-lock.json, tsconfig.json, src/lib/files.ts, src/lib/inventory.ts, src/lib/palette.ts, src/lib/patternRecognition.ts, src/lib/storage.ts, src/lib/types.ts (current file list from docs/test-cases/manual-native-plan-report.json; verify before readiness/apply).
- Candidate captureCommands must match the queue commands exactly before running readiness.
- Run MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness before apply; readiness rejects stale screenshots, UI hierarchy XML, videos, gfxinfo, focus files, serial mismatches, invalid capture provenance, and thin notes.

Candidate checks are listed for after real-device evidence is complete. They are blocked now while this case reports `stale_app_source_evidence_needs_recapture`.

Candidate checks:
```bash
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply
```

### 3. native-excel-import

Title: Native inventory Excel import through DocumentPicker
Category: native-inventory-import
Candidate status now: `pending`
Ready for result entry now: `stale_app_source_evidence_needs_recapture`
Next capture: `CASE_ID=native-excel-import CAPTURE_LABEL=before npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/native-excel-import-notes.template.txt`
Canonical notes: `docs/test-cases/native-device-evidence/native-excel-import-notes.txt`
Notes replacement rule: Copy docs/test-cases/native-device-evidence/native-excel-import-notes.template.txt to docs/test-cases/native-device-evidence/native-excel-import-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
Candidate evidence uses canonical notes: yes
Candidate evidence uses notes template: no
Candidate checks now: `blocked_missing_evidence_files`
Candidate checks blocked while case reports: `stale_app_source_evidence_needs_recapture`
Candidate checks blocked reason: Candidate init, readiness, and apply are blocked for native-excel-import until every listed capture artifact exists and docs/test-cases/native-device-evidence/native-excel-import-notes.txt is completed.
Missing evidence recovery: none
Completion blockers covered when passed: `方便使用：常用流程可快捷完成且状态清晰`, `多次测试并保证功能正确性`, `测试所有功能`, `测试所有 UI`, `测试用例尽可能覆盖`
Evidence entries to keep: 35
Queue artifact evidence entries: 28
Capture manifest missing artifacts: 0
Capture manifest invalid artifacts: 4

Required fields to replace in candidate:
- status
- completionBlockersCoveredWhenPassed
- tester
- executedAt
- environment
- evidence
- captureCommands
- requiredEvidenceChecklist
- requiredStepChecklist
- expectedResultChecklist
- requiredOutcomeNotes
- observations

Capture commands:
```bash
CASE_ID=native-excel-import CAPTURE_LABEL=before npm run test:native-case-evidence
CASE_ID=native-excel-import CAPTURE_LABEL=after-main npm run test:native-case-evidence
CASE_ID=native-excel-import CAPTURE_LABEL=filtered-rows npm run test:native-case-evidence
CASE_ID=native-excel-import CAPTURE_LABEL=empty-failure npm run test:native-case-evidence
```

Required evidence:
- E1: Device or simulator platform and OS version
- E2: Screenshot and UI hierarchy before Excel import showing target inventory
- E3: Screenshot and UI hierarchy after main Excel import showing updated inventory
- E4: Screenshot and UI hierarchy showing missing, zero, and fractional rows ignored
- E5: Screenshot and UI hierarchy of empty Excel failure notice and unchanged inventory
- E6: Tester notes on DocumentPicker behavior and responsiveness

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

Outcome notes:
- Record the target inventory before Excel import.
- Record the main Excel import completion notice and the three processed bead colors.
- Confirm F2 +11, B2 +4, and C5 -2 were applied to the active account.
- Record that missing, zero, and fractional Excel rows were ignored.
- Confirm the missing-amount workbook applied only the valid B2 +6 row.
- Record the empty Excel import failure notice and unchanged inventory.
- Record DocumentPicker behavior, busy labels, and responsiveness during Excel imports.

Queue artifact evidence:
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

Capture manifest rows:
- before: ready=false, missing=0/7, invalid=1, command=`CASE_ID=native-excel-import CAPTURE_LABEL=before npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-excel-import-before-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-excel-import-before-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-excel-import-before.png
  - present: docs/test-cases/native-device-evidence/native-excel-import-before-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-excel-import-before-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-excel-import-before-focus.txt
  - present: docs/test-cases/native-device-evidence/native-excel-import-before-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-excel-import-before-ui.xml
  - present: docs/test-cases/native-device-evidence/native-excel-import-before-ui-hierarchy-status.txt
- after-main: ready=false, missing=0/7, invalid=1, command=`CASE_ID=native-excel-import CAPTURE_LABEL=after-main npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-excel-import-after-main-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-excel-import-after-main-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-excel-import-after-main.png
  - present: docs/test-cases/native-device-evidence/native-excel-import-after-main-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-excel-import-after-main-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-excel-import-after-main-focus.txt
  - present: docs/test-cases/native-device-evidence/native-excel-import-after-main-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-excel-import-after-main-ui.xml
  - present: docs/test-cases/native-device-evidence/native-excel-import-after-main-ui-hierarchy-status.txt
- filtered-rows: ready=false, missing=0/7, invalid=1, command=`CASE_ID=native-excel-import CAPTURE_LABEL=filtered-rows npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-excel-import-filtered-rows-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-excel-import-filtered-rows-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-excel-import-filtered-rows.png
  - present: docs/test-cases/native-device-evidence/native-excel-import-filtered-rows-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-excel-import-filtered-rows-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-excel-import-filtered-rows-focus.txt
  - present: docs/test-cases/native-device-evidence/native-excel-import-filtered-rows-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-excel-import-filtered-rows-ui.xml
  - present: docs/test-cases/native-device-evidence/native-excel-import-filtered-rows-ui-hierarchy-status.txt
- empty-failure: ready=false, missing=0/7, invalid=1, command=`CASE_ID=native-excel-import CAPTURE_LABEL=empty-failure npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-excel-import-empty-failure-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-excel-import-empty-failure-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-excel-import-empty-failure.png
  - present: docs/test-cases/native-device-evidence/native-excel-import-empty-failure-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-excel-import-empty-failure-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-excel-import-empty-failure-focus.txt
  - present: docs/test-cases/native-device-evidence/native-excel-import-empty-failure-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-excel-import-empty-failure-ui.xml
  - present: docs/test-cases/native-device-evidence/native-excel-import-empty-failure-ui-hierarchy-status.txt

Notes review guardrails:
- Copy docs/test-cases/native-device-evidence/native-excel-import-notes.template.txt to docs/test-cases/native-device-evidence/native-excel-import-notes.txt only after real-device execution, then replace every TODO.
- The canonical notes file must include exactly one Evidence reviewed summary with concrete observations, not placeholder text.
- The canonical notes file must include exactly one Reviewed evidence files section.
- Reviewed evidence files must list every candidate evidence path for this case, including base device evidence, queue artifacts, and the canonical notes file.
- Reviewed evidence files must not list undeclared files, templates, draft reports, or narrative-only references.
- Each -capture-provenance.txt file must record the matching Case, Capture label, Selected adb serial, package, App source fingerprint, captured media path, and non-completion Boundary text.
- Environment or notes must include app package com.anonymous.bead_count and App source fingerprint: 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d (current value from docs/test-cases/manual-native-plan-report.json; verify before readiness/apply).
- Canonical notes must include App source fingerprint files: App.tsx, app.json, package.json, package-lock.json, tsconfig.json, src/lib/files.ts, src/lib/inventory.ts, src/lib/palette.ts, src/lib/patternRecognition.ts, src/lib/storage.ts, src/lib/types.ts (current file list from docs/test-cases/manual-native-plan-report.json; verify before readiness/apply).
- Candidate captureCommands must match the queue commands exactly before running readiness.
- Run MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness before apply; readiness rejects stale screenshots, UI hierarchy XML, videos, gfxinfo, focus files, serial mismatches, invalid capture provenance, and thin notes.

Candidate checks are listed for after real-device evidence is complete. They are blocked now while this case reports `stale_app_source_evidence_needs_recapture`.

Candidate checks:
```bash
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply
```

### 4. native-backup-import

Title: Native backup ZIP import into another account
Category: native-backup
Candidate status now: `pending`
Ready for result entry now: `stale_app_source_evidence_needs_recapture`
Next capture: `CASE_ID=native-backup-import CAPTURE_LABEL=before npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/native-backup-import-notes.template.txt`
Canonical notes: `docs/test-cases/native-device-evidence/native-backup-import-notes.txt`
Notes replacement rule: Copy docs/test-cases/native-device-evidence/native-backup-import-notes.template.txt to docs/test-cases/native-device-evidence/native-backup-import-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
Candidate evidence uses canonical notes: yes
Candidate evidence uses notes template: no
Candidate checks now: `blocked_missing_evidence_files`
Candidate checks blocked while case reports: `stale_app_source_evidence_needs_recapture`
Candidate checks blocked reason: Candidate init, readiness, and apply are blocked for native-backup-import until every listed capture artifact exists and docs/test-cases/native-device-evidence/native-backup-import-notes.txt is completed.
Missing evidence recovery: none
Completion blockers covered when passed: `方便使用：常用流程可快捷完成且状态清晰`, `支持导入导出账号内容`, `多次测试并保证功能正确性`, `测试所有功能`, `测试所有 UI`, `测试用例尽可能覆盖`
Evidence entries to keep: 70
Queue artifact evidence entries: 63
Capture manifest missing artifacts: 0
Capture manifest invalid artifacts: 9

Required fields to replace in candidate:
- status
- completionBlockersCoveredWhenPassed
- tester
- executedAt
- environment
- evidence
- captureCommands
- requiredEvidenceChecklist
- requiredStepChecklist
- expectedResultChecklist
- requiredOutcomeNotes
- observations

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

Required evidence:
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

Outcome notes:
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

Queue artifact evidence:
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

Capture manifest rows:
- before: ready=false, missing=0/7, invalid=1, command=`CASE_ID=native-backup-import CAPTURE_LABEL=before npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-backup-import-before-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-backup-import-before-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-backup-import-before.png
  - present: docs/test-cases/native-device-evidence/native-backup-import-before-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-before-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-before-focus.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-before-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-before-ui.xml
  - present: docs/test-cases/native-device-evidence/native-backup-import-before-ui-hierarchy-status.txt
- after: ready=false, missing=0/7, invalid=1, command=`CASE_ID=native-backup-import CAPTURE_LABEL=after npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-backup-import-after-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-backup-import-after-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-backup-import-after.png
  - present: docs/test-cases/native-device-evidence/native-backup-import-after-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-after-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-after-focus.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-after-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-after-ui.xml
  - present: docs/test-cases/native-device-evidence/native-backup-import-after-ui-hierarchy-status.txt
- missing-image-warning: ready=false, missing=0/7, invalid=1, command=`CASE_ID=native-backup-import CAPTURE_LABEL=missing-image-warning npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-backup-import-missing-image-warning-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-backup-import-missing-image-warning-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-backup-import-missing-image-warning.png
  - present: docs/test-cases/native-device-evidence/native-backup-import-missing-image-warning-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-missing-image-warning-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-missing-image-warning-focus.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-missing-image-warning-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-missing-image-warning-ui.xml
  - present: docs/test-cases/native-device-evidence/native-backup-import-missing-image-warning-ui-hierarchy-status.txt
- dirty-sanitized: ready=false, missing=0/7, invalid=1, command=`CASE_ID=native-backup-import CAPTURE_LABEL=dirty-sanitized npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-backup-import-dirty-sanitized-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-backup-import-dirty-sanitized-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-backup-import-dirty-sanitized.png
  - present: docs/test-cases/native-device-evidence/native-backup-import-dirty-sanitized-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-dirty-sanitized-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-dirty-sanitized-focus.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-dirty-sanitized-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-dirty-sanitized-ui.xml
  - present: docs/test-cases/native-device-evidence/native-backup-import-dirty-sanitized-ui-hierarchy-status.txt
- invalid-nonzip: ready=false, missing=0/7, invalid=1, command=`CASE_ID=native-backup-import CAPTURE_LABEL=invalid-nonzip npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-backup-import-invalid-nonzip-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-backup-import-invalid-nonzip-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-backup-import-invalid-nonzip.png
  - present: docs/test-cases/native-device-evidence/native-backup-import-invalid-nonzip-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-invalid-nonzip-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-invalid-nonzip-focus.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-invalid-nonzip-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-invalid-nonzip-ui.xml
  - present: docs/test-cases/native-device-evidence/native-backup-import-invalid-nonzip-ui-hierarchy-status.txt
- corrupt-manifest: ready=false, missing=0/7, invalid=1, command=`CASE_ID=native-backup-import CAPTURE_LABEL=corrupt-manifest npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-backup-import-corrupt-manifest-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-backup-import-corrupt-manifest-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-backup-import-corrupt-manifest.png
  - present: docs/test-cases/native-device-evidence/native-backup-import-corrupt-manifest-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-corrupt-manifest-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-corrupt-manifest-focus.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-corrupt-manifest-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-corrupt-manifest-ui.xml
  - present: docs/test-cases/native-device-evidence/native-backup-import-corrupt-manifest-ui-hierarchy-status.txt
- missing-manifest: ready=false, missing=0/7, invalid=1, command=`CASE_ID=native-backup-import CAPTURE_LABEL=missing-manifest npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-backup-import-missing-manifest-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-backup-import-missing-manifest-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-backup-import-missing-manifest.png
  - present: docs/test-cases/native-device-evidence/native-backup-import-missing-manifest-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-missing-manifest-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-missing-manifest-focus.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-missing-manifest-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-missing-manifest-ui.xml
  - present: docs/test-cases/native-device-evidence/native-backup-import-missing-manifest-ui-hierarchy-status.txt
- incompatible-version: ready=false, missing=0/7, invalid=1, command=`CASE_ID=native-backup-import CAPTURE_LABEL=incompatible-version npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-backup-import-incompatible-version-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-backup-import-incompatible-version-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-backup-import-incompatible-version.png
  - present: docs/test-cases/native-device-evidence/native-backup-import-incompatible-version-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-incompatible-version-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-incompatible-version-focus.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-incompatible-version-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-incompatible-version-ui.xml
  - present: docs/test-cases/native-device-evidence/native-backup-import-incompatible-version-ui-hierarchy-status.txt
- incomplete-failure: ready=false, missing=0/7, invalid=1, command=`CASE_ID=native-backup-import CAPTURE_LABEL=incomplete-failure npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-backup-import-incomplete-failure-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-backup-import-incomplete-failure-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-backup-import-incomplete-failure.png
  - present: docs/test-cases/native-device-evidence/native-backup-import-incomplete-failure-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-incomplete-failure-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-incomplete-failure-focus.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-incomplete-failure-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-backup-import-incomplete-failure-ui.xml
  - present: docs/test-cases/native-device-evidence/native-backup-import-incomplete-failure-ui-hierarchy-status.txt

Notes review guardrails:
- Copy docs/test-cases/native-device-evidence/native-backup-import-notes.template.txt to docs/test-cases/native-device-evidence/native-backup-import-notes.txt only after real-device execution, then replace every TODO.
- The canonical notes file must include exactly one Evidence reviewed summary with concrete observations, not placeholder text.
- The canonical notes file must include exactly one Reviewed evidence files section.
- Reviewed evidence files must list every candidate evidence path for this case, including base device evidence, queue artifacts, and the canonical notes file.
- Reviewed evidence files must not list undeclared files, templates, draft reports, or narrative-only references.
- Each -capture-provenance.txt file must record the matching Case, Capture label, Selected adb serial, package, App source fingerprint, captured media path, and non-completion Boundary text.
- Environment or notes must include app package com.anonymous.bead_count and App source fingerprint: 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d (current value from docs/test-cases/manual-native-plan-report.json; verify before readiness/apply).
- Canonical notes must include App source fingerprint files: App.tsx, app.json, package.json, package-lock.json, tsconfig.json, src/lib/files.ts, src/lib/inventory.ts, src/lib/palette.ts, src/lib/patternRecognition.ts, src/lib/storage.ts, src/lib/types.ts (current file list from docs/test-cases/manual-native-plan-report.json; verify before readiness/apply).
- Candidate captureCommands must match the queue commands exactly before running readiness.
- Run MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness before apply; readiness rejects stale screenshots, UI hierarchy XML, videos, gfxinfo, focus files, serial mismatches, invalid capture provenance, and thin notes.

Candidate checks are listed for after real-device evidence is complete. They are blocked now while this case reports `stale_app_source_evidence_needs_recapture`.

Candidate checks:
```bash
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply
```

### 5. native-export-share-sheets

Title: Native inventory, backup, and pattern export share sheets
Category: native-export
Candidate status now: `pending`
Ready for result entry now: `stale_app_source_evidence_needs_recapture`
Next capture: `CASE_ID=native-export-share-sheets CAPTURE_LABEL=inventory-share-sheet npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/native-export-share-sheets-notes.template.txt`
Canonical notes: `docs/test-cases/native-device-evidence/native-export-share-sheets-notes.txt`
Notes replacement rule: Copy docs/test-cases/native-device-evidence/native-export-share-sheets-notes.template.txt to docs/test-cases/native-device-evidence/native-export-share-sheets-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
Candidate evidence uses canonical notes: yes
Candidate evidence uses notes template: no
Candidate checks now: `blocked_missing_evidence_files`
Candidate checks blocked while case reports: `stale_app_source_evidence_needs_recapture`
Candidate checks blocked reason: Candidate init, readiness, and apply are blocked for native-export-share-sheets until every listed capture artifact exists and docs/test-cases/native-device-evidence/native-export-share-sheets-notes.txt is completed.
Missing evidence recovery: none
Completion blockers covered when passed: `方便使用：常用流程可快捷完成且状态清晰`, `支持导入导出账号内容`, `多次测试并保证功能正确性`, `测试所有功能`, `测试所有 UI`, `测试用例尽可能覆盖`
Evidence entries to keep: 35
Queue artifact evidence entries: 28
Capture manifest missing artifacts: 0
Capture manifest invalid artifacts: 4

Required fields to replace in candidate:
- status
- completionBlockersCoveredWhenPassed
- tester
- executedAt
- environment
- evidence
- captureCommands
- requiredEvidenceChecklist
- requiredStepChecklist
- expectedResultChecklist
- requiredOutcomeNotes
- observations

Capture commands:
```bash
CASE_ID=native-export-share-sheets CAPTURE_LABEL=inventory-share-sheet npm run test:native-case-evidence
CASE_ID=native-export-share-sheets CAPTURE_LABEL=backup-share-sheet npm run test:native-case-evidence
CASE_ID=native-export-share-sheets CAPTURE_LABEL=pattern-share-sheet npm run test:native-case-evidence
CASE_ID=native-export-share-sheets CAPTURE_LABEL=completion npm run test:native-case-evidence
```

Required evidence:
- E1: Device or simulator platform and OS version
- E2: Screenshot and UI hierarchy of inventory export native share sheet
- E3: Screenshot and UI hierarchy of backup export native share sheet
- E4: Screenshot and UI hierarchy of pattern export native share sheet
- E5: Screenshot and UI hierarchy of app completion notice after export
- E6: Notes listing all three export actions and return behavior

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

Outcome notes:
- List inventory export, backup export, and pattern export outcomes.
- Confirm the inventory export native share sheet opened and returned to the app.
- Confirm the backup export native share sheet opened and returned to the app.
- Confirm the pattern export native share sheet opened and returned to the app.
- Record the app completion notice after returning from export.

Queue artifact evidence:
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

Capture manifest rows:
- inventory-share-sheet: ready=false, missing=0/7, invalid=1, command=`CASE_ID=native-export-share-sheets CAPTURE_LABEL=inventory-share-sheet npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-export-share-sheets-inventory-share-sheet-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-export-share-sheets-inventory-share-sheet-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-export-share-sheets-inventory-share-sheet.png
  - present: docs/test-cases/native-device-evidence/native-export-share-sheets-inventory-share-sheet-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-export-share-sheets-inventory-share-sheet-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-export-share-sheets-inventory-share-sheet-focus.txt
  - present: docs/test-cases/native-device-evidence/native-export-share-sheets-inventory-share-sheet-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-export-share-sheets-inventory-share-sheet-ui.xml
  - present: docs/test-cases/native-device-evidence/native-export-share-sheets-inventory-share-sheet-ui-hierarchy-status.txt
- backup-share-sheet: ready=false, missing=0/7, invalid=1, command=`CASE_ID=native-export-share-sheets CAPTURE_LABEL=backup-share-sheet npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-export-share-sheets-backup-share-sheet-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-export-share-sheets-backup-share-sheet-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-export-share-sheets-backup-share-sheet.png
  - present: docs/test-cases/native-device-evidence/native-export-share-sheets-backup-share-sheet-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-export-share-sheets-backup-share-sheet-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-export-share-sheets-backup-share-sheet-focus.txt
  - present: docs/test-cases/native-device-evidence/native-export-share-sheets-backup-share-sheet-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-export-share-sheets-backup-share-sheet-ui.xml
  - present: docs/test-cases/native-device-evidence/native-export-share-sheets-backup-share-sheet-ui-hierarchy-status.txt
- pattern-share-sheet: ready=false, missing=0/7, invalid=1, command=`CASE_ID=native-export-share-sheets CAPTURE_LABEL=pattern-share-sheet npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-export-share-sheets-pattern-share-sheet-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-export-share-sheets-pattern-share-sheet-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-export-share-sheets-pattern-share-sheet.png
  - present: docs/test-cases/native-device-evidence/native-export-share-sheets-pattern-share-sheet-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-export-share-sheets-pattern-share-sheet-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-export-share-sheets-pattern-share-sheet-focus.txt
  - present: docs/test-cases/native-device-evidence/native-export-share-sheets-pattern-share-sheet-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-export-share-sheets-pattern-share-sheet-ui.xml
  - present: docs/test-cases/native-device-evidence/native-export-share-sheets-pattern-share-sheet-ui-hierarchy-status.txt
- completion: ready=false, missing=0/7, invalid=1, command=`CASE_ID=native-export-share-sheets CAPTURE_LABEL=completion npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-export-share-sheets-completion-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-export-share-sheets-completion-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-export-share-sheets-completion.png
  - present: docs/test-cases/native-device-evidence/native-export-share-sheets-completion-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-export-share-sheets-completion-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-export-share-sheets-completion-focus.txt
  - present: docs/test-cases/native-device-evidence/native-export-share-sheets-completion-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-export-share-sheets-completion-ui.xml
  - present: docs/test-cases/native-device-evidence/native-export-share-sheets-completion-ui-hierarchy-status.txt

Notes review guardrails:
- Copy docs/test-cases/native-device-evidence/native-export-share-sheets-notes.template.txt to docs/test-cases/native-device-evidence/native-export-share-sheets-notes.txt only after real-device execution, then replace every TODO.
- The canonical notes file must include exactly one Evidence reviewed summary with concrete observations, not placeholder text.
- The canonical notes file must include exactly one Reviewed evidence files section.
- Reviewed evidence files must list every candidate evidence path for this case, including base device evidence, queue artifacts, and the canonical notes file.
- Reviewed evidence files must not list undeclared files, templates, draft reports, or narrative-only references.
- Each -capture-provenance.txt file must record the matching Case, Capture label, Selected adb serial, package, App source fingerprint, captured media path, and non-completion Boundary text.
- Environment or notes must include app package com.anonymous.bead_count and App source fingerprint: 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d (current value from docs/test-cases/manual-native-plan-report.json; verify before readiness/apply).
- Canonical notes must include App source fingerprint files: App.tsx, app.json, package.json, package-lock.json, tsconfig.json, src/lib/files.ts, src/lib/inventory.ts, src/lib/palette.ts, src/lib/patternRecognition.ts, src/lib/storage.ts, src/lib/types.ts (current file list from docs/test-cases/manual-native-plan-report.json; verify before readiness/apply).
- Candidate captureCommands must match the queue commands exactly before running readiness.
- Run MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness before apply; readiness rejects stale screenshots, UI hierarchy XML, videos, gfxinfo, focus files, serial mismatches, invalid capture provenance, and thin notes.

Candidate checks are listed for after real-device evidence is complete. They are blocked now while this case reports `stale_app_source_evidence_needs_recapture`.

Candidate checks:
```bash
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply
```

### 6. native-runtime-responsiveness

Title: Native long-action responsiveness
Category: native-responsiveness
Candidate status now: `pending`
Ready for result entry now: `stale_app_source_evidence_needs_recapture`
Next capture: `CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=recognition npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.template.txt`
Canonical notes: `docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.txt`
Notes replacement rule: Copy docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.template.txt to docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
Candidate evidence uses canonical notes: yes
Candidate evidence uses notes template: no
Candidate checks now: `blocked_missing_evidence_files`
Candidate checks blocked while case reports: `stale_app_source_evidence_needs_recapture`
Candidate checks blocked reason: Candidate init, readiness, and apply are blocked for native-runtime-responsiveness until every listed capture artifact exists and docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.txt is completed.
Missing evidence recovery: none
Completion blockers covered when passed: `方便使用：常用流程可快捷完成且状态清晰`, `使用功能按钮时不能无提示卡住，长操作完成时提示`, `多次测试并保证功能正确性`, `测试所有功能`, `测试所有 UI`, `测试用例尽可能覆盖`
Evidence entries to keep: 31
Queue artifact evidence entries: 24
Capture manifest missing artifacts: 0
Capture manifest invalid artifacts: 3

Required fields to replace in candidate:
- status
- completionBlockersCoveredWhenPassed
- tester
- executedAt
- environment
- evidence
- captureCommands
- requiredEvidenceChecklist
- requiredStepChecklist
- expectedResultChecklist
- requiredOutcomeNotes
- observations

Capture commands:
```bash
CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=recognition npm run test:native-case-evidence
CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=backup-import npm run test:native-case-evidence
CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=backup-export CAPTURE_VIDEO=1 npm run test:native-case-evidence
```

Required evidence:
- E1: Device or simulator platform and OS version
- E2: Screenshot or video and UI hierarchy of recognition responsiveness busy state
- E3: Gfxinfo artifact captured during recognition responsiveness
- E4: Screenshot or video and UI hierarchy of backup import responsiveness busy state
- E5: Gfxinfo artifact captured during backup import responsiveness
- E6: Video and UI hierarchy of backup export responsiveness busy state
- E7: Screenrecord status and gfxinfo artifact captured during backup export responsiveness
- E8: Notes for recognition, backup import, and backup export observed delay or duration, disabled conflicting buttons, and completion or failure feedback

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

Outcome notes:
- Record recognition, backup import, and backup export responsiveness.
- Mention visible busy state and disabled conflicting buttons.
- Record completion or failure feedback and observed delay or duration.

Queue artifact evidence:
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

Capture manifest rows:
- recognition: ready=false, missing=0/8, invalid=1, command=`CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=recognition npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-runtime-responsiveness-recognition-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-runtime-responsiveness-recognition-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-runtime-responsiveness-recognition.png
  - present: docs/test-cases/native-device-evidence/native-runtime-responsiveness-recognition-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-runtime-responsiveness-recognition-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-runtime-responsiveness-recognition-focus.txt
  - present: docs/test-cases/native-device-evidence/native-runtime-responsiveness-recognition-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-runtime-responsiveness-recognition-ui.xml
  - present: docs/test-cases/native-device-evidence/native-runtime-responsiveness-recognition-ui-hierarchy-status.txt
  - present: docs/test-cases/native-device-evidence/native-runtime-responsiveness-recognition-gfxinfo.txt
- backup-import: ready=false, missing=0/8, invalid=1, command=`CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=backup-import npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-import-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-import-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-import.png
  - present: docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-import-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-import-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-import-focus.txt
  - present: docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-import-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-import-ui.xml
  - present: docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-import-ui-hierarchy-status.txt
  - present: docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-import-gfxinfo.txt
- backup-export: ready=false, missing=0/8, invalid=1, command=`CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=backup-export CAPTURE_VIDEO=1 npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-export-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-export-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-export.mp4
  - present: docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-export-screenrecord-status.txt
  - present: docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-export-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-export-focus.txt
  - present: docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-export-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-export-ui.xml
  - present: docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-export-ui-hierarchy-status.txt
  - present: docs/test-cases/native-device-evidence/native-runtime-responsiveness-backup-export-gfxinfo.txt

Notes review guardrails:
- Copy docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.template.txt to docs/test-cases/native-device-evidence/native-runtime-responsiveness-notes.txt only after real-device execution, then replace every TODO.
- The canonical notes file must include exactly one Evidence reviewed summary with concrete observations, not placeholder text.
- The canonical notes file must include exactly one Reviewed evidence files section.
- Reviewed evidence files must list every candidate evidence path for this case, including base device evidence, queue artifacts, and the canonical notes file.
- Reviewed evidence files must not list undeclared files, templates, draft reports, or narrative-only references.
- Each -capture-provenance.txt file must record the matching Case, Capture label, Selected adb serial, package, App source fingerprint, captured media path, and non-completion Boundary text.
- Environment or notes must include app package com.anonymous.bead_count and App source fingerprint: 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d (current value from docs/test-cases/manual-native-plan-report.json; verify before readiness/apply).
- Canonical notes must include App source fingerprint files: App.tsx, app.json, package.json, package-lock.json, tsconfig.json, src/lib/files.ts, src/lib/inventory.ts, src/lib/palette.ts, src/lib/patternRecognition.ts, src/lib/storage.ts, src/lib/types.ts (current file list from docs/test-cases/manual-native-plan-report.json; verify before readiness/apply).
- Candidate captureCommands must match the queue commands exactly before running readiness.
- Run MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness before apply; readiness rejects stale screenshots, UI hierarchy XML, videos, gfxinfo, focus files, serial mismatches, invalid capture provenance, and thin notes.

Candidate checks are listed for after real-device evidence is complete. They are blocked now while this case reports `stale_app_source_evidence_needs_recapture`.

Candidate checks:
```bash
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply
```

### 7. native-zoom-gesture

Title: Native full-screen pattern image pinch zoom and drag
Category: native-gesture
Candidate status now: `pending`
Ready for result entry now: `missing_evidence_files`
Next capture: `CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-open npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/native-zoom-gesture-notes.template.txt`
Canonical notes: `docs/test-cases/native-device-evidence/native-zoom-gesture-notes.txt`
Notes replacement rule: Copy docs/test-cases/native-device-evidence/native-zoom-gesture-notes.template.txt to docs/test-cases/native-device-evidence/native-zoom-gesture-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
Candidate evidence uses canonical notes: yes
Candidate evidence uses notes template: no
Candidate checks now: `blocked_missing_evidence_files`
Candidate checks blocked while case reports: `missing_evidence_files`
Candidate checks blocked reason: Candidate init, readiness, and apply are blocked for native-zoom-gesture until every listed capture artifact exists and docs/test-cases/native-device-evidence/native-zoom-gesture-notes.txt is completed.
Missing evidence recovery:
- docs/test-cases/native-device-evidence/native-zoom-gesture-notes.txt: Do not pre-create docs/test-cases/native-device-evidence/native-zoom-gesture-notes.txt. After the native case runs on a real device or stable simulator, copy docs/test-cases/native-device-evidence/native-zoom-gesture-notes.template.txt to docs/test-cases/native-device-evidence/native-zoom-gesture-notes.txt, replace every TODO with observed results, and list only the canonical notes file in completed-candidate evidence.
Completion blockers covered when passed: `方便使用：常用流程可快捷完成且状态清晰`, `UI 符合现代审美且可读`, `多次测试并保证功能正确性`, `测试所有功能`, `测试所有 UI`, `测试用例尽可能覆盖`
Evidence entries to keep: 35
Queue artifact evidence entries: 28
Capture manifest missing artifacts: 0
Capture manifest invalid artifacts: 4

Required fields to replace in candidate:
- status
- completionBlockersCoveredWhenPassed
- tester
- executedAt
- environment
- evidence
- captureCommands
- requiredEvidenceChecklist
- requiredStepChecklist
- expectedResultChecklist
- requiredOutcomeNotes
- observations

Capture commands:
```bash
CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-open npm run test:native-case-evidence
CASE_ID=native-zoom-gesture CAPTURE_LABEL=pinch-zoomed npm run test:native-case-evidence
CASE_ID=native-zoom-gesture CAPTURE_LABEL=dragged-zoomed npm run test:native-case-evidence
CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-closed npm run test:native-case-evidence
```

Required evidence:
- E1: Device or simulator platform and OS version
- E2: Screenshot and UI hierarchy of full-screen viewer opened
- E3: Screenshot and UI hierarchy after pinch zoom changes image scale
- E4: Screenshot and UI hierarchy after dragging while zoomed
- E5: Screenshot and UI hierarchy after closing the viewer
- E6: Tester notes confirming pinch, drag, close-control behavior, and clipping or overlap observations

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

Outcome notes:
- Confirm pinch zoom changed image scale.
- Confirm drag worked while zoomed.
- Confirm the close control remained usable.
- Record any native viewer clipping or overlap.

Queue artifact evidence:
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

Capture manifest rows:
- viewer-open: ready=false, missing=0/7, invalid=1, command=`CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-open npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-open-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-open-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-open.png
  - present: docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-open-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-open-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-open-focus.txt
  - present: docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-open-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-open-ui.xml
  - present: docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-open-ui-hierarchy-status.txt
- pinch-zoomed: ready=false, missing=0/7, invalid=1, command=`CASE_ID=native-zoom-gesture CAPTURE_LABEL=pinch-zoomed npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-zoom-gesture-pinch-zoomed-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-zoom-gesture-pinch-zoomed-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-zoom-gesture-pinch-zoomed.png
  - present: docs/test-cases/native-device-evidence/native-zoom-gesture-pinch-zoomed-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-zoom-gesture-pinch-zoomed-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-zoom-gesture-pinch-zoomed-focus.txt
  - present: docs/test-cases/native-device-evidence/native-zoom-gesture-pinch-zoomed-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-zoom-gesture-pinch-zoomed-ui.xml
  - present: docs/test-cases/native-device-evidence/native-zoom-gesture-pinch-zoomed-ui-hierarchy-status.txt
- dragged-zoomed: ready=false, missing=0/7, invalid=1, command=`CASE_ID=native-zoom-gesture CAPTURE_LABEL=dragged-zoomed npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-zoom-gesture-dragged-zoomed-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-zoom-gesture-dragged-zoomed-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-zoom-gesture-dragged-zoomed.png
  - present: docs/test-cases/native-device-evidence/native-zoom-gesture-dragged-zoomed-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-zoom-gesture-dragged-zoomed-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-zoom-gesture-dragged-zoomed-focus.txt
  - present: docs/test-cases/native-device-evidence/native-zoom-gesture-dragged-zoomed-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-zoom-gesture-dragged-zoomed-ui.xml
  - present: docs/test-cases/native-device-evidence/native-zoom-gesture-dragged-zoomed-ui-hierarchy-status.txt
- viewer-closed: ready=false, missing=0/7, invalid=1, command=`CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-closed npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-closed-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-closed-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-closed.png
  - present: docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-closed-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-closed-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-closed-focus.txt
  - present: docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-closed-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-closed-ui.xml
  - present: docs/test-cases/native-device-evidence/native-zoom-gesture-viewer-closed-ui-hierarchy-status.txt

Notes review guardrails:
- Copy docs/test-cases/native-device-evidence/native-zoom-gesture-notes.template.txt to docs/test-cases/native-device-evidence/native-zoom-gesture-notes.txt only after real-device execution, then replace every TODO.
- The canonical notes file must include exactly one Evidence reviewed summary with concrete observations, not placeholder text.
- The canonical notes file must include exactly one Reviewed evidence files section.
- Reviewed evidence files must list every candidate evidence path for this case, including base device evidence, queue artifacts, and the canonical notes file.
- Reviewed evidence files must not list undeclared files, templates, draft reports, or narrative-only references.
- Each -capture-provenance.txt file must record the matching Case, Capture label, Selected adb serial, package, App source fingerprint, captured media path, and non-completion Boundary text.
- Environment or notes must include app package com.anonymous.bead_count and App source fingerprint: 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d (current value from docs/test-cases/manual-native-plan-report.json; verify before readiness/apply).
- Canonical notes must include App source fingerprint files: App.tsx, app.json, package.json, package-lock.json, tsconfig.json, src/lib/files.ts, src/lib/inventory.ts, src/lib/palette.ts, src/lib/patternRecognition.ts, src/lib/storage.ts, src/lib/types.ts (current file list from docs/test-cases/manual-native-plan-report.json; verify before readiness/apply).
- Candidate captureCommands must match the queue commands exactly before running readiness.
- Run MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness before apply; readiness rejects stale screenshots, UI hierarchy XML, videos, gfxinfo, focus files, serial mismatches, invalid capture provenance, and thin notes.

Candidate checks are listed for after real-device evidence is complete. They are blocked now while this case reports `missing_evidence_files`.

Candidate checks:
```bash
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply
```

### 8. human-visual-review

Title: Human review of saved Web screenshots and native screens
Category: manual-visual-review
Candidate status now: `pending`
Ready for result entry now: `stale_app_source_evidence_needs_recapture`
Next capture: `CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-inventory npm run test:native-case-evidence`
Notes template: `docs/test-cases/native-device-evidence/human-visual-review-notes.template.txt`
Canonical notes: `docs/test-cases/native-device-evidence/human-visual-review-notes.txt`
Notes replacement rule: Copy docs/test-cases/native-device-evidence/human-visual-review-notes.template.txt to docs/test-cases/native-device-evidence/human-visual-review-notes.txt after real-device execution, replace every TODO with observations, and list only the canonical notes file in candidate evidence.
Candidate evidence uses canonical notes: yes
Candidate evidence uses notes template: no
Candidate checks now: `blocked_missing_evidence_files`
Candidate checks blocked while case reports: `stale_app_source_evidence_needs_recapture`
Candidate checks blocked reason: Candidate init, readiness, and apply are blocked for human-visual-review until every listed capture artifact exists and docs/test-cases/native-device-evidence/human-visual-review-notes.txt is completed.
Missing evidence recovery: none
Completion blockers covered when passed: `方便使用：常用流程可快捷完成且状态清晰`, `UI 符合现代审美且可读`, `多次测试并保证功能正确性`, `测试所有功能`, `测试所有 UI`, `测试用例尽可能覆盖`
Evidence entries to keep: 30
Queue artifact evidence entries: 21
Capture manifest missing artifacts: 0
Capture manifest invalid artifacts: 3

Required fields to replace in candidate:
- status
- completionBlockersCoveredWhenPassed
- tester
- executedAt
- environment
- evidence
- captureCommands
- requiredEvidenceChecklist
- requiredStepChecklist
- expectedResultChecklist
- requiredOutcomeNotes
- observations

Capture commands:
```bash
CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-inventory npm run test:native-case-evidence
CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-pattern-detail npm run test:native-case-evidence
CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-account-export npm run test:native-case-evidence
```

Required evidence:
- E1: Reviewer name
- E2: Review date
- E3: List of screenshot groups reviewed
- E4: Saved Web visual review reports
- E5: Native inventory screen screenshot or video and UI hierarchy
- E6: Native pattern detail screen screenshot or video and UI hierarchy
- E7: Native account/export screen screenshot or video and UI hierarchy
- E8: Notes for pass or each visual issue, including clipping, overlap, hidden controls, and long-action state clarity

Execution steps:
- S1: Open saved desktop and mobile screenshots under docs/test-cases/ui.
- S2: Inspect native screens used in the cases above.
- S3: Check for modern visual polish, readable hierarchy, obvious controls, and no incoherent overlap.
- S4: Record any UI issues that automation would not catch.

Expected results:
- R1: Saved Web screenshots look polished and readable.
- R2: Native screens remain readable on the tested device or simulator.
- R3: No material text clipping, overlap, hidden controls, or confusing long-action state is observed.

Outcome notes:
- Record reviewer identity and review date.
- List saved Web screenshots and native inventory, pattern detail, and account/export screens reviewed.
- State the pass/fail visual criteria, including clipping, overlap, hidden controls, and long-action state clarity.

Queue artifact evidence:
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

Capture manifest rows:
- native-visual-review-inventory: ready=false, missing=0/7, invalid=1, command=`CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-inventory npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-visual-review-inventory-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-visual-review-inventory-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-visual-review-inventory.png
  - present: docs/test-cases/native-device-evidence/native-visual-review-inventory-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-visual-review-inventory-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-visual-review-inventory-focus.txt
  - present: docs/test-cases/native-device-evidence/native-visual-review-inventory-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-visual-review-inventory-ui.xml
  - present: docs/test-cases/native-device-evidence/native-visual-review-inventory-ui-hierarchy-status.txt
- native-visual-review-pattern-detail: ready=false, missing=0/7, invalid=1, command=`CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-pattern-detail npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-visual-review-pattern-detail-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-visual-review-pattern-detail-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-visual-review-pattern-detail.png
  - present: docs/test-cases/native-device-evidence/native-visual-review-pattern-detail-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-visual-review-pattern-detail-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-visual-review-pattern-detail-focus.txt
  - present: docs/test-cases/native-device-evidence/native-visual-review-pattern-detail-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-visual-review-pattern-detail-ui.xml
  - present: docs/test-cases/native-device-evidence/native-visual-review-pattern-detail-ui-hierarchy-status.txt
- native-visual-review-account-export: ready=false, missing=0/7, invalid=1, command=`CASE_ID=human-visual-review CAPTURE_LABEL=native-visual-review-account-export npm run test:native-case-evidence`
  - invalid: docs/test-cases/native-device-evidence/native-visual-review-account-export-capture-provenance.txt
  - invalid reason: docs/test-cases/native-device-evidence/native-visual-review-account-export-capture-provenance.txt: capture provenance must include current App source fingerprint 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d
  - present: docs/test-cases/native-device-evidence/native-visual-review-account-export.png
  - present: docs/test-cases/native-device-evidence/native-visual-review-account-export-screenshot-status.txt
  - present: docs/test-cases/native-device-evidence/native-visual-review-account-export-capture-provenance.txt
  - present: docs/test-cases/native-device-evidence/native-visual-review-account-export-focus.txt
  - present: docs/test-cases/native-device-evidence/native-visual-review-account-export-activity-top.txt
  - present: docs/test-cases/native-device-evidence/native-visual-review-account-export-ui.xml
  - present: docs/test-cases/native-device-evidence/native-visual-review-account-export-ui-hierarchy-status.txt

Notes review guardrails:
- Copy docs/test-cases/native-device-evidence/human-visual-review-notes.template.txt to docs/test-cases/native-device-evidence/human-visual-review-notes.txt only after real-device execution, then replace every TODO.
- The canonical notes file must include exactly one Evidence reviewed summary with concrete observations, not placeholder text.
- The canonical notes file must include exactly one Reviewed evidence files section.
- Reviewed evidence files must list every candidate evidence path for this case, including base device evidence, queue artifacts, and the canonical notes file.
- Reviewed evidence files must not list undeclared files, templates, draft reports, or narrative-only references.
- Each -capture-provenance.txt file must record the matching Case, Capture label, Selected adb serial, package, App source fingerprint, captured media path, and non-completion Boundary text.
- Environment or notes must include app package com.anonymous.bead_count and App source fingerprint: 8495493a57397506d58d6f801af92a686e46f0cf731bb2648b212c457cbe716d (current value from docs/test-cases/manual-native-plan-report.json; verify before readiness/apply).
- Canonical notes must include App source fingerprint files: App.tsx, app.json, package.json, package-lock.json, tsconfig.json, src/lib/files.ts, src/lib/inventory.ts, src/lib/palette.ts, src/lib/patternRecognition.ts, src/lib/storage.ts, src/lib/types.ts (current file list from docs/test-cases/manual-native-plan-report.json; verify before readiness/apply).
- Candidate captureCommands must match the queue commands exactly before running readiness.
- Run MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness before apply; readiness rejects stale screenshots, UI hierarchy XML, videos, gfxinfo, focus files, serial mismatches, invalid capture provenance, and thin notes.

Candidate checks are listed for after real-device evidence is complete. They are blocked now while this case reports `stale_app_source_evidence_needs_recapture`.

Candidate checks:
```bash
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness
MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply
```

Completion remains blocked until every case is executed on a real connected native device or stable simulator, every TODO is replaced with observed evidence, readiness accepts the completed candidate, apply writes the live result file, and `npm run test:completion-audit` reaches zero blockers.

