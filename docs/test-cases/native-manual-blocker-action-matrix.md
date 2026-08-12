# Native Manual Blocker Action Matrix

Generated: 2026-08-12T23:21:54.208Z

This file is generated from `docs/test-cases/completion-audit-report.json` and is not completion evidence.

- Completion achieved: false
- Blocker rows: 9/9
- Case references: 47/47 blocked
- Unique native cases: 8
- Unique first capture commands: 8
- Finalization commands: 7
- First finalization command: `npm run test:native-target-signal`
- Last finalization command: `npm run test:completion-audit`

## Finalization Commands

  - `npm run test:native-target-signal`
  - `npm run test:native-manual-session-preflight`
  - `RUN_NATIVE_CAPTURE_COMMANDS=1 RUN_NATIVE_CAPTURE_CONFIRM_EACH=1 bash docs/test-cases/native-manual-capture-commands.sh`
  - `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`
  - `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
  - `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`
  - `npm run test:completion-audit`

## Blocker Rows

- 方便使用：常用流程可快捷完成且状态清晰
  - Status: partial
  - Cases blocked: 8/8
  - First blocked case: native-pattern-generated-grid
  - First capture: `CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence`
  - Candidate readiness: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
  - Candidate apply: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`
  - Native cases: native-pattern-generated-grid, native-pattern-downloaded-webp, native-excel-import, native-backup-import, native-export-share-sheets, native-runtime-responsiveness, native-zoom-gesture, human-visual-review
  - Blocked until: native target signal, session preflight, real capture evidence, completed candidate readiness, candidate apply, and zero-blocker completion audit all pass
- 导入拼豆图纸并自动识别数量
  - Status: partial
  - Cases blocked: 2/2
  - First blocked case: native-pattern-generated-grid
  - First capture: `CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence`
  - Candidate readiness: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
  - Candidate apply: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`
  - Native cases: native-pattern-generated-grid, native-pattern-downloaded-webp
  - Blocked until: native target signal, session preflight, real capture evidence, completed candidate readiness, candidate apply, and zero-blocker completion audit all pass
- 支持导入导出账号内容
  - Status: partial
  - Cases blocked: 2/2
  - First blocked case: native-backup-import
  - First capture: `CASE_ID=native-backup-import CAPTURE_LABEL=before npm run test:native-case-evidence`
  - Candidate readiness: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
  - Candidate apply: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`
  - Native cases: native-backup-import, native-export-share-sheets
  - Blocked until: native target signal, session preflight, real capture evidence, completed candidate readiness, candidate apply, and zero-blocker completion audit all pass
- 使用功能按钮时不能无提示卡住，长操作完成时提示
  - Status: partial
  - Cases blocked: 1/1
  - First blocked case: native-runtime-responsiveness
  - First capture: `CASE_ID=native-runtime-responsiveness CAPTURE_LABEL=recognition npm run test:native-case-evidence`
  - Candidate readiness: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
  - Candidate apply: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`
  - Native cases: native-runtime-responsiveness
  - Blocked until: native target signal, session preflight, real capture evidence, completed candidate readiness, candidate apply, and zero-blocker completion audit all pass
- UI 符合现代审美且可读
  - Status: partial
  - Cases blocked: 2/2
  - First blocked case: native-zoom-gesture
  - First capture: `CASE_ID=native-zoom-gesture CAPTURE_LABEL=viewer-open npm run test:native-case-evidence`
  - Candidate readiness: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
  - Candidate apply: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`
  - Native cases: native-zoom-gesture, human-visual-review
  - Blocked until: native target signal, session preflight, real capture evidence, completed candidate readiness, candidate apply, and zero-blocker completion audit all pass
- 多次测试并保证功能正确性
  - Status: partial
  - Cases blocked: 8/8
  - First blocked case: native-pattern-generated-grid
  - First capture: `CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence`
  - Candidate readiness: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
  - Candidate apply: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`
  - Native cases: native-pattern-generated-grid, native-pattern-downloaded-webp, native-excel-import, native-backup-import, native-export-share-sheets, native-runtime-responsiveness, native-zoom-gesture, human-visual-review
  - Blocked until: native target signal, session preflight, real capture evidence, completed candidate readiness, candidate apply, and zero-blocker completion audit all pass
- 测试所有功能
  - Status: partial
  - Cases blocked: 8/8
  - First blocked case: native-pattern-generated-grid
  - First capture: `CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence`
  - Candidate readiness: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
  - Candidate apply: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`
  - Native cases: native-pattern-generated-grid, native-pattern-downloaded-webp, native-excel-import, native-backup-import, native-export-share-sheets, native-runtime-responsiveness, native-zoom-gesture, human-visual-review
  - Blocked until: native target signal, session preflight, real capture evidence, completed candidate readiness, candidate apply, and zero-blocker completion audit all pass
- 测试所有 UI
  - Status: partial
  - Cases blocked: 8/8
  - First blocked case: native-pattern-generated-grid
  - First capture: `CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence`
  - Candidate readiness: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
  - Candidate apply: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`
  - Native cases: native-pattern-generated-grid, native-pattern-downloaded-webp, native-excel-import, native-backup-import, native-export-share-sheets, native-runtime-responsiveness, native-zoom-gesture, human-visual-review
  - Blocked until: native target signal, session preflight, real capture evidence, completed candidate readiness, candidate apply, and zero-blocker completion audit all pass
- 测试用例尽可能覆盖
  - Status: partial
  - Cases blocked: 8/8
  - First blocked case: native-pattern-generated-grid
  - First capture: `CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence`
  - Candidate readiness: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`
  - Candidate apply: `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`
  - Native cases: native-pattern-generated-grid, native-pattern-downloaded-webp, native-excel-import, native-backup-import, native-export-share-sheets, native-runtime-responsiveness, native-zoom-gesture, human-visual-review
  - Blocked until: native target signal, session preflight, real capture evidence, completed candidate readiness, candidate apply, and zero-blocker completion audit all pass

## Completion Boundary

- Completion evidence: false
- Reason: This standalone matrix only extracts command guidance from the completion audit. It does not execute native/manual workflows or replace real device evidence.
