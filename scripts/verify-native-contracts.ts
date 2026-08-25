import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-contract-report.json");
const sourceSnapshotPaths = [
  "scripts/verify-native-contracts.ts",
  "scripts/stableGeneratedReport.ts",
  "App.tsx",
  "src/lib/files.ts",
  "src/lib/inventory.ts",
  "src/lib/storage.ts",
  "docs/verification.md",
] as const;

const readSource = (filePath: string) => readFileSync(path.join(process.cwd(), filePath), "utf8");
const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));

const appSource = readSource("App.tsx");
const filesSource = readSource("src/lib/files.ts");
const inventorySource = readSource("src/lib/inventory.ts");
const storageSource = readSource("src/lib/storage.ts");
const verificationSource = readSource("docs/verification.md");

const checks = [
  {
    name: "startup defers file and recognition tools",
    file: "App.tsx",
    assertion: "App startup uses dynamic imports for Excel, backup, recognition, and native picker helpers instead of static heavy-module imports",
    pass: !/from ['"]\.\/src\/lib\/files['"]/.test(appSource) &&
      !/from ['"]\.\/src\/lib\/patternRecognition['"]/.test(appSource) &&
      !/import \* as DocumentPicker from ['"]expo-document-picker['"]/.test(appSource) &&
      !/import \* as ImagePicker from ['"]expo-image-picker['"]/.test(appSource) &&
      /const loadFileTools = \(\) => import\(['"]\.\/src\/lib\/files['"]\)/.test(appSource) &&
      /const loadRecognitionTools = \(\) => import\(['"]\.\/src\/lib\/patternRecognition['"]\)/.test(appSource) &&
      /const loadDocumentPicker = \(\) => import\(['"]expo-document-picker['"]\)/.test(appSource) &&
      /const loadImagePicker = \(\) => import\(['"]expo-image-picker['"]\)/.test(appSource),
  },
  {
    name: "startup defers Expo FileSystem",
    file: "src/lib/storage.ts",
    assertion: "Account state helpers can load without a top-level expo-file-system import, normalize and save large persisted state with cooperative yields, and fail clearly when no writable native file directory exists",
    pass: !/import \* as FileSystem from ['"]expo-file-system\/legacy['"]/.test(storageSource) &&
      /const loadFileSystem = \(\) => import\(['"]expo-file-system\/legacy['"]\)/.test(storageSource) &&
      /const writableFileRoot = \(FileSystem: Awaited<ReturnType<typeof loadFileSystem>>\) =>/.test(storageSource) &&
      /throw new Error\("当前设备没有可写文件目录，请稍后重试或换用支持文件存储的设备。"\)/.test(storageSource) &&
      /writeTextFile[\s\S]*?const target = `\$\{writableFileRoot\(FileSystem\)\}\$\{fileName\}`/.test(storageSource) &&
      /writeBase64File[\s\S]*?const target = `\$\{writableFileRoot\(FileSystem\)\}\$\{fileName\}`/.test(storageSource) &&
      /const ensurePatternDirForFileSystem = async \(FileSystem: Awaited<ReturnType<typeof loadFileSystem>>\) =>[\s\S]*?const patternDir = `\$\{writableFileRoot\(FileSystem\)\}patterns\/`/.test(storageSource) &&
      /copyPatternImage[\s\S]*?const patternDir = await ensurePatternDirForFileSystem\(FileSystem\)[\s\S]*?const target = `\$\{patternDir\}\$\{createId\("pattern_img"\)\}\.\$\{normalizedExt\}`[\s\S]*?FileSystem\.copyAsync/.test(storageSource) &&
      /export const safeRestoredPatternImageFileName = \(fileName: string\) =>[\s\S]*?return "pattern\.jpg";[\s\S]*?writePatternImageBase64[\s\S]*?const patternDir = await ensurePatternDirForFileSystem\(FileSystem\)[\s\S]*?const safeName = `\$\{createId\("pattern_restore"\)\}_\$\{safeRestoredPatternImageFileName\(fileName\)\}`[\s\S]*?const target = `\$\{patternDir\}\$\{safeName\}`[\s\S]*?FileSystem\.writeAsStringAsync/.test(storageSource) &&
      /const waitForStorageFileYield = \(\) => new Promise<void>\(\(resolve\) => setTimeout\(resolve, 0\)\)/.test(storageSource) &&
      /copyPatternImage[\s\S]*?await waitForStorageFileYield\(\)[\s\S]*?FileSystem\.copyAsync[\s\S]*?await waitForStorageFileYield\(\)/.test(storageSource) &&
      /readFileAsBase64[\s\S]*?await waitForStorageFileYield\(\)[\s\S]*?FileSystem\.readAsStringAsync[\s\S]*?await waitForStorageFileYield\(\)/.test(storageSource) &&
      /writeTextFile[\s\S]*?await waitForStorageFileYield\(\)[\s\S]*?FileSystem\.writeAsStringAsync[\s\S]*?await waitForStorageFileYield\(\)/.test(storageSource) &&
      /writeBase64File[\s\S]*?await waitForStorageFileYield\(\)[\s\S]*?FileSystem\.writeAsStringAsync[\s\S]*?await waitForStorageFileYield\(\)/.test(storageSource) &&
      /writePatternImageBase64[\s\S]*?await waitForStorageFileYield\(\)[\s\S]*?FileSystem\.writeAsStringAsync[\s\S]*?await waitForStorageFileYield\(\)/.test(storageSource) &&
      !/copyPatternImage[\s\S]*?return uri;/.test(storageSource) &&
      /const waitForStorageNormalizeYield = \(\) => new Promise<void>\(\(resolve\) => setTimeout\(resolve, 0\)\)/.test(storageSource) &&
      /normalizeAppStateResponsive[\s\S]*?storageNormalizeYieldInterval[\s\S]*?await waitForStorageNormalizeYield\(\)/.test(storageSource) &&
      /inventory: await sanitizeInventoryResponsive\(rawInventory\)/.test(storageSource) &&
      /patterns: await sanitizePatternsResponsive\(rawPatterns\)/.test(storageSource) &&
      /const waitForStorageParseYield = \(\) => new Promise<void>\(\(resolve\) => setTimeout\(resolve, 0\)\)/.test(storageSource) &&
      /loadState[\s\S]*?await waitForStorageParseYield\(\)[\s\S]*?const parsed = JSON\.parse\(raw\) as AppState[\s\S]*?await waitForStorageParseYield\(\)[\s\S]*?const normalized = await normalizeAppStateResponsive\(parsed\)/.test(storageSource) &&
      /const waitForStorageSaveYield = \(\) => new Promise<void>\(\(resolve\) => setTimeout\(resolve, 0\)\)/.test(storageSource) &&
      /export const saveState = async \(state: AppState\) => \{[\s\S]*?await waitForStorageSaveYield\(\)[\s\S]*?const serializedState = JSON\.stringify\(state\)[\s\S]*?await waitForStorageSaveYield\(\)[\s\S]*?AsyncStorage\.setItem\(STORAGE_KEY, serializedState\)/.test(storageSource),
  },
  {
    name: "native Excel import uses DocumentPicker",
    file: "App.tsx",
    assertion: "DocumentPicker.getDocumentAsync is lazy-loaded and the non-Web Excel import branch validates the returned asset before parsing",
    pass: /const firstPickedAsset = \(assets: PickedAsset\[\] \| null \| undefined, target: string\): PickedAsset & \{ uri: string \}/.test(appSource) &&
      /const onImportExcel[\s\S]*?isWeb[\s\S]*?const DocumentPicker = await loadDocumentPicker\(\)[\s\S]*?DocumentPicker\.getDocumentAsync[\s\S]*?parseExcelDeltas\(firstPickedAsset\(file\.assets, 'Excel 导入'\)\.uri\)/.test(appSource),
  },
  {
    name: "web Excel import bypasses Expo FileSystem",
    file: "App.tsx",
    assertion: "Web Excel import reads browser base64 and calls parseExcelDeltasBase64Responsive",
    pass: /pickBrowserFileAsBase64\('\.xlsx,[\s\S]*?parseExcelDeltasBase64Responsive\(browserFile\.base64\)/.test(appSource),
  },
  {
    name: "native pattern import uses ImagePicker",
    file: "App.tsx",
    assertion: "Pattern import lazy-loads ImagePicker for native devices and validates the returned image asset before copying",
    pass: /const ImagePicker = await loadImagePicker\(\)[\s\S]*?ImagePicker\.launchImageLibraryAsync\([\s\S]*?mediaTypes: 'images'[\s\S]*?const asset = firstPickedAsset\(result\.assets, '图纸导入'\)[\s\S]*?copyPatternImage\(asset\.uri, ext\)/.test(appSource) &&
      !/ImagePicker\.MediaTypeOptions/.test(appSource),
  },
  {
    name: "native JPEG recognition preserves original bytes",
    file: "src/lib/patternRecognition.ts",
    assertion: "Native URI recognition tries direct JPEG decode before falling back to ImageManipulator normalization",
    pass: /let sourceBase64 = await readFileAsBase64\(uri\)[\s\S]*?try \{[\s\S]*?sourceImage = decodeJpegPixels\(sourceBase64\)[\s\S]*?\} catch \{[\s\S]*?manipulateAsync\([\s\S]*?format: SaveFormat\.JPEG[\s\S]*?sourceImage = decodeJpegPixels\(sourceBase64\)/.test(readSource("src/lib/patternRecognition.ts")),
  },
  {
    name: "web pattern import bypasses Expo image picker",
    file: "App.tsx",
    assertion: "Web pattern import reads browser images, yields around browser canvas conversion, and recognizes JPEG base64 with a downscaled body image for non-JPEG picker formats",
    pass: /const waitForBrowserImageTaskYield = \(\) => new Promise<void>\(\(resolve\) => setTimeout\(resolve, 0\)\)/.test(appSource) &&
      /browserImageToJpeg[\s\S]*?targetWidth\?: number[\s\S]*?image\.onload = async \(\) =>[\s\S]*?const scale = targetWidth && sourceWidth > targetWidth \? targetWidth \/ sourceWidth : 1[\s\S]*?context\.drawImage\(image, 0, 0, canvas\.width, canvas\.height\)[\s\S]*?canvas\.toDataURL\('image\/jpeg', 0\.95\)[\s\S]*?await waitForBrowserImageTaskYield\(\)/.test(appSource) &&
      /pickBrowserFileAsBase64\('image\/\*'\)[\s\S]*?browserImageToJpeg\(browserFile\.dataUri\)[\s\S]*?recognitionBodyBase64 = \(await browserImageToJpeg\(browserFile\.dataUri, 720\)\)\.base64[\s\S]*?recognizePatternImageBase64\(recognitionBase64, recognitionBodyBase64 \|\| recognitionBase64\)/.test(appSource),
  },
  {
    name: "native backup import uses DocumentPicker",
    file: "App.tsx",
    assertion: "Backup import lazy-loads DocumentPicker for native ZIP restore and validates the returned asset before parsing",
    pass: /const onImportBackup[\s\S]*?const DocumentPicker = await loadDocumentPicker\(\)[\s\S]*?DocumentPicker\.getDocumentAsync\([\s\S]*?application\/zip[\s\S]*?parseBackupZip\(firstPickedAsset\(file\.assets, '完整备份导入'\)\.uri\)/.test(appSource),
  },
  {
    name: "web backup import bypasses Expo FileSystem",
    file: "App.tsx",
    assertion: "Web backup import reads browser ZIP base64 and calls parseBackupZipBase64",
    pass: /pickBrowserFileAsBase64\('\.zip,[\s\S]*?parseBackupZipBase64\(backupFile\.base64\)/.test(appSource),
  },
  {
    name: "native exports use share sheet",
    file: "src/lib/files.ts",
    assertion: "Native export fallback writes files, calls expo-sharing, and reports unavailable share sheets as errors",
    pass: /export const shareFile = async \(uri: string\)[\s\S]*?import\("expo-sharing"\)[\s\S]*?if \(!\(await Sharing\.isAvailableAsync\(\)\)\) \{[\s\S]*?throw new Error\("当前设备不支持系统分享面板，请稍后重试或换用支持分享的设备。"\)[\s\S]*?Sharing\.shareAsync\(uri\)/.test(filesSource),
  },
  {
    name: "web exports use browser downloads",
    file: "src/lib/files.ts",
    assertion: "Web export path creates a Blob URL and clicks a download anchor",
    pass: /downloadBase64InBrowser[\s\S]*?new Blob\(\[bytes\][\s\S]*?document\.createElement\("a"\)[\s\S]*?anchor\.click\(\)/.test(filesSource),
  },
  {
    name: "zoom viewer keeps Android gesture support",
    file: "App.tsx",
    assertion: "ZoomableImage uses PanResponder scale and offset state, double-tap zoom, drag while zoomed, and an elevated close button instead of Android-unreliable ScrollView maximumZoomScale",
    pass: /import \{[\s\S]*?PanResponder[\s\S]*?\} from 'react-native'/.test(appSource) &&
      /const minPatternZoomScale = 1/.test(appSource) &&
      /const maxPatternZoomScale = 5/.test(appSource) &&
      /function ZoomableImage[\s\S]*?const \[scale, setScale\] = useState\(minPatternZoomScale\)/.test(appSource) &&
      /const \[offset, setOffset\] = useState\(\{ x: 0, y: 0 \}\)/.test(appSource) &&
      /PanResponder\.create\([\s\S]*?onStartShouldSetPanResponder[\s\S]*?event\.nativeEvent\.touches\.length >= 2[\s\S]*?onPanResponderMove[\s\S]*?updateScaleAndOffset/.test(appSource) &&
      /const onDoubleTapZoom = \(\) =>[\s\S]*?updateScaleAndOffset\(2\.25, \{ x: 0, y: 0 \}\)/.test(appSource) &&
      /const zoomableImageAccessibilityHint =[\s\S]*?双击可在放大和原始大小之间切换；双指缩放，放大后拖动查看细节。/.test(appSource) &&
      /accessibilityHint=\{zoomableImageAccessibilityHint\}/.test(appSource) &&
      /transform: \[[\s\S]*?\{ translateX: offset\.x \}[\s\S]*?\{ translateY: offset\.y \}[\s\S]*?\{ scale \}[\s\S]*?\]/.test(appSource) &&
      /hitSlop=\{\{ top: 18, right: 18, bottom: 18, left: 18 \}\}/.test(appSource) &&
      /zoomHeader: \{[\s\S]*?zIndex: 10,[\s\S]*?elevation: 10/.test(appSource) &&
      /zoomCloseButton: \{[\s\S]*?zIndex: 11,[\s\S]*?elevation: 11/.test(appSource),
  },
  {
    name: "recognition yields during heavy loops",
    file: "src/lib/patternRecognition.ts",
    assertion: "Recognition code contains cooperative yieldToUI helper",
    pass: /const yieldToUI = \(\) => new Promise<void>\(\(resolve\) => setTimeout\(resolve, 0\)\)/.test(readSource("src/lib/patternRecognition.ts")),
  },
  {
    name: "file operations yield during heavy import and export work",
    file: "src/lib/files.ts, src/lib/inventory.ts, App.tsx",
    assertion: "Excel parsing, workbook export, browser download conversion, backup ZIP, backup restore prep, account, backup, and pattern-export summary prep, inventory delta application, and pattern-list saves include cooperative task yields",
    pass: /const waitForFileTaskYield = \(\) => new Promise<void>\(\(resolve\) => setTimeout\(resolve, 0\)\)/.test(filesSource) &&
      /parseExcelDeltasBase64WithRowYield[\s\S]*?XLSX\.read[\s\S]*?sheet_to_json[\s\S]*?index % fileTaskRowYieldInterval === 0[\s\S]*?await waitForFileTaskYield\(\)/.test(filesSource) &&
      /parseExcelDeltasBase64Responsive[\s\S]*?return parseExcelDeltasBase64WithRowYield\(base64\)/.test(filesSource) &&
      /downloadBase64InBrowser[\s\S]*?index % 65536 === 0[\s\S]*?await waitForFileTaskYield\(\)/.test(filesSource) &&
      /createInventoryWorkbookResponsive[\s\S]*?fileTaskRowYieldInterval[\s\S]*?await waitForFileTaskYield\(\)[\s\S]*?XLSX\.write/.test(filesSource) &&
      /createPatternWorkbookResponsive[\s\S]*?fileTaskRowYieldInterval[\s\S]*?await waitForFileTaskYield\(\)[\s\S]*?XLSX\.write/.test(filesSource) &&
      /exportInventoryExcel[\s\S]*?await onProgress\?\.\("生成库存表"\)[\s\S]*?await createInventoryWorkbookResponsive[\s\S]*?await onProgress\?\.\("准备库存文件"\)[\s\S]*?await onProgress\?\.\("保存库存文件"\)[\s\S]*?await onProgress\?\.\("分享库存文件"\)/.test(filesSource) &&
      /exportPatternExcel[\s\S]*?await onProgress\?\.\("生成图纸表"\)[\s\S]*?await createPatternWorkbookResponsive[\s\S]*?await onProgress\?\.\("准备图纸文件"\)[\s\S]*?await onProgress\?\.\("保存图纸文件"\)[\s\S]*?await onProgress\?\.\("分享图纸文件"\)/.test(filesSource) &&
      /stringifyBackupManifestResponsive[\s\S]*?stringifyJsonArrayResponsive\(data\.inventory[\s\S]*?await waitForFileTaskYield\(\)[\s\S]*?stringifyJsonArrayResponsive\(data\.patterns, stringifyPatternResponsive\)[\s\S]*?await waitForFileTaskYield\(\)[\s\S]*?stringifyRecordResponsive\(patternImages\)/.test(filesSource) &&
      /createBackupZipBase64[\s\S]*?const zipFileOptions = \{[\s\S]*?options\?\.entryDate \? \{ date: options\.entryDate \} : \{\}[\s\S]*?createFolders: false[\s\S]*?\}[\s\S]*?const patternCount = data\.patterns\.length[\s\S]*?await onProgress\?\.\(`打包图纸 0\/\$\{patternCount\}`\)[\s\S]*?let packedPatternCount = 0[\s\S]*?for \(const pattern of data\.patterns\)[\s\S]*?await waitForFileTaskYield\(\)[\s\S]*?packedPatternCount \+= 1[\s\S]*?await onProgress\?\.\(`打包图纸 \$\{packedPatternCount\}\/\$\{patternCount\}`\)[\s\S]*?options\?\.exportedAt \?\? new Date\(\)\.toISOString\(\)[\s\S]*?zip\.file\("bead-count-backup\.json", manifest, zipFileOptions\)[\s\S]*?zip\.generateAsync/.test(filesSource) &&
      /buildBackupZip[\s\S]*?await onProgress\?\.\("打包备份"\)[\s\S]*?await onProgress\?\.\("准备备份文件"\)[\s\S]*?await onProgress\?\.\("保存备份"\)[\s\S]*?await onProgress\?\.\("分享备份"\)/.test(filesSource) &&
      /parseBackupZipBase64[\s\S]*?await waitForFileTaskYield\(\)[\s\S]*?JSZip\.loadAsync/.test(filesSource) &&
      /sanitizeImportedDataWithRowYield[\s\S]*?importedInventory\.length[\s\S]*?index % fileTaskRowYieldInterval === 0[\s\S]*?importedPatterns\.length[\s\S]*?sanitizePattern/.test(filesSource) &&
      /sanitizeImportedDataResponsive[\s\S]*?return sanitizeImportedDataWithRowYield\(imported\)/.test(filesSource) &&
      /onImportBackup[\s\S]*?await setBusyStage\('整理备份', \{ delay: 'file' \}\)[\s\S]*?sanitizeImportedDataResponsive\(manifest\.data\)/.test(appSource) &&
      /const waitForInventoryTaskYield = \(\) => new Promise<void>\(\(resolve\) => setTimeout\(resolve, 0\)\)/.test(inventorySource) &&
      /mergeValidDeltasResponsive[\s\S]*?deltas\.length[\s\S]*?await waitForInventoryTaskYield\(\)/.test(inventorySource) &&
      /applyDeltasResponsive[\s\S]*?sanitizeInventoryResponsive\(inventory\)[\s\S]*?const mergedDeltas = await mergeValidDeltasResponsive\(deltas\)[\s\S]*?mergedDeltas\.length[\s\S]*?await waitForInventoryTaskYield\(\)/.test(inventorySource) &&
      /buildPatternDeductDeltasResponsive[\s\S]*?sortPatternBeadsByMard\(pattern\.beads\)[\s\S]*?await waitForInventoryTaskYield\(\)/.test(inventorySource) &&
      /patternRollbackDeltasResponsive[\s\S]*?await sanitizeDeductedDeltasResponsive\(pattern\.deductedDeltas, pattern\.beads\)[\s\S]*?await waitForInventoryTaskYield\(\)/.test(inventorySource) &&
      /applyInventoryDeltas[\s\S]*?await applyDeltasResponsive\(currentData\.inventory, deltas\)/.test(appSource) &&
      /deductPattern[\s\S]*?await buildPatternDeductDeltasResponsive\(pattern, currentData\.inventory, force\)[\s\S]*?await applyDeltasResponsive\(currentData\.inventory, deductedDeltas\)/.test(appSource) &&
      /rollbackPattern[\s\S]*?await patternRollbackDeltasResponsive\(pattern\)[\s\S]*?await applyDeltasResponsive\(currentData\.inventory, rollbackDeltas\)/.test(appSource) &&
      /onImportBackup[\s\S]*?await applyDeltasResponsive\(currentData\.inventory, importedInventoryDeltas\)/.test(appSource) &&
      /const waitForBackupImportMergeYield = \(\) => new Promise<void>\(\(resolve\) => setTimeout\(resolve, 0\)\)/.test(appSource) &&
      /buildImportedInventoryDeltasResponsive[\s\S]*?backupImportMergeYieldInterval[\s\S]*?await waitForBackupImportMergeYield\(\)/.test(appSource) &&
      /totalInventoryBeadsResponsive[\s\S]*?backupImportMergeYieldInterval[\s\S]*?await waitForBackupImportMergeYield\(\)/.test(appSource) &&
      /totalPatternsBeadsResponsive[\s\S]*?backupImportMergeYieldInterval[\s\S]*?await waitForBackupImportMergeYield\(\)/.test(appSource) &&
      /summarizeAccountDataResponsive[\s\S]*?await totalInventoryBeadsResponsive\(data\.inventory\)[\s\S]*?await totalPatternsBeadsResponsive\(data\.patterns\)/.test(appSource) &&
      /mergeBackupImportPatternsResponsive[\s\S]*?backupImportMergeYieldInterval[\s\S]*?mergedPatternTotal[\s\S]*?await waitForBackupImportMergeYield\(\)/.test(appSource) &&
      /onExportBackup[\s\S]*?await buildBackupZip\(activeAccount, activeData[\s\S]*?await summarizeAccountDataResponsive\(activeData\)[\s\S]*?notify\('导出完整数据备份完成'/.test(appSource) &&
      /onExportPattern[\s\S]*?await exportPatternExcel\(pattern, \(label\) => setBusyStage\(label, \{ delay: 'file' \}\)\)[\s\S]*?const patternTotal = await totalPatternsBeadsResponsive\(\[pattern\]\)[\s\S]*?notify\('导出图纸 Excel 完成'/.test(appSource) &&
      /switchAccount[\s\S]*?await runBusy\('整理账号'[\s\S]*?await summarizeAccountDataResponsive\(currentData\)[\s\S]*?await runBusy\('保存账号'[\s\S]*?await summarizeAccountDataResponsive\(targetData\)/.test(appSource) &&
      /onImportBackup[\s\S]*?await buildImportedInventoryDeltasResponsive\(imported\.inventory\)[\s\S]*?await mergeBackupImportPatternsResponsive\(restoredPatterns, currentData\.patterns\)[\s\S]*?await totalInventoryBeadsResponsive\(mergedInventory\)/.test(appSource) &&
      /const waitForPatternListTaskYield = \(\) => new Promise<void>\(\(resolve\) => setTimeout\(resolve, 0\)\)/.test(appSource) &&
      /replacePatternByIdResponsive[\s\S]*?patternListTaskYieldInterval[\s\S]*?await waitForPatternListTaskYield\(\)/.test(appSource) &&
      /removePatternByIdResponsive[\s\S]*?patternListTaskYieldInterval[\s\S]*?await waitForPatternListTaskYield\(\)/.test(appSource) &&
      /onImportPattern[\s\S]*?replacePatternByIdResponsive\(currentAccountData\.patterns, patternId[\s\S]*?replacePatternByIdResponsive\(currentData\.patterns, importedPatternId/.test(appSource) &&
      /deductPattern[\s\S]*?replacePatternByIdResponsive\(currentData\.patterns, pattern\.id[\s\S]*?rollbackPattern[\s\S]*?replacePatternByIdResponsive\(currentData\.patterns, pattern\.id/.test(appSource) &&
      /rerunPatternRecognition[\s\S]*?replacePatternByIdResponsive\(currentAccountData\.patterns, pattern\.id[\s\S]*?replacePatternByIdResponsive\(latestAccountData\.patterns, pattern\.id[\s\S]*?replacePatternByIdResponsive\(currentAccountData\.patterns, pattern\.id, \(\) => pattern\)/.test(appSource) &&
      /confirmDeletePattern[\s\S]*?removePatternByIdResponsive\(currentData\.patterns, pattern\.id\)[\s\S]*?const patternTotal = await totalPatternsBeadsResponsive\(\[pattern\]\)[\s\S]*?notify\('图纸已删除'/.test(appSource),
  },
  {
    name: "manual native verification remains documented",
    file: "docs/verification.md",
    assertion: "Verification docs still distinguish native device validation from Web automation",
    pass: /These items still need a device, simulator, or direct manual run before final completion/.test(verificationSource) &&
      /native pinch-zoom and drag gesture feel/.test(verificationSource) &&
      /native\/mobile file picker and share sheets/.test(verificationSource),
  },
];

const failed = checks.filter((check) => !check.pass);
assert.deepEqual(failed, [], `Native contract checks failed: ${failed.map((check) => check.name).join(", ")}`);

mkdirSync(ARTIFACT_DIR, { recursive: true });
const completionBoundary = {
  isCompletionEvidence: false,
  staticContractOnly: true,
  launchesApp: false,
  runsPicker: false,
  runsShareSheet: false,
  testsGestures: false,
  observesRuntimeResponsiveness: false,
  recordsManualCaseEvidence: false,
  requiresRealNativeManualEvidence: true,
  requiresZeroBlockerCompletionAudit: true,
  blockedUntil:
    "A real device or stable simulator executes native picker, share-sheet, gesture, responsiveness, and visual-review cases, result apply succeeds, and completion audit has zero blockers.",
};
let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  checkedCount: checks.length,
  checks,
  completionBoundary,
  limitation: "This is a static contract check for native code paths. It does not replace simulator or real-device picker, share-sheet, or gesture validation.",
};

report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
assert.equal(report.completionBoundary.isCompletionEvidence, false, "native contract report must not be completion evidence");
assert.equal(report.completionBoundary.staticContractOnly, true, "native contract report must identify static-only coverage");
assert.equal(report.completionBoundary.launchesApp, false, "native contract report must not claim app launch");
assert.equal(report.completionBoundary.runsPicker, false, "native contract report must not claim picker execution");
assert.equal(report.completionBoundary.recordsManualCaseEvidence, false, "native contract report must not record native/manual case evidence");
assert.equal(
  report.completionBoundary.requiresZeroBlockerCompletionAudit,
  true,
  "native contract report must require the final zero-blocker completion audit",
);
assert(
  /completion audit has zero blockers/.test(report.completionBoundary.blockedUntil),
  "native contract completion boundary must point to the zero-blocker audit",
);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Native contract verification passed: ${checks.length} checks.`);
