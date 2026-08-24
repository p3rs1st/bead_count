# Bead Count Verification

Updated: 2026-08-18

## Objective Checklist

| Requirement | Current evidence | Status |
| --- | --- | --- |
| View inventory count | `App.tsx` renders inventory grid and total count; `scripts/verify-core.ts` verifies inventory delta results. | Covered by code + core test |
| Single-color add/delete inventory | Core test checks add/decrement/lower bound and natural MARD sorting for inventory, suggestions, low-stock replenishment rows, and pattern shortages; `tests/web-ui.spec.ts` fills MARD-only, COCO-only, negative single-color edits, and Excel-imported positive/negative deltas. | Covered by core + web UI test |
| Batch add/delete inventory | `tests/web-ui.spec.ts` fills two batch rows and imports an Excel delta workbook, then verifies the inventory summary changes. | Covered by web UI test |
| Query a specific color | `tests/web-ui.spec.ts` verifies MARD query in the smoke test and COCO query in the direct-actions test. | Covered by web UI test |
| Convenient common workflows | `tests/web-ui.spec.ts` verifies query-to-edit handoff, query-to-replenishment batch fill, low-stock replenishment from the inventory panel, data overview, and active account card, MARD/COCO paired suggestions, batch palette fill/reset, account summaries, inline account rename labels, delete impact summaries, and visible busy/completion feedback; `scripts/verify-interactive-accessibility.ts` verifies interactive controls expose stable labels, roles, input states, and progress semantics. Native picker, share-sheet, gesture, and runtime usability still need device or simulator observation before app-level convenience is fully verified. | Covered by web UI + interaction/accessibility tests; native/manual usability pending |
| Import pattern image | `App.tsx` uses native `ImagePicker` on device and a browser file picker on Web; `tests/web-ui.spec.ts` imports the generated legend JPEG plus two downloaded Pixelbeads WebP fixtures and verifies recognition result/details. | Covered by web UI test; native picker device test pending |
| Recognize marked legend before grid colors | `scripts/verify-core.ts` generates two-color, extended-prefix, and five-color legend fixtures plus a conflicting grid fixture; `core-report.json` verifies `legend-usage` wins for supported single-letter MARD prefixes plus the palette-backed ZG series. | Covered by core test |
| Grid RGB/color matching fallback | `scripts/verify-core.ts` generates a 10x10 JPEG grid, a non-29px rectangular-cell grid, and a single-color grid; it verifies `grid-color-count` returns all detected cell counts, including one-cell rare colors. | Covered by core test |
| Show recognition method and inspect image | `tests/web-ui.spec.ts` opens pattern detail, verifies the legend-priority recognition note, and opens the full-screen image viewer from a generated pattern fixture. | Covered by web UI test |
| Check whether inventory is sufficient for a pattern | `scripts/verify-core.ts` verifies per-color pattern shortage calculation and natural shortage sorting; `tests/web-ui.spec.ts` verifies pattern readiness filters, list-level stock readiness, first missing color, total missing bead count, detail current-stock/shortage rows, detail-to-batch shortage fill, shortage copy to batch input, forced deduct clamping, and rollback of actual deducted inventory. | Covered by core + web UI test |
| Deduct, force deduct, rollback, and delete patterns | `tests/web-ui.spec.ts` opens the in-app pattern action panel, verifies shortage details, deducts a fully stocked pattern, rolls it back, force deducts a shortage pattern to zero, and confirms deletion. | Covered by web UI test |
| Switch accounts | `tests/web-ui.spec.ts` switches from primary to backup account and verifies isolated inventory summary/count; direct-actions test creates and switches to a new account and verifies transient inventory inputs reset before editing the new account. | Covered by web UI test |
| Rename and delete accounts | `tests/web-ui.spec.ts` renames an account inline, deletes a non-active account, deletes the active account with automatic fallback to another account, and verifies the last remaining account cannot be deleted. | Covered by web UI test |
| Import/export account content | Core test verifies workbook export, backup zip manifest, pattern image inclusion, and import merge; `tests/web-ui.spec.ts` downloads inventory Excel/full backup and imports a backup ZIP into another Web account. | Covered by core + web UI test |
| No silent freeze on long actions | `App.tsx` uses `busy` labels for Excel import, inventory export, pattern selection/recognition, pattern export, backup import/export; long-action buttons and inputs are disabled while busy; completion/errors and account actions are mirrored into an in-app notification bar; `scripts/verify-interaction-feedback.ts` pins those source contracts against saved Web UI evidence; `scripts/verify-disabled-state-consistency.ts` pins complex disabled controls so visual, text, and accessibility disabled states stay aligned; `scripts/verify-text-input-disabled-consistency.ts` pins busy-disabled inputs so visual, editable, and accessibility disabled states stay aligned; recognition loops yield with `setTimeout(0)`. | Covered by source verifier + web UI notice tests; native runtime performance still pending |
| Modern UI | Web UI screenshots are saved for desktop and mobile in `docs/test-cases/ui/`; tests verify no console errors, layout issues, screenshot substance, Web visual review status, and `scripts/verify-design-system.ts` pins source guardrails for radius, typography, palette variety, stable dimensions, touch targets, and readable inventory swatches. | Web visual/design review covered; native screen review still pending |
| Run repeated tests to prove correctness | `docs/test-cases/local-audit-report.json` records the locally executable verification sweep, but native/manual cases still need real-device or stable-simulator execution before all behavior is repeatedly verified. | Local sweep covered; native/manual repetition pending |
| Test all functions | Core, Web UI, native-contract, and manual-plan reports cover all function groups, but native picker, document picker, share sheet, gesture, and runtime responsiveness still need execution. | Partial until native/manual pass |
| Test all UI | Desktop/mobile Web screenshots, layout audits, visual review, and Web visual review are saved; native screens and touch gesture review still need device evidence. | Partial until native/manual pass |
| Maximize test coverage | Generated fixtures, downloaded pattern fixture, local audit, manual/native plan, negative-result validation, and completion audit are saved; coverage remains incomplete while native/manual cases are blocked. | Broad local coverage; native/manual coverage pending |
| Use downloaded pattern test cases | `docs/test-cases/patterns/pixelbeads-cute-cat.webp` and `docs/test-cases/patterns/pixelbeads-spongebob.webp` are downloaded Pixelbeads WebP fixtures; their JSON metadata stores source pages, source images, expected source summaries, and expected counts; `tests/web-ui.spec.ts` imports both through the Web picker. | Covered by saved fixtures + web UI test; native picker device test pending |

## Automated Core Test

Command:

```bash
npm run typecheck
npm run test:core
npm run test:recognition-responsiveness
npm run web -- --port 8082
npm run test:web
npm run test:web-run-report
npm run test:ui-artifacts
npm run test:visual-review
npm run test:web-visual-review
npm run test:interaction-feedback
npm run test:interactive-accessibility
npm run test:test-evidence-integrity
npm run test:disabled-state-consistency
npm run test:text-input-disabled-consistency
npm run test:design-system
npm run test:native-contracts
npm run test:native-file-helpers
npm run test:native-bundles
npm run test:android-emulator-probe
npm run test:native-readiness
npm run test:native-unblocker
npm run test:native-host-capability
NATIVE_TARGET_WAIT_ATTEMPTS=120 NATIVE_TARGET_WAIT_INTERVAL_SECONDS=5 npm run native-target-wait
npm run test:wireless-adb-target
WIRELESS_ADB_PAIR_TARGET=<device-ip:pair-port> WIRELESS_ADB_PAIR_CODE=<pair-code> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target
WIRELESS_ADB_CONNECT_TARGET=<device-ip:connect-port> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target
WIRELESS_ADB_RETRY_HISTORICAL=1 RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target
npm run test:native-target-wait
npm run test:native-target-signal
npm run test:native-device-evidence
npm run test:native-fixture-staging
npm run test:native-app-launch-prep
CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence
npm run test:native-result-draft
npm run test:native-manual-evidence-gaps
npm run test:native-manual-result-entry-checklist
npm run test:native-result-candidate-init
npm run test:native-result-readiness
npm run test:native-result-readiness-negative
npm run test:native-result-apply
npm run test:native-result-apply-negative
npm run test:native-manual-clean-state
npm run test:native-manual-runbook
npm run test:native-manual-handoff
npm run test:native-manual-execution-queue
npm run test:native-manual-capture-commands
npm run test:native-manual-next-actions
npm run test:native-manual-session-script
npm run native-manual-session
npm run native-manual-post-signal-check
npm run test:native-manual-session-preflight
npm run test:native-manual-session-preflight-negative
npm run test:manual-plan
npm run test:manual-plan-negative
npm run test:process-cleanup
npm run test:completion-traceability
npm run test:local-audit
npm run test:completion-audit
```

`npm run test:web` uses `APP_URL` when provided and otherwise targets `http://localhost:8082`, so keep the Expo Web server running before starting that direct UI test. `npm run test:web-run-report` now owns the default Expo Web server when `APP_URL` is not set: it first reuses `http://localhost:8082` if already reachable, otherwise starts a temporary Expo Web server, waits for it, runs Playwright, writes the report, and cleans the server up.

`npm run test:local-audit` runs the prerequisite verification commands that can execute directly in this shell and writes a summary report. It verifies saved Web artifacts, runs the process cleanup guardrail, and reuses the existing Android emulator probe report instead of repeating the known no-KVM emulator launch, but it does not start the Expo Web server, replace a fresh `npm run test:web` run, or replace `npm run test:completion-audit`.

Artifacts written by the verification commands:

- `docs/test-cases/core-report.json`
- `docs/test-cases/recognition-responsiveness-report.json`
- `docs/test-cases/process-cleanup-report.json`
- `docs/test-cases/local-audit-report.json`
- `docs/test-cases/web-ui-run-report.json`
- `docs/test-cases/patterns/generated-grid-pattern.jpg`
- `docs/test-cases/patterns/generated-variable-cell-grid-pattern.jpg`
- `docs/test-cases/patterns/generated-single-color-grid-pattern.jpg`
- `docs/test-cases/patterns/generated-two-color-legend-pattern.jpg`
- `docs/test-cases/patterns/generated-extended-prefix-legend-pattern.jpg`
- `docs/test-cases/patterns/generated-legend-priority-pattern.jpg`
- `docs/test-cases/patterns/pixelbeads-cute-cat.webp`
- `docs/test-cases/patterns/pixelbeads-cute-cat.json`
- `docs/test-cases/ui/desktop-inventory.png`
- `docs/test-cases/ui/desktop-accounts.png`
- `docs/test-cases/ui/desktop-report.json`
- `docs/test-cases/ui/desktop-direct-actions.png`
- `docs/test-cases/ui/desktop-direct-actions-report.json`
- `docs/test-cases/ui/desktop-account-management.png`
- `docs/test-cases/ui/desktop-account-management-report.json`
- `docs/test-cases/ui/desktop-excel-import.png`
- `docs/test-cases/ui/desktop-excel-import-report.json`
- `docs/test-cases/ui/desktop-pattern-actions.png`
- `docs/test-cases/ui/desktop-pattern-actions-report.json`
- `docs/test-cases/ui/desktop-pattern-import.png`
- `docs/test-cases/ui/desktop-pattern-import-report.json`
- `docs/test-cases/ui/desktop-real-pattern-import.png`
- `docs/test-cases/ui/desktop-real-pattern-import-report.json`
- `docs/test-cases/ui/desktop-backup-import.png`
- `docs/test-cases/ui/desktop-backup-import-report.json`
- `docs/test-cases/ui/desktop-busy-interactions-report.json`
- `docs/test-cases/ui/desktop-persistence-report.json`
- `docs/test-cases/ui/desktop-layout-audit-report.json`
- `docs/test-cases/ui/mobile-inventory.png`
- `docs/test-cases/ui/mobile-accounts.png`
- `docs/test-cases/ui/mobile-report.json`
- `docs/test-cases/ui/mobile-direct-actions.png`
- `docs/test-cases/ui/mobile-direct-actions-report.json`
- `docs/test-cases/ui/mobile-account-management.png`
- `docs/test-cases/ui/mobile-account-management-report.json`
- `docs/test-cases/ui/mobile-excel-import.png`
- `docs/test-cases/ui/mobile-excel-import-report.json`
- `docs/test-cases/ui/mobile-pattern-actions.png`
- `docs/test-cases/ui/mobile-pattern-actions-report.json`
- `docs/test-cases/ui/mobile-pattern-import.png`
- `docs/test-cases/ui/mobile-pattern-import-report.json`
- `docs/test-cases/ui/mobile-real-pattern-import.png`
- `docs/test-cases/ui/mobile-real-pattern-import-report.json`
- `docs/test-cases/ui/mobile-backup-import.png`
- `docs/test-cases/ui/mobile-backup-import-report.json`
- `docs/test-cases/ui/mobile-busy-interactions-report.json`
- `docs/test-cases/ui/mobile-persistence-report.json`
- `docs/test-cases/ui/mobile-layout-audit-report.json`
- `docs/test-cases/ui/web-import-deltas.xlsx`
- `docs/test-cases/ui/web-missing-amount-deltas.xlsx`
- `docs/test-cases/ui/web-empty-deltas.xlsx`
- `docs/test-cases/ui/web-import-backup.zip`
- `docs/test-cases/ui/web-incomplete-backup.zip`
- `docs/test-cases/ui/web-missing-pattern-image-backup.zip`
- `docs/test-cases/ui/web-malformed-pattern-image-map-backup.zip`
- `docs/test-cases/ui/web-dirty-backup.zip`
- `docs/test-cases/ui/web-invalid-backup.zip`
- `docs/test-cases/ui/web-corrupt-manifest-backup.zip`
- `docs/test-cases/ui/web-missing-manifest-backup.zip`
- `docs/test-cases/ui/web-incompatible-backup.zip`
- `docs/test-cases/ui-artifact-report.json`
- `docs/test-cases/visual-review-report.json`
- `docs/test-cases/web-visual-review.json`
- `docs/test-cases/web-visual-review-report.json`
- `docs/test-cases/interaction-feedback-report.json`
- `docs/test-cases/interactive-accessibility-report.json`
- `docs/test-cases/test-evidence-integrity-report.json`
- `docs/test-cases/disabled-state-consistency-report.json`
- `docs/test-cases/text-input-disabled-consistency-report.json`
- `docs/test-cases/design-system-report.json`
- `docs/test-cases/native-contract-report.json`
- `docs/test-cases/native-file-helper-report.json`
- `docs/test-cases/native-bundle-report.json`
- `docs/test-cases/android-emulator-probe-report.json`
- `docs/test-cases/native-readiness-report.json`
- `docs/test-cases/native-target-gate.md`
- `docs/test-cases/native-unblocker-report.json`
- `docs/test-cases/native-device-evidence-report.json`
- `docs/test-cases/native-fixture-staging-report.json`
- `docs/test-cases/native-app-launch-prep-report.json`
- `docs/test-cases/native-case-evidence-capture-report.json`
- `docs/test-cases/manual-native-plan.json`
- `docs/test-cases/native-manual-runbook.md`
- `docs/test-cases/native-manual-runbook-report.json`
- `docs/test-cases/native-manual-handoff.md`
- `docs/test-cases/native-manual-handoff-report.json`
- `docs/test-cases/native-manual-blocker-action-matrix.json`
- `docs/test-cases/native-manual-blocker-action-matrix.md`
- `docs/test-cases/native-manual-capture-commands.sh`
- `docs/test-cases/native-manual-capture-commands-report.json`
- `docs/test-cases/native-manual-next-actions-report.json`
- `docs/test-cases/native-manual-device-session.sh`
- `docs/test-cases/native-manual-session-script-report.json`
- `docs/test-cases/native-manual-session-preflight-report.json`
- `docs/test-cases/manual-native-results.device-draft.json`
- `docs/test-cases/native-manual-result-draft-report.json`
- `docs/test-cases/native-manual-result-apply-report.json`
- `docs/test-cases/native-manual-result-apply-negative-report.json`
- `docs/test-cases/manual-native-results.template.json`
- `docs/test-cases/manual-native-results.json`
- `docs/test-cases/manual-native-plan-report.json`
- `docs/test-cases/completion-traceability-report.json`
- `docs/test-cases/completion-audit-report.json`
- `docs/test-cases/completion-audit-summary.md`

Generated cases in `scripts/verify-core.ts`:

1. Inventory deltas:
   - Add by MARD: F2 +120.
   - Add by COCO only: F08 completes to B2 +80.
   - Delete below zero: A5 -15 clamps to 0.
   - Decrement existing stock: F2 -20 becomes 100.
   - Pattern shortage: B2 missing 20.
   - Natural MARD sorting keeps A2 before A10 and ZG2 before ZG8 for inventory, suggestion, low-stock, replenishment, and pattern shortage ordering.

2. Workbook and backup data:
   - Inventory workbook contains all inventory colors and counts.
   - Pattern workbook contains recognized bead counts.
   - Backup zip contains `bead-count-backup.json`, account metadata, inventory, patterns, and a pattern image file.
   - Import merge preserves inventory and pattern records.

3. Pattern recognition:
   - Generates a local JPEG grid, 10 columns by 10 rows, no external service required.
   - Expected grid counts: F2 = 40, B2 = 30, C5 = 15.
   - White cells are intentionally left as paper and must not be counted.
   - Generates a second grid with 23 x 31 px rectangular cells, verifying grid-line detection rather than a fixed 29 px cell-size assumption.
   - Expected variable-cell grid counts: F2 = 36, B2 = 24, C5 = 12, H7 = 1.
   - Generates a single-color H7 grid and verifies all 64 cells are counted as one recognized color.
   - Expected method: `grid-color-count`.
   - Generates a two-color labeled legend image with F2 = 7 and B2 = 3, then verifies that a complete two-label legend still wins over conflicting grid counts.
   - Generates an extended-prefix labeled legend image with A1 = 5, C5 = 4, ZG1 = 3, D4 = 2, and ZG8 = 1, then verifies supported single-letter and palette-backed ZG-series MARD prefixes are read before falling back to grid counts.
   - Generates a complete labeled legend image with F2 = 12, F3 = 8, F4 = 6, G1 = 4, H7 = 2.
   - Passes a conflicting grid image as fallback input and verifies the legend wins.
   - Expected priority method: `legend-usage`.

4. Web UI smoke test:
   - Runs against desktop viewport 1280 x 900 and mobile viewport 393 x 727.
   - Seeds Web AsyncStorage with two accounts, three inventory colors, and one recognized pattern.
   - Verifies inventory summary, color query, pattern detail modal, recognition note, full-screen pattern image viewer, data import/export controls, and account switching.
   - Downloads inventory Excel and full backup from the Data tab and verifies completion notifications.
   - Saves screenshots and JSON reports under `docs/test-cases/ui/`.

5. Web UI direct-actions test:
   - Starts from an empty default account.
   - Adds F2 +25 through the single-color form.
   - Verifies the in-app completion notification after inventory edits.
   - Clears the paired single-color fields, adds B2 by COCO-only input F08 +5, and verifies the summary.
   - Applies F08 -50 and verifies the B2 count clamps to 0 instead of going below zero.
   - Adds B2 and C5 through the batch form.
   - Queries B2 by COCO code F08.
   - Creates and switches to a new account.
   - Verifies transient inventory inputs reset after the account switch.
   - Verifies the visible completion notification after account creation.

6. Web UI account-management test:
   - Starts from three accounts with isolated inventory.
   - Switches to a low-stock account and fills replenishment rows directly from the active account card.
   - Opens inline account rename controls and saves a new account name.
   - Deletes a non-active account through an in-app confirmation dialog.
   - Deletes the active account and verifies the app automatically switches to a remaining account.
   - Verifies the last remaining account delete button is disabled.
   - Verifies the visible completion notification after account rename and delete.

7. Web UI Excel-import test:
   - Generates `docs/test-cases/ui/web-import-deltas.xlsx` with three inventory deltas.
   - Starts from an empty account and creates baseline stock through the batch form.
   - Opens the browser file picker from the Excel import button.
   - Imports positive F2/B2 deltas and a negative C5 delta.
   - Verifies the inventory summary, F2 query result, and C5 query result after merge.
   - Verifies the visible completion notification after Excel import.

8. Web UI pattern-actions test:
   - Starts from a seeded account with stocked and shortage patterns.
   - Opens the in-app pattern operation panel instead of relying on native alert buttons.
   - Deducts a stocked pattern and verifies inventory totals.
   - Rolls the pattern back and verifies inventory is restored.
   - Opens a shortage pattern, verifies the missing color detail, fills the missing beads directly from the pattern detail into the batch inventory form, and force deducts it to zero.
   - Downloads a pattern workbook from the Patterns tab and verifies the completion notification.
   - Confirms pattern deletion through the in-app confirmation panel.
   - Verifies visible completion notifications after pattern operations.

9. Web UI pattern-import test:
   - Starts from an empty default account.
   - Opens the browser file picker from the Patterns tab.
   - Imports `generated-legend-priority-pattern.jpg`.
   - Verifies the imported pattern reaches `识别成功 · 5 色 · 未扣减`.
   - Opens pattern detail and verifies the `legend-usage` note plus F2 and H7 recognized rows.
   - Verifies the visible completion notification after import.
   - Imports `docs/test-cases/ui/invalid-pattern.txt` and verifies the failure notification, visible error detail, and cleared busy state.

10. Web UI real-pattern-import test:
   - Starts from an empty default account.
   - Opens the browser file picker from the Patterns tab.
   - Imports the downloaded Pixelbeads WebP fixtures `docs/test-cases/patterns/pixelbeads-cute-cat.webp` and `docs/test-cases/patterns/pixelbeads-spongebob.webp`.
   - Verifies the browser image conversion path feeds the WebP content into recognition.
   - Verifies the imported pattern reaches grid-color recognition, records the actual recognized color count, and checks it does not exceed the source page's 15 listed colors.
   - Opens pattern detail and verifies the fallback grid-color recognition note plus H7 recognized count.
   - Saves the source page, source image, expected source summary, and local fixture path in the report.

11. Web UI backup-import test:
   - Generates `docs/test-cases/ui/web-import-backup.zip` from a seeded account with inventory, a recognized pattern, and a pattern image.
   - Switches to the backup account before importing.
   - Opens the browser file picker from the Data tab.
   - Imports the ZIP and verifies inventory merges into the active account.
   - Verifies the imported pattern appears in pattern management and detail.
   - Switches back to the primary account and verifies its inventory remains isolated.

12. UI artifact verification:
   - Reads every saved desktop and mobile screenshot listed above.
   - Verifies screenshots are non-empty PNG files with valid dimensions.
   - Reads every saved Web UI JSON report.
   - Verifies each report records a coverage checklist and has no console errors or unexpected dialogs.
   - Verifies saved reload persistence and account-isolation reports.
   - Verifies the Web backup-import ZIP fixture exists and is non-empty.

13. Visual review verification:
   - Decodes every required desktop and mobile PNG screenshot from saved pixel data.
   - Verifies each screenshot still matches the expected saved desktop or mobile viewport dimensions.
   - Verifies screenshots are not mostly blank white space.
   - Verifies screenshots contain visible dark detail or text and enough color variation to catch flat or empty renders.
   - Verifies desktop and mobile screenshot matrices cover the same required views.
   - Saves `docs/test-cases/visual-review-report.json`.
   - This does not replace final human visual judgment on aesthetics.

14. Web visual review:
   - Reviews the saved Web desktop and mobile screenshot matrix for visual hierarchy, coverage, text fit, visual substance, and workflow feedback.
   - Verifies the Web visual review against saved screenshots, UI artifact report, automated visual review, and desktop/mobile layout audit reports.
   - Saves `docs/test-cases/web-visual-review.json` and `docs/test-cases/web-visual-review-report.json`.
   - This is Web-only and does not replace native screen review, touch gesture review, or real-device visual judgment.

15. Web UI layout audit test:
   - Runs against desktop and mobile projects.
   - Traverses inventory, patterns, pattern action dialog, pattern detail modal, data, and accounts states.
   - Verifies visible text nodes do not overflow their rendered boxes.
   - Verifies visible text contrast against rendered backgrounds.
   - Verifies visible interactive controls meet minimum touch-target size expectations.
   - Verifies sibling interactive controls do not substantially overlap.
   - Saves layout audit reports with empty `issues` arrays under `docs/test-cases/ui/`.

16. Native contract verification:
   - Statically verifies app startup defers Excel, backup ZIP, pattern recognition, Expo FileSystem, native `DocumentPicker`, and native `ImagePicker` helper modules until the user triggers those workflows.
   - Statically verifies the native Excel import branch lazy-loads `DocumentPicker`.
   - Statically verifies the native pattern import branch lazy-loads `ImagePicker` and copies the image into app storage.
   - Statically verifies the native backup import branch lazy-loads `DocumentPicker`.
   - Statically verifies native export fallbacks call `expo-sharing`.
   - Statically verifies the full-screen image viewer keeps native `ScrollView` pinch-zoom settings.
   - Statically verifies Web import/export branches bypass Expo FileSystem where browser file APIs are required.
   - Saves `docs/test-cases/native-contract-report.json`.

17. Native file helper verification:
   - Reads the saved Excel import workbook and backup ZIP through `file://` URIs and an injected base64 reader.
   - Verifies `parseExcelDeltasFromReader` and `parseBackupZipFromReader`, which are the parse layer used after native `DocumentPicker` returns a URI.
   - Saves `docs/test-cases/native-file-helper-report.json`.
   - This does not execute the OS `DocumentPicker`, Expo FileSystem module, or native share sheet.

18. Native bundle verification:
   - Runs Expo native-platform exports for Android and iOS into temporary directories.
   - Verifies Metro writes metadata and non-empty platform bundle files for both platforms.
   - Saves `docs/test-cases/native-bundle-report.json`.
   - This does not install or launch the app, execute OS pickers, execute share sheets, verify touch gestures, or observe runtime responsiveness.

19. Native launch attempt:
   - Verifies that the Android API 30 SDK package and reduced `bead_count_api30_light` AVD exist.
   - Records the bounded API 30 launch attempt where the emulator reached `sys.boot_completed=1`, Expo started Metro, and Expo began fetching Expo Go for `exp://127.0.0.1:8084`.
   - Records the blocker result: the emulator process crashed with a segmentation fault before the app installed or opened.
   - Records the later API 35 direct APK attempt where `app-debug.apk` installed successfully and launched `com.anonymous.bead_count/.MainActivity`.
   - Records the blocker result from that direct APK launch: the software-emulated runtime focused an `Application Not Responding` dialog for `com.anonymous.bead_count`, and `gfxinfo` recorded `Janky frames: 6 (100.00%)`.
   - Saves API 35 screenshots, window/activity/process dumps, `gfxinfo`, package info, `pm path`, and logcat tail under `docs/test-cases/native-runtime/`.
   - Records the API 35 release APK attempt where `app-release.apk` installed successfully with `adb install --no-streaming -r -t` after a streamed install hit `Broken pipe (32)`.
   - Records the release launch improvement: `ReactNativeJS: Running "main"`, `hasShownUi=true`, foreground activity state, and no `mNotResponding=true` flag in the captured `com.anonymous.bead_count` process block.
   - Records the remaining release blocker: the no-KVM emulator focused `Application Not Responding: com.android.systemui`, `com.android.systemui` was marked `mNotResponding=true`, UIAutomator failed to connect, and `gfxinfo` recorded `Janky frames: 7 (100.00%)`.
   - Saves release APK screenshots, window/activity/process dumps, `gfxinfo`, package info, `pm path`, and logcat tail under `docs/test-cases/native-runtime-release/`.
   - Records a follow-up API 30 direct release APK attempt where the package service was available before install, the APK push completed, then install failed with `cmd: Failure calling service package: Broken pipe (32)` before launch.
   - Saves the API 30 direct release install blocker under `docs/test-cases/native-runtime-api30-release/`.
   - Records a follow-up x86_64-only release build with `-PreactNativeArchitectures=x86_64`, reducing the copied APK to about 28M.
   - Records the x86_64-only API 35 attempt: `adb install --no-streaming` pushed the smaller APK but timed out before `Success`; package manager still recorded `com.anonymous.bead_count`, `monkey` injected one launcher event, and the foreground remained blocked by Nexus Launcher/SystemUI ANR before `bead_count` reached foreground process evidence.
   - Saves the x86_64-only build/install/launch blocker under `docs/test-cases/native-runtime-x86-release/`.
   - Records a direct `am start -W -n com.anonymous.bead_count/.MainActivity` probe on API 35 to bypass Launcher. This reached `Status: ok`, `Displayed com.anonymous.bead_count/.MainActivity`, and `ReactNativeJS: Running "main"`, but runtime services then timed out and native interaction still could not be validated.
   - Saves the direct-start blocker under `docs/test-cases/native-runtime-direct-start/`.
   - Records a post-startup-lazy-loading optimized x86_64 release retry from current source. The APK built successfully, but the no-KVM API 35 emulator exited before adb on the first try, hit missing `libX11-xcb.so.1` on a wipe retry, and after SDK local-libs were added only reached adb device briefly before disappearing before install.
   - Saves the optimized direct-start blocker under `docs/test-cases/native-runtime-optimized-direct-start/`.
   - Records a later headless API 35 direct-start retry with SDK local-libs and the optimized x86_64 APK. This reached `sys.boot_completed=1`, installed the APK successfully, returned `Status: ok` from `am start -W`, and recorded `MainActivity` as resumed, visible, focused, and backed by a live `pidof` result.
   - Saves the headless direct-start evidence under `docs/test-cases/native-runtime-headless-direct-start/`.
   - Records a follow-up headless UI smoke attempt. It reached boot completion and pushed the optimized APK, but install did not reach `Success`; the emulator's own adb shell `settings put`/multidisplay commands timed out, status `getprop` checks hung, and the run had to be killed before UIAutomator, screenshots, taps, pickers, share sheets, or gestures could execute.
   - Saves the headless UI smoke blocker under `docs/test-cases/native-runtime-headless-ui-smoke/`.
   - Records a persisted-package headless probe. It booted a no-snapshot emulator where `pm path com.anonymous.bead_count` still showed the optimized APK in `/data/app`, skipped reinstall, and captured a 720 x 1280 PNG screenshot, but `am start` returned `Error type 3` and the foreground stayed on Android `FallbackHome` instead of the app.
   - Saves the persisted-package probe under `docs/test-cases/native-runtime-headless-persisted-ui-probe/`.
   - Records a recommended-port headless probe on `emulator-5582` to remove the earlier outside-recommended-range adb port variable. It launched the headless API 35 emulator with SDK local-libs and observed early `state=device` polling, but `sys.boot_completed` stayed empty and the run stopped before install, `am start`, UIAutomator, screenshot, taps, pickers, share sheets, gestures, or native visual review.
   - Saves the recommended-port boot-incomplete blocker under `docs/test-cases/native-runtime-headless-recommended-ui-probe/`.
   - Records a quick UI capture retry on `emulator-5586`. It reached `sys.boot_completed=1`; `adb install` pushed the optimized APK but timed out before `Success`; direct `am start` still returned `Status: ok`; and `screencap` captured a valid 720 x 1280 PNG. Pixel inspection classifies the screenshot as a mostly dark transition/system screen rather than usable bead_count inventory UI, and UIAutomator/tap-flow did not complete.
   - Saves the quick screenshot non-usable-UI blocker under `docs/test-cases/native-runtime-headless-quick-ui-capture/`.
   - Saves `docs/test-cases/native-launch-attempt-report.json`.
   - This is blocker evidence, not native runtime validation evidence.

20. Native direct build attempt:
   - Records that `npx expo prebuild --platform android --no-install` can generate an Android project in a disposable copy under `/tmp`.
   - Records that the generated project uses application id `com.anonymous.bead_count` and Gradle wrapper `gradle-9.3.1-bin.zip`.
   - Records the resolved direct APK build path: the disposable wrapper uses the Tencent Cloud Gradle mirror, the disposable top-level Gradle file uses Tencent Cloud and Aliyun Maven mirrors, and the build runs with a user-local JDK 17.
   - Records `BUILD SUCCESSFUL in 4m 46s`, `193 actionable tasks: 86 executed, 107 up-to-date`, and generated `/tmp/bead_count_prebuild_1785160650/android/app/build/outputs/apk/debug/app-debug.apk`.
   - Records `assembleRelease` success in the same disposable project: `BUILD SUCCESSFUL in 1m 50s`, `289 actionable tasks: 255 executed, 34 up-to-date`, generated `/tmp/bead_count_prebuild_1785160650/android/app/build/outputs/apk/release/app-release.apk`, and ran `:app:createBundleReleaseJsAndAssets` with `expo export:embed --platform android --dev false --reset-cache`.
   - Retains the original network blocker as resolved evidence: `services.gradle.org` redirects Gradle 9.3.1 to GitHub, where the bounded wrapper download had left only a partial zip.
   - Saves `docs/test-cases/native-direct-build-attempt-report.json`.
   - This proves APK build feasibility only; picker, share-sheet, gesture, responsiveness, and visual review evidence are recorded separately and still require a usable native runtime.

21. Android emulator probe:
   - Verifies the user-level Android SDK, platform-tools, emulator, API 35 system image, and reduced `bead_count_api35_light` AVD.
   - Records KVM acceleration status and a bounded headless emulator startup probe that polls adb and system boot state from the launched emulator serial.
   - Saves `docs/test-cases/android-emulator-probe-report.json`.
   - This does not install or execute the app, OS pickers, share sheets, gestures, native screen review, or native responsiveness cases.

22. Native readiness verification:
   - Checks required Expo native dependencies and native/manual verification scripts.
   - Checks required generated/downloaded fixtures for native/manual verification.
   - Probes local command availability for `npx expo`, `adb`, `emulator`, and `xcrun`.
   - Probes `ANDROID_HOME`, `ANDROID_SDK_ROOT`, and common Android SDK directories for `platform-tools/adb` and `emulator/emulator` even when they are not on `PATH`.
   - Records whether automated Android or iOS native validation can run from this machine.
   - Mirrors the current native/manual execution queue status: 8 required cases, 1 missing evidence entry, 31 capture commands, 0 ready capture commands, 0 missing capture artifacts, and 31 invalid capture artifacts.
   - Records `recommendedNativeManualSession`, including the session preflight, connected-device sequence, guarded all-in-one command, and completed-candidate init/readiness/apply commands.
   - Records that `docs/test-cases/manual-native-results.completed-candidate.json` is still absent and that default candidate initialization remains blocked until capture artifacts and canonical notes exist.
   - Saves `docs/test-cases/native-readiness-report.json`.
   - This mirrors current native/manual blocker status but does not execute picker, share-sheet, gesture, responsiveness, or visual-review cases.

23. Native unblocker assessment:
   - Checks current `adb devices -l`, configured AVDs, `/dev/kvm`, and emulator acceleration status without launching another emulator.
   - Cross-checks prior persisted-package reuse and quick UI capture evidence from `docs/test-cases/native-launch-attempt-report.json`.
   - Records the current blocker result: no adb device is online, hardware-accelerated emulator execution is unavailable on this host, and the prior package-reuse/quick-capture paths did not produce usable bead_count app UI.
   - Saves `docs/test-cases/native-unblocker-report.json` plus `docs/test-cases/native-target-gate.md`, a generated Markdown gate summary with the current adb/KVM/AVD signals, acceptable new native target signals, next actions, and completion boundary.
   - The local audit also runs `npm run test:native-host-capability`, which saves `docs/test-cases/native-host-capability-report.json` and `docs/test-cases/native-host-capability.md` with the current online-adb, CPU virtualization, `/dev/kvm`, and emulator-acceleration diagnostics.
   - The native host capability report is diagnostic only. It does not install or launch the app, execute picker/share-sheet/gesture/responsiveness flows, collect native case evidence, or count as completion evidence.
   - `npm run test:native-target-signal` saves `docs/test-cases/native-target-signal-report.json`, a read-only fast check for online adb devices and KVM/emulator acceleration that points to the connected-device sequence when a new target signal appears.
   - This does not execute picker, share-sheet, gesture, responsiveness, or native visual review cases; it only records whether there is a current local path worth using for those cases.

24. Native device evidence collector:
   - Checks `adb devices -l` and, when a real device or stable emulator is already connected, collects base device/app artifacts without launching another emulator.
   - Captures device properties, screen size/density, package path, activity resolution, foreground focus, app pid, app-related logcat tail, and a current screenshot into `docs/test-cases/native-device-evidence/`.
   - When no device is online, records a blocked no-device result instead of failing or claiming completion.
   - Saves `docs/test-cases/native-device-evidence-report.json`.
   - This does not execute native picker, share-sheet, gesture, responsiveness, or visual review cases by itself; it only prepares concrete evidence for filling the manual/native results after a usable device is connected.

25. Native fixture staging:
   - Pushes `generated-grid-pattern.jpg`, `pixelbeads-cute-cat.webp`, `pixelbeads-spongebob.webp`, Excel import fixtures, and backup/error ZIP fixtures to `/sdcard/Download/bead-count-test-fixtures/` when an Android target is online.
   - When no device is online, records a blocked no-device result while still verifying local fixture presence and hashes.
   - Saves `docs/test-cases/native-fixture-staging-report.json`.
   - This only prepares picker/document-picker fixture files and does not execute manual cases.

26. Native app launch preparation:
   - Reads the current debug APK path from `docs/test-cases/native-direct-build-attempt-report.json`, or accepts `APK_PATH=/absolute/path/to/app.apk`.
   - Installs the APK, starts `com.anonymous.bead_count/.MainActivity`, and captures focus/activity/logcat/screenshot artifacts when a target is online.
   - Saves `docs/test-cases/native-app-launch-prep-report.json`.
   - This does not execute native picker, share-sheet, gesture, responsiveness, or visual review cases.

27. Native case evidence capture:
   - Uses `CASE_ID=<manual-case-id> CAPTURE_LABEL=<short-label> npm run test:native-case-evidence` to capture current-screen, focus/activity, and logcat artifacts for a specific manual case.
   - The local audit runs `CASE_ID=native-pattern-generated-grid CAPTURE_LABEL=busy npm run test:native-case-evidence` so the saved report records a representative capture attempt, or the current no-device blocker.
   - Saves `docs/test-cases/native-case-evidence-capture-report.json`.
   - This is an evidence capture helper only; it does not update `manual-native-results.json` or mark cases as passed.

28. Manual/native verification plan:
   - Defines the required native simulator or real-device cases that Web automation cannot prove.
   - Covers native pattern import with the generated grid JPEG and downloaded Pixelbeads WebP fixtures.
   - Covers native backup import, inventory/backup/pattern export share sheets, long-action responsiveness, full-screen image pinch/drag gestures, and human visual review.
   - Records required fixtures, code paths, execution steps, expected results, and evidence fields.
   - Provides a device execution runbook in `docs/test-cases/native-manual-runbook.md` with adb preflight, evidence naming, case-by-case capture expectations, result-filling rules, and final verification commands.
   - Generates a pending device-result draft with `npm run test:native-result-draft`, which saves `docs/test-cases/manual-native-results.device-draft.json` and `docs/test-cases/native-manual-result-draft-report.json`.
   - Verifies the safe result-application helper with `npm run test:native-result-apply`, which saves `docs/test-cases/native-manual-result-apply-report.json` as a no-op report when no `MANUAL_NATIVE_RESULTS_PATH` candidate is supplied.
   - Verifies the read-only result readiness preflight with `npm run test:native-result-readiness`, which saves `docs/test-cases/native-manual-result-readiness-report.json`, rejects unsafe or placeholder candidates, and keeps `readyForApply=false` while the execution queue still has missing native/manual evidence.
   - Verifies invalid result-readiness candidates with `npm run test:native-result-readiness-negative`, which saves `docs/test-cases/native-manual-result-readiness-negative-report.json`, confirms live, template, generated-draft, candidate-skeleton, candidate-init/apply/queue/readiness report path, copied-placeholder, invalid-JSON, symlink, hardlink-to-disallowed-source, directory, report-shaped, malformed-result, pending-only, passed-evidence, missing, queue-incomplete, capture-manifest-incomplete, and capture-artifact-file-missing candidates cannot become `readyForApply`, and resets the no-op readiness report.
   - Verifies invalid result-application candidates with `npm run test:native-result-apply-negative`, which saves `docs/test-cases/native-manual-result-apply-negative-report.json` and confirms live, template, generated-draft, candidate-skeleton, candidate-init/apply/queue/readiness report path, copied-placeholder, invalid-JSON, symlink, hardlink-to-disallowed-source, directory, report-shaped, malformed-result, pending-only, passed-evidence, queue-incomplete, capture-manifest-incomplete, capture-artifact-file-missing, incomplete, and missing candidates, plus post-apply verification failures, do not modify `manual-native-results.json`.
   - Verifies the final local native/manual result clean state with `npm run test:native-manual-clean-state`, which saves `docs/test-cases/native-manual-clean-state-report.json` and confirms the default completed-candidate file, native/manual `.tmp-*` directories, and apply temp files are absent while readiness/apply remain no-op and not completed.
   - Verifies that runbook with `npm run test:native-manual-runbook`, which saves `docs/test-cases/native-manual-runbook-report.json`.
   - Verifies the handoff chain with `npm run test:native-manual-handoff`, which saves `docs/test-cases/native-manual-handoff-report.json` plus `docs/test-cases/native-manual-handoff.md` and checks that the plan, runbook, draft, capture helper, fixture staging, app launch prep, readiness helper, safe apply helper, local audit, and completion audit agree on case ids, evidence names, commands, and completion boundaries.
   - Derives the short device-execution queue with `npm run test:native-manual-execution-queue`, which saves `docs/test-cases/native-manual-execution-queue-report.json` and checks that preparation commands, every case capture command, missing evidence totals, notes templates, and finalization commands stay synchronized with the plan, draft, evidence gaps, and handoff reports.
   - Generates the dry-run-gated capture shell with `npm run test:native-manual-capture-commands`, which saves `docs/test-cases/native-manual-capture-commands.sh` and `docs/test-cases/native-manual-capture-commands-report.json`.
   - Summarizes the remaining device-execution path with `npm run test:native-manual-next-actions`, which saves `docs/test-cases/native-manual-next-actions-report.json` and verifies the preparation, capture, and finalization commands still come from the current queue, capture helper, blocker reports, and clean-state report.
   - Generates a phase-gated device session shell with `npm run test:native-manual-session-script`, which saves `docs/test-cases/native-manual-device-session.sh` and `docs/test-cases/native-manual-session-script-report.json`. The generated shell defaults to a plan-only dry run, uses `NATIVE_SESSION_PHASE` for `prepare`, `capture-dry-run`, `capture-preflight`, `capture-interactive`, `capture-continuous`, `finalize`, and `all`, requires `RUN_NATIVE_SESSION=1` before preparation, capture execution, or finalization commands execute, requires `MANUAL_NATIVE_RESULTS_PATH` before result readiness/apply finalization commands execute, requires `RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE=1` before the `all` phase continues from capture into finalization, and delegates capture execution to the existing dry-run-gated capture helper only after that session gate is set.
   - Verifies device-session readiness with `npm run test:native-manual-session-preflight`, which saves `docs/test-cases/native-manual-session-preflight-report.json` and checks current adb visibility, the generated session shell file, generated session gates, capture helper gates, APK availability, local fixture hashes, and clean-state result boundaries before any device session execution.
   - Verifies unsafe session-preflight inputs with `npm run test:native-manual-session-preflight-negative`, which saves `docs/test-cases/native-manual-session-preflight-negative-report.json`, temporarily mutates dependency reports and the generated session shell, confirms the session preflight rejects a bad session execution gate, ungated capture shell, stale fixture hash, and dirty completed-candidate clean-state report, restores the mutated inputs, and refreshes the normal no-device preflight report.
   - Verifies the manual result guardrails with `npm run test:manual-plan-negative`, which mutates temporary invalid result files and saves `docs/test-cases/manual-native-plan-negative-report.json`.
   - Uses `docs/test-cases/manual-native-results.template.json` as the result shape for future device evidence.
   - Records the current workstation attempt in `docs/test-cases/manual-native-results.json`, with native cases blocked by the Expo Go emulator crash, debug APK app ANR, release APK system UI ANR, optimized APK emulator instability before install, headless direct-start jank/system ANR, UI smoke adb-shell hang, persisted-package FallbackHome probe, recommended-port boot-incomplete probe, and no real-device evidence.
   - Saves `docs/test-cases/manual-native-plan-report.json`.
   - Blocked or pending results intentionally keep final completion blocked until real device or simulator evidence is filled in.

29. Local audit:
   - Runs TypeScript checking plus optional QA tooling availability, process cleanup, core, UI artifact, visual review, interaction feedback, disabled-state consistency, design system, native contract, native file helper, native bundle, native launch attempt, native unblocker, native device evidence, native fixture staging, native app launch prep, native case evidence capture, native result draft generation, native result apply no-op verification, native result apply negative verification, native/manual result clean-state verification, native/manual next-action verification, native/manual session-script verification, native/manual session-preflight verification, native/manual session-preflight negative verification, native manual runbook, native manual handoff, native manual execution queue, native direct build attempt, native readiness, manual plan, and manual-plan-negative verifiers.
   - Records optional `bytedcli aitest` availability with `npm run test:qa-tooling`, which saves `docs/test-cases/qa-tooling-report.json`; on this workstation `bytedcli aitest --help` currently returns generic bytedcli help and `bytedcli aitest skill list` is rejected as an unknown command, so this does not replace repository tests or native/manual evidence.
   - Verifies process cleanup with `npm run test:process-cleanup`, which saves `docs/test-cases/process-cleanup-report.json` and confirms no Expo, Metro, Playwright, native target wait, native case capture, or phase-gated native/manual session helper process is left running after verification.
   - Reuses the existing `docs/test-cases/android-emulator-probe-report.json` instead of repeating the known no-KVM headless emulator launch.
   - Verifies expected artifacts exist after each locally executable step.
   - Explicitly excludes fresh Playwright Web execution because it requires a running Expo Web server.
   - Explicitly excludes native simulator or real-device app execution because emulator boot evidence does not execute the Expo app or manual/native cases.
   - Saves `docs/test-cases/local-audit-report.json`.
   - This does not replace Web Playwright reruns, native/manual execution, or the final completion audit.

30. Web UI run report:
   - Runs `npx playwright test --reporter=json` through `npm run test:web-run-report` against `APP_URL`, defaulting to `http://localhost:8082`.
   - Reuses an existing default Expo Web server when reachable; otherwise starts and later cleans up a temporary Expo Web server when `APP_URL` is not set.
   - When `APP_URL` is set, treats the URL as externally managed and does not start or stop that server.
   - Verifies the expected desktop/mobile project matrix and 15 Playwright UI test titles, for 30 total passed tests.
   - Saves `docs/test-cases/web-ui-run-report.json`.
   - This strengthens saved Web execution evidence but still does not execute native picker, share-sheet, gesture, or real-device visual review cases.

31. Completion traceability:
   - Runs `npm run test:completion-traceability`.
   - Verifies that the 24 explicit objective items in the completion audit each map to current artifacts and verification commands.
   - Cross-checks the 9 remaining native/manual blocker requirements against the blocker action matrix and execution queue.
   - Verifies the 8 required native/manual cases and all 31 capture commands stay synchronized with package scripts.
   - Confirms protected native/manual result artifacts such as `docs/test-cases/manual-native-results.completed-candidate.json` remain absent until real device or stable simulator evidence exists.
   - Saves `docs/test-cases/completion-traceability-report.json`.
   - This is a traceability guardrail only and does not execute app workflows, collect native/manual evidence, apply result candidates, or replace the zero-blocker completion audit.

32. Completion audit:
   - Maps every objective requirement to concrete code, test, report, screenshot, or fixture evidence.
   - Verifies the Web UI run report before relying on fresh Playwright Web UI execution.
   - Verifies the local audit report before relying on the locally executable verification sweep.
   - Verifies the process cleanup report before relying on local verification process hygiene, while keeping it separate from app workflow and native/manual completion evidence.
   - Verifies the current UI artifact manifest and native contract report before relying on them.
   - Verifies the native readiness report before relying on environment capability, native/manual queue, recommended session, or completed-candidate gate claims.
   - Verifies the native unblocker report before relying on current local blocker claims.
   - Verifies the native host capability report and Markdown before relying on host-level adb/KVM/emulator diagnostics, while keeping them separate from native/manual completion evidence.
   - Verifies the native device evidence report before relying on connected-device artifact claims.
   - Verifies the native manual handoff report before relying on the runbook, draft, capture, fixture staging, and safe apply chain.
   - Verifies the native manual execution queue report before relying on the short real-device capture command queue.
   - Verifies the native/manual clean-state report before relying on the absence of default completed-candidate and temporary result artifacts.
   - Verifies the native/manual next-action report before relying on the summarized remaining device-execution sequence.
   - Verifies the native/manual session-script report before relying on the generated phase-gated device session shell.
   - Verifies the native/manual session-preflight report before relying on current device-session readiness claims.
   - Verifies the manual/native plan report before relying on unfinished native/manual status.
   - Verifies the QA tooling report before relying on external test-tool availability claims.
   - Keeps a 24-item prompt-to-artifact checklist, one entry for each explicit objective phrase, with mapped deliverables, requirements, evidence artifacts, verification commands, gates, gaps, and native/manual next actions.
   - Records 9 remaining blocker groups while native/manual execution is unavailable: 5 app feature/UX/runtime blockers and 4 testing-coverage blockers derived from those missing native/manual cases.
   - Exposes a top-level native manual blocker summary with 8 required cases, 1 missing evidence entry, including 55 required evidence items, 49 required steps, 39 expected results, and 45 required outcome notes still missing, plus 31 capture commands, 0 ready capture commands, 0 missing capture artifacts, 31 invalid capture artifacts, and 38 stale app-source fingerprint evidence files that cannot count toward completion.
   - Exposes a 7-item exit-criteria unblock plan that maps each blocked completion gate to its next gate, command, evidence artifact, prerequisite criteria, native/manual dependency, and closure-phase link.
   - Exposes a deliverable-to-exit-criteria coverage matrix that maps each concrete deliverable to the blocked completion gates still preventing final completion.
   - Exposes a prompt-to-exit-criteria coverage matrix that maps each explicit objective phrase to the blocked completion gates still preventing final completion.
   - Exposes a native/manual finalization sequence audit that pins the ordered path from target signal through session preflight, capture artifacts, completed-candidate init, readiness, apply, and zero-blocker completion audit.
   - Exposes `nativeManualBlockerActionMatrix`, currently 9 blocker rows, 8 unique native cases, 47 blocker-to-case references, and 7 finalization commands, so each remaining blocker points to the exact capture, candidate-readiness, candidate-apply, and final audit commands needed after a real native target is available.
   - Saves the same focused command guidance as `docs/test-cases/native-manual-blocker-action-matrix.json` and `docs/test-cases/native-manual-blocker-action-matrix.md` via `npm run test:native-manual-blocker-action-matrix`, including a stale-source recapture plan and a per-native-case action index with all 31 capture commands so the 8 remaining native/manual cases can be executed without re-merging duplicate blocker rows.
   - Verifies `docs/test-cases/completion-traceability-report.json` before relying on prompt objective traceability, blocker-to-case mapping, capture-command coverage, or protected-result absence claims.
   - Saves `docs/test-cases/completion-audit-report.json` plus `docs/test-cases/completion-audit-summary.md`, a generated Markdown view of the same objective status, prompt-to-artifact checklist, remaining blocker groups, connected-device sequence, and completion boundary.

## Manual/UI Test Plan

These items still need a device, simulator, or direct manual run before final completion:

The executable plan is saved in `docs/test-cases/manual-native-plan.json`. The execution checklist for a real device or stable simulator is saved in `docs/test-cases/native-manual-runbook.md`. Result placeholders are saved in `docs/test-cases/manual-native-results.template.json`. The current attempted live result file is `docs/test-cases/manual-native-results.json`; it records this workstation's native/manual cases as blocked because the available Android emulator evidence still does not allow reliable native interaction. Do not edit that live result file directly after device execution. Instead, initialize `docs/test-cases/manual-native-results.completed-candidate.json` with `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-candidate-init`, fill that completed-candidate file with the real tester or reviewer, ISO-like timestamp, native environment including app package `com.anonymous.bead_count`, reviewed evidence, required evidence notes, outcome notes, observations, and passed status for each completed case, then run `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness` followed by `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply`. The initializer refuses to overwrite files, symlinks, hardlinks to protected sources, or directories, the readiness helper checks the candidate before live writes, and the apply helper verifies the candidate with `npm run test:manual-plan` before replacing the live result file while rejecting the template, generated draft, candidate skeleton, live result file, symlink or directory candidates, and candidate-init/apply/queue/readiness reports as direct sources. `npm run test:manual-plan` will keep completion blocked while required cases are still pending or blocked.

Current native readiness is saved in `docs/test-cases/native-readiness-report.json`. This machine can invoke the local Expo CLI through `npx`, so it can start the manual Expo-device validation flow, but direct automated native validation still depends on Android `adb`/`emulator` or iOS `xcrun` availability plus a stable boot-completed emulator, visible device, or simulator. The readiness report now mirrors the native/manual execution queue and records 8 required cases, 1 missing evidence entry, including 55 required evidence items, 49 required steps, 39 expected results, and 45 required outcome notes still missing, plus 31 capture commands, 0 ready capture commands, 0 missing capture artifacts, and 31 invalid capture artifacts. It also records `recommendedNativeManualSession`, including the session preflight, connected-device sequence, guarded all-in-one command, and completed-candidate init/readiness/apply commands, while confirming `docs/test-cases/manual-native-results.completed-candidate.json` is absent and default candidate initialization is blocked until canonical notes exist. Re-run `npm run test:native-readiness` before starting native/manual execution.

Current native unblocker assessment is saved in `docs/test-cases/native-unblocker-report.json`, with a generated gate summary in `docs/test-cases/native-target-gate.md`. The fast target-signal check is saved in `docs/test-cases/native-target-signal-report.json`; it only reads adb and KVM/emulator acceleration state, does not install or launch the app, and should be rerun when a device or KVM-capable host becomes available. If USB adb is not already online, first run `npm run test:wireless-adb-target` to discover wireless adb services, then use `WIRELESS_ADB_PAIR_TARGET=<device-ip:pair-port> WIRELESS_ADB_PAIR_CODE=<pair-code> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target` when the device displays a pairing code, `WIRELESS_ADB_CONNECT_TARGET=<device-ip:connect-port> RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target` when it is already paired, or `WIRELESS_ADB_RETRY_HISTORICAL=1 RUN_WIRELESS_ADB=1 npm run test:wireless-adb-target` to retry previously saved endpoints; pair codes are redacted from saved reports, historical retries write sidecar diagnostic evidence, and these wireless helper reports are not completion evidence. The bounded wait helper saves `docs/test-cases/native-target-signal-wait-report.json` as wait evidence only; a preserved `native_target_signal_available` value in that wait report is historical-only and cannot unlock the current native/manual gate unless a fresh `docs/test-cases/native-target-signal-report.json` also records a current target signal. The wait helper must be followed by wireless adb discovery/pair/connect or historical retry as needed, `npm run test:native-target-signal`, `npm run test:native-unblocker`, another `npm run test:native-target-signal`, and `npm run native-manual-post-signal-check` before preparing device fixtures. Current reports record that no adb device is online, `/dev/kvm` is unavailable, emulator acceleration check fails, and the already-recorded persisted-package reuse plus quick UI capture probes did not produce usable bead_count app UI. Further native/manual progress therefore needs a KVM-capable host, a stable simulator, or a real Android device rather than another identical local headless retry.

Current native host capability diagnostics are saved in `docs/test-cases/native-host-capability-report.json` and `docs/test-cases/native-host-capability.md`. The local audit runs `npm run test:native-host-capability` to record online adb devices, CPU virtualization flags, `/dev/kvm`, and emulator acceleration status. On this workstation it currently records no usable native target capability, so it is a routing diagnostic only and does not replace native picker, share-sheet, gesture, responsiveness, or visual-review evidence.

Current native device evidence collection is saved in `docs/test-cases/native-device-evidence-report.json`. With no device connected, it records a blocked no-device result. After connecting a real Android device or stable emulator, run `npm run test:native-device-evidence` to capture device properties, package state, foreground focus, screenshot, and logcat artifacts under `docs/test-cases/native-device-evidence/`; then execute the manual cases, fill `docs/test-cases/manual-native-results.completed-candidate.json`, run `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-readiness`, and only then run `MANUAL_NATIVE_RESULTS_PATH=docs/test-cases/manual-native-results.completed-candidate.json npm run test:native-result-apply` to update `docs/test-cases/manual-native-results.json`.

Current native fixture staging is saved in `docs/test-cases/native-fixture-staging-report.json`. With no device connected, it records a blocked no-device result while verifying the local fixture files. After connecting a target, run `npm run test:native-fixture-staging` so the generated grid image, both downloaded Pixelbeads WebP images, Excel import, Excel row-filtering, empty Excel, valid backup, incomplete-backup, missing-pattern-image backup, malformed-pattern-image-map backup, dirty-backup, invalid-backup, corrupt-manifest backup, missing-manifest backup, and incompatible-backup fixtures are available under `/sdcard/Download/bead-count-test-fixtures/` for native picker selection.

Current native app launch preparation is saved in `docs/test-cases/native-app-launch-prep-report.json`. With no device connected, it records a blocked no-device result. After connecting a target, run `npm run test:native-app-launch-prep` to install the current APK, foreground `com.anonymous.bead_count/.MainActivity`, and capture launch artifacts before running the manual cases.

Current native case evidence capture setup is saved in `docs/test-cases/native-case-evidence-capture-report.json`. Run `CASE_ID=<manual-case-id> CAPTURE_LABEL=<short-label> npm run test:native-case-evidence` at each relevant native screen to save case-specific screenshot, focus/activity, and logcat evidence. This helper does not replace the manual observations and does not mark cases passed.

The native manual execution runbook is saved in `docs/test-cases/native-manual-runbook.md` and checked by `npm run test:native-manual-runbook`. Its report, `docs/test-cases/native-manual-runbook-report.json`, verifies that the runbook still references every required manual case, fixture, evidence directory, result file, result readiness report, safe result apply report, readiness/apply negative reports, session helper commands, and final verification command. `npm run test:native-result-draft` generates `docs/test-cases/manual-native-results.device-draft.json` and `docs/test-cases/native-manual-result-draft-report.json` as a pending result-entry aid for future device execution. `npm run test:native-result-readiness` without `MANUAL_NATIVE_RESULTS_PATH` writes `docs/test-cases/native-manual-result-readiness-report.json` as a no-op guardrail report; with a candidate it checks safe source path, placeholder text, executed result status, current execution-queue evidence completeness, and `npm run test:manual-plan` before reporting `readyForApply=true`. `npm run test:native-result-readiness-negative` writes `docs/test-cases/native-manual-result-readiness-negative-report.json` and confirms invalid readiness candidates, including symlink or directory paths and queue-incomplete candidates, do not modify the live result file. `npm run test:native-result-apply` without `MANUAL_NATIVE_RESULTS_PATH` writes `docs/test-cases/native-manual-result-apply-report.json` as a no-op guardrail report and does not update `manual-native-results.json`. `npm run test:native-result-apply-negative` writes `docs/test-cases/native-manual-result-apply-negative-report.json` and confirms invalid apply candidates, including symlink or directory paths and pending-only copied result files, do not modify the live result file. `npm run test:native-manual-clean-state` writes `docs/test-cases/native-manual-clean-state-report.json` and confirms the default completed candidate plus native/manual temporary result artifacts are absent after guardrail runs. `npm run test:native-manual-next-actions` writes `docs/test-cases/native-manual-next-actions-report.json` and summarizes the remaining connect, prepare, capture, and result-apply sequence from current queue and blocker reports. `npm run test:native-manual-session-script` writes `docs/test-cases/native-manual-device-session.sh` and `docs/test-cases/native-manual-session-script-report.json`; the shell defaults to a plan-only dry run, runs `capture-dry-run` without device execution, and only executes selected preparation, capture, or finalization phases when explicitly run with `RUN_NATIVE_SESSION=1`. Finalization phases also require a tester-supplied `MANUAL_NATIVE_RESULTS_PATH`, and the combined `all` phase requires `RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE=1` before proceeding from capture into finalization. `npm run test:native-manual-session-preflight` writes `docs/test-cases/native-manual-session-preflight-report.json` and reports whether the current adb/APK/fixture/session-shell/session-gate/clean-state inputs are ready for a device session; on this workstation it remains blocked while no adb device is online. Run that preflight once before `NATIVE_SESSION_PHASE=prepare` as the local/session gate, then rerun it after prepare and before capture as the device-readiness gate. `npm run test:native-manual-handoff` writes `docs/test-cases/native-manual-handoff-report.json` plus `docs/test-cases/native-manual-handoff.md` and verifies that the plan, runbook, generated draft, capture helper, session helper, fixture staging, app launch prep, readiness helper, apply helper, local audit, completion audit, and canonical `recommendedSession` sequence agree before a tester-supplied result candidate is applied. These checks do not execute the native/manual cases and the draft, readiness, clean-state, next-action, session-script, session-preflight, handoff Markdown, or handoff report must not be treated as completion evidence.

Android SDK tools, an API 35 x86_64 system image, the original `bead_count_api35` AVD, and the reduced `bead_count_api35_light` AVD are installed under `/data00/home/liucaiyu/Android/Sdk`. The current probe in `docs/test-cases/android-emulator-probe-report.json` reaches adb-online state on the reduced AVD under software acceleration, but this host lacks KVM hardware virtualization and the recorded probe does not establish app launch or native/manual execution evidence.

Android API 30 platform and Google APIs x86_64 image are also installed, with reduced `bead_count_api30_light` AVD. The recorded launch attempt in `docs/test-cases/native-launch-attempt-report.json` reached `sys.boot_completed=1` and Expo Go fetch, then the emulator crashed with a segmentation fault before the app installed or opened.

The direct native build path was also tested in a disposable prebuild copy. `docs/test-cases/native-direct-build-attempt-report.json` records that Android prebuild, `assembleDebug`, and `assembleRelease` now succeed after using a Tencent Cloud Gradle wrapper mirror, Tencent Cloud and Aliyun Maven mirrors, and a user-local JDK 17. The generated debug APK is `/tmp/bead_count_prebuild_1785160650/android/app/build/outputs/apk/debug/app-debug.apk`, with application id `com.anonymous.bead_count`, versionCode `1`, and size `136872173` bytes. The generated release APK is `/tmp/bead_count_prebuild_1785160650/android/app/build/outputs/apk/release/app-release.apk`, with application id `com.anonymous.bead_count`, versionCode `1`, size `70643370` bytes, and an embedded Android JS bundle from `:app:createBundleReleaseJsAndAssets`.

The direct APK install path was then tested on `bead_count_api35_light`. `docs/test-cases/native-launch-attempt-report.json` records `adb install -r -t` success and a launcher start of `com.anonymous.bead_count/.MainActivity`; detailed evidence is saved under `docs/test-cases/native-runtime/`. The app reached native Activity/window creation, but the emulator/runtime became non-responsive: `dumpsys window` focused an `Application Not Responding: com.anonymous.bead_count` dialog, `dumpsys activity processes` marked `mNotResponding=true`, and `gfxinfo` recorded `Janky frames: 6 (100.00%)`. Native picker, share-sheet, gesture, responsiveness, and native screen review therefore remain blocked on a stable simulator or real device.

The release APK install path was also tested on `bead_count_api35_light`. `docs/test-cases/native-launch-attempt-report.json` records the first streamed install failure as `Broken pipe (32)`, followed by successful `adb install --no-streaming -r -t`, launcher start, `ReactNativeJS: Running "main"`, `hasShownUi=true`, and foreground activity evidence for `com.anonymous.bead_count`. Detailed release evidence is saved under `docs/test-cases/native-runtime-release/`. This is better than the debug APK path, but it still does not complete native validation: `dumpsys window` focused `Application Not Responding: com.android.systemui`, the captured system UI process had `mNotResponding=true`, UIAutomator failed to connect, and `gfxinfo` recorded `Janky frames: 7 (100.00%)`.

To check whether APK size or universal ABI packaging was the blocker, an x86_64-only release APK was built with `-PreactNativeArchitectures=x86_64` and copied to `/tmp/bead_count_apks/app-release-x86_64.apk`. The build succeeded and reduced the APK to about 28M. On `bead_count_api35_light`, `adb install --no-streaming -r -t` pushed the APK but timed out before printing `Success`; package manager nevertheless recorded `com.anonymous.bead_count` under `/data/app`, and `monkey` injected one launcher event. Detailed evidence is saved under `docs/test-cases/native-runtime-x86-release/`. This still does not complete native validation: the foreground window stayed on `Application Not Responding: com.google.android.apps.nexuslauncher`, SystemUI was also marked not responding, and `gfxinfo` reported `No process found for: com.anonymous.bead_count`, so picker, share-sheet, gesture, responsiveness, and native visual review remain blocked.

A direct Activity start path was then tested on `bead_count_api35_light` to bypass Launcher: `adb shell am start -W -n com.anonymous.bead_count/.MainActivity`. Detailed evidence is saved under `docs/test-cases/native-runtime-direct-start/`. This reached `Status: ok`, `LaunchState: COLD`, `Displayed com.anonymous.bead_count/.MainActivity`, and `ReactNativeJS: Running "main"`, but startup took about 40 seconds and did not produce a usable native run. After the wait window, focus had returned to Nexus Launcher, SystemUI ANR was present, `pidof com.anonymous.bead_count` found no live app process, and activity/gfxinfo services timed out or became unavailable. This is useful failure narrowing, but native picker, share-sheet, gesture, responsiveness, and native screen review still require a stable simulator or real device.

After that evidence, the app startup path was tightened so the initial render no longer statically imports the Excel/ZIP file tools, JPEG recognition pipeline, or Expo FileSystem helper module. `npm run test:native-contracts` now verifies those modules are loaded lazily from the relevant import/export/recognition workflows. This should reduce native cold-start pressure, but it is not itself native runtime validation; a stable simulator or real device still has to execute picker, share-sheet, gesture, responsiveness, and screen review cases.

The same release APK was then tried directly on `bead_count_api30_light` to avoid the API 35 system UI ANR path. The API 30 package service was available before install, and the APK push completed, but install failed during package manager execution with `cmd: Failure calling service package: Broken pipe (32)`. After the failure, `pm`/`cmd package` calls returned `cmd: Can't find service: package`, and the device moved into an offline/closed state during shutdown. Detailed evidence is saved under `docs/test-cases/native-runtime-api30-release/`. Native picker, share-sheet, gesture, responsiveness, and native screen review therefore still remain blocked on a stable simulator or real device.

After startup lazy-loading, a fresh current-source optimized x86_64 release APK was built from `/tmp/bead_count_prebuild_1785175504` and copied to `/tmp/bead_count_apks_optimized/app-release-optimized-x86_64.apk`. The build succeeded with `BUILD SUCCESSFUL in 1m 1s`, application id `com.anonymous.bead_count`, versionCode `1`, and APK size `28519447` bytes. The first API 35 optimized direct-start retry exited before adb reported a device. A wipe-data retry failed while loading emulator graphics dependencies with `Could not open libX11-xcb.so.1, give up`. Adding SDK local-libs to `LD_LIBRARY_PATH` allowed `libX11-xcb.so.1` to load and reached `emulator-5584 device` once, but that retry's `sys.boot_completed` stayed empty, the emulator disappeared from adb before install, and `adb install` failed with `device 'emulator-5584' not found` / `exit_code=255`. Detailed evidence for that failed retry is saved under `docs/test-cases/native-runtime-optimized-direct-start/`.

A later headless API 35 retry with SDK local-libs did get farther. `docs/test-cases/native-runtime-headless-direct-start/` records `emulator-5586` reaching `sys.boot_completed=1`, `adb install --no-streaming -r -t /tmp/bead_count_apks_optimized/app-release-optimized-x86_64.apk` returning `Success`, and `adb shell am start -W -n com.anonymous.bead_count/.MainActivity` returning `Status: ok`, `LaunchState: COLD`, `TotalTime: 12040`, and `WaitTime: 12304`. `dumpsys activity` and `dumpsys window` recorded `MainActivity` as resumed, visible, `firstWindowDrawn=true`, and current focus, and `pidof com.anonymous.bead_count` returned pid `2082`. This is a real native install/start breakthrough for the optimized APK.

The same headless direct-start evidence still does not complete native validation. `gfxinfo` recorded `Total frames rendered: 7`, `Janky frames: 7 (100.00%)`, and `50th percentile: 550ms`; `dumpsys window` still contained `Application Not Responding: com.android.systemui`; logcat showed system ANR pressure and CPU pressure with `com.anonymous.bead_count` present. A follow-up headless UI smoke attempt under `docs/test-cases/native-runtime-headless-ui-smoke/` reached `sys.boot_completed=1` and pushed the optimized APK, but install hung at `- waiting for device -`; the emulator log recorded timed-out internal adb shell `settings put` and multidisplay commands, and additional `adb shell getprop sys.boot_completed` status checks hung. The emulator was killed cleanly afterward. Native picker, share-sheet, gesture, responsiveness, UIAutomator, screenshot, tap-flow, and native screen review still remain blocked on stable native execution.

A narrower persisted-package probe then tried to avoid another install. `docs/test-cases/native-runtime-headless-persisted-ui-probe/` records `emulator-5590` reaching `sys.boot_completed=1`, `pm path com.anonymous.bead_count` returning the existing `/data/app/.../base.apk`, and reinstall being skipped because the package was already present. This did not produce app UI validation: `am start -W -n com.anonymous.bead_count/.MainActivity` returned `Error type 3` / `Activity class ... does not exist`, `pidof` found no app process, `dumpsys window` showed `com.android.settings/.FallbackHome`, `gfxinfo` timed out, and UIAutomator exited without an XML dump. The probe did capture a valid 720 x 1280 PNG screenshot, but it is a system/FallbackHome screen rather than usable bead_count UI. Native picker, share-sheet, gesture, responsiveness, and native screen review still remain blocked on stable native execution.

The latest recommended-port probe then removed the `5590` outside-range port variable by using `emulator-5582`. `docs/test-cases/native-runtime-headless-recommended-ui-probe/` records the optimized APK path and size, SDK local-libs, emulator startup logs, early adb/boot polling, and final status. The emulator used the recommended console/adb ports, but `sys.boot_completed` stayed empty and the probe did not reach install, direct activity start, screenshot, UIAutomator XML, tap-flow, picker, share-sheet, gesture, responsiveness, or native visual review. This keeps native validation blocked rather than passing.

A quick UI capture retry then targeted the earlier successful direct-start shape on `emulator-5586`. `docs/test-cases/native-runtime-headless-quick-ui-capture/` records `sys.boot_completed=1`, APK push followed by install timeout (`exit_code=124`), direct `am start` returning `Status: ok`, and a valid 720 x 1280 PNG screenshot of 42157 bytes. That is useful narrowing because the app activity start and native screenshot path both executed, but it is still not completion evidence: the screenshot is mostly dark transition/system UI rather than usable bead_count inventory UI, and UIAutomator XML, tap-flow, native picker, share-sheet, gesture, responsiveness, and manual visual review did not complete.

1. Patterns tab:
   - Import a clean grid pattern image on a native device or simulator.
   - Confirm the busy label appears during recognition.
   - Confirm result method/note is shown and recognized counts match the test image.

2. Data tab:
   - Import full backup into another account on a native device or simulator and verify inventory + patterns merge.

3. UI review:
   - Review saved screenshots for visual polish beyond automated assertions.
   - Web visual review is recorded in `docs/test-cases/web-visual-review-report.json`; native screen review is still pending.
   - Automated layout audit verifies no detected text overflow, low text contrast, undersized visible controls, or substantial interactive overlap on key Web screens.
   - Native contract verification confirms native picker/share/zoom code paths remain present, but does not replace device execution.
   - Verify native pinch-zoom and drag gesture feel on a real device; Web automation verifies the full-screen viewer opens and closes.
   - Verify native/mobile file picker and share sheets complete cleanly; Web automation verifies downloads and app-level completion notifications for export actions.

## Environment Notes

- Playwright Chromium initially failed because `libgbm.so.1` was missing. Installed system package `libgbm1` on 2026-07-27, which also resolved the earlier React Native DevTools shared-library error path for browser startup.
- Expo Web is still started outside Playwright `webServer` mode. `npm run test:web-run-report` manages a temporary default Expo Web server itself when `APP_URL` is unset, while direct `npm run test:web` still expects a reachable `APP_URL` or `http://localhost:8082`.
- `test-results/` and `playwright-report/` are ignored; stable screenshots and JSON reports are saved under `docs/test-cases/ui/`.

## External Pattern Cases

The automated test suite uses locally generated JPEG fixtures and downloaded real-world WebP fixtures.

Downloaded real-world fixtures:

- Source: `https://pixelbeads.org/patterns/cute-cat-perler-bead-pattern`
- Local image: `docs/test-cases/patterns/pixelbeads-cute-cat.webp`
- Metadata and expected counts: `docs/test-cases/patterns/pixelbeads-cute-cat.json`
- Source page summary: total beads 680, color count 15, grid size 28 x 32.
- Source: `https://pixelbeads.org/patterns/spongebob-perler-bead-pattern`
- Local image: `docs/test-cases/patterns/pixelbeads-spongebob.webp`
- Metadata and expected counts: `docs/test-cases/patterns/pixelbeads-spongebob.json`
- Source page summary: total beads 2420, color count 28, grid size 55 x 55.

These real fixtures are imported through the Web UI test path, where the browser normalizes WebP content before recognition. Native device import still needs direct simulator or real-device validation because the native path uses Expo image tooling and platform picker behavior.
