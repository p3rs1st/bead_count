# Bead Count Verification

Updated: 2026-07-27

## Objective Checklist

| Requirement | Current evidence | Status |
| --- | --- | --- |
| View inventory count | `App.tsx` renders inventory grid and total count; `scripts/verify-core.ts` verifies inventory delta results. | Covered by code + core test |
| Single-color add/delete inventory | `buildBeadDelta` + `applyDeltas`; core test checks add, decrement, and lower bound at zero. | Covered by core test |
| Batch add/delete inventory | `App.tsx` parses multi-line entries through `parseBatchDeltas`; `applyDeltas` is covered. | Partially covered; parser UI path still needs end-to-end UI test |
| Query a specific color | `App.tsx` query fields complete MARD/COCO and render count. | Code-inspected; UI test pending |
| Import pattern image | `App.tsx` uses `ImagePicker`, stores image, inserts recognizing pattern. | Code-inspected; device UI test pending |
| Recognize marked legend before grid colors | `scripts/verify-core.ts` generates a complete legend fixture and a conflicting grid fixture; `core-report.json` verifies `legend-usage` wins with F2=12, F3=8, F4=6, G1=4, H7=2. | Covered by core test |
| Grid RGB/color matching fallback | `scripts/verify-core.ts` generates a 10x10 JPEG grid and verifies `grid-color-count` returns F2=40, B2=30, C5=15. | Covered by core test |
| Show recognition method | `App.tsx` shows recognition status and recognition note; info panel documents the priority. | Code-inspected; UI screenshot pending |
| Switch accounts | `App.tsx` account tab updates `activeAccountId`; storage model keeps `dataByAccount`. | Code-inspected; UI test pending |
| Import/export account content | Core test verifies workbook export, backup zip manifest, pattern image inclusion, and import merge. | Covered by core test |
| No silent freeze on long actions | `App.tsx` uses `busy` labels for Excel import, inventory export, pattern selection/recognition, pattern export, backup import/export; recognition loops yield with `setTimeout(0)`. | Code-inspected; runtime performance test pending |
| Modern UI | Current UI uses restrained bottom tabs, compact controls, color swatches, safe areas, and readable contrast for inventory swatches. | Code-inspected; visual screenshot review pending |

## Automated Core Test

Command:

```bash
npm run typecheck
npm run test:core
```

Artifacts written by `npm run test:core`:

- `docs/test-cases/core-report.json`
- `docs/test-cases/patterns/generated-grid-pattern.jpg`
- `docs/test-cases/patterns/generated-legend-priority-pattern.jpg`
- `docs/test-cases/patterns/pixelbeads-cute-cat.webp`
- `docs/test-cases/patterns/pixelbeads-cute-cat.json`

Generated cases in `scripts/verify-core.ts`:

1. Inventory deltas:
   - Add by MARD: F2 +120.
   - Add by COCO only: F08 completes to B2 +80.
   - Delete below zero: A5 -15 clamps to 0.
   - Decrement existing stock: F2 -20 becomes 100.
   - Pattern shortage: B2 missing 20.

2. Workbook and backup data:
   - Inventory workbook contains all inventory colors and counts.
   - Pattern workbook contains recognized bead counts.
   - Backup zip contains `bead-count-backup.json`, account metadata, inventory, patterns, and a pattern image file.
   - Import merge preserves inventory and pattern records.

3. Pattern recognition:
   - Generates a local JPEG grid, 10 columns by 10 rows, no external service required.
   - Expected grid counts: F2 = 40, B2 = 30, C5 = 15.
   - White cells are intentionally left as paper and must not be counted.
   - Expected method: `grid-color-count`.
   - Generates a complete labeled legend image with F2 = 12, F3 = 8, F4 = 6, G1 = 4, H7 = 2.
   - Passes a conflicting grid image as fallback input and verifies the legend wins.
   - Expected priority method: `legend-usage`.

## Manual/UI Test Plan

These items still need a device, simulator, or browser run before final completion:

1. Inventory tab:
   - Create stock with one MARD code.
   - Create stock with one COCO code.
   - Apply a negative quantity and verify the count does not go below zero.
   - Paste a multi-line batch and verify every row changes.
   - Search by MARD and COCO and compare the displayed count.

2. Patterns tab:
   - Import a clean grid pattern image.
   - Confirm the busy label appears during recognition.
   - Confirm result method/note is shown and recognized counts match the test image.
   - Open detail modal, full-screen zoom, export pattern Excel, deduct, force deduct, rollback, and delete.

3. Data tab:
   - Export inventory Excel.
   - Export full backup.
   - Import full backup into another account and verify inventory + patterns merge.

4. Accounts tab:
   - Create a second account.
   - Switch between accounts and verify inventories do not bleed across accounts.

5. UI review:
   - Check common phone viewport sizes.
   - Verify text does not overlap in buttons, cards, tabs, modals, and inventory cells.
   - Verify long operations never leave the screen without feedback.

## External Pattern Cases

The current automated test uses locally generated JPEG pattern fixtures.

Downloaded real-world fixture:

- Source: `https://pixelbeads.org/patterns/cute-cat-perler-bead-pattern`
- Local image: `docs/test-cases/patterns/pixelbeads-cute-cat.webp`
- Metadata and expected counts: `docs/test-cases/patterns/pixelbeads-cute-cat.json`
- Source page summary: total beads 680, color count 15, grid size 28 x 32.

This real fixture is saved for manual/device import validation. Node automation does not currently parse WebP directly; the app's normal import flow should use Expo image tooling before recognition.
