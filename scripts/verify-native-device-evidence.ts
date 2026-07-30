import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

type RunResult = {
  command: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  stdoutTail: string[];
  stderrTail: string[];
};

type AdbDevice = {
  serial: string;
  state: string;
  raw: string;
};

type ArtifactInfo = {
  path: string;
  present: boolean;
  bytes: number;
  validPng?: boolean;
  validXml?: boolean;
  width?: number;
  height?: number;
  nodeCount?: number;
  textLikeAttributeCount?: number;
};

type NativeDeviceEvidenceReport = {
  generatedAt: string;
  sourceSnapshots: Array<{ file: string; sha256: string }>;
  passed: boolean;
  status: "blocked" | "evidence_collected";
  selectedSerial: string;
  adb: {
    adbExists: boolean;
    devices: AdbDevice[];
    onlineDeviceCount: number;
    commandArtifact: string;
  };
  app: {
    packageName: string;
    mainActivity: string;
    packageInstalled: boolean;
    mainActivityForeground: boolean;
    currentFocus?: string[];
    pidof?: string;
  };
  device?: {
    props: string[];
    wmSize: string[];
    wmDensity: string[];
  };
  evidenceArtifacts: Record<string, string>;
  caseNoteTemplates: Record<string, string>;
  screenshot?: ArtifactInfo;
  uiHierarchy?: ArtifactInfo;
  assessment: {
    deviceEvidenceReady: boolean;
    result:
      | "no_adb_device_online_for_native_device_evidence"
      | "adb_device_online_but_app_package_not_installed"
      | "adb_device_online_but_app_not_foreground"
      | "adb_device_online_but_screenshot_invalid"
      | "native_device_evidence_collected_manual_cases_still_required";
    reason: string;
  };
  manualCasesStillRequired: boolean;
  limitation: string;
};

type ManualCase = {
  id: string;
  title: string;
  fixtures: string[];
  steps: string[];
  expectedResults: string[];
  requiredEvidence: string[];
};

type ManualFixture = {
  id: string;
  path: string;
  required: boolean;
  purpose: string;
};

type ManualPlan = {
  fixtures: ManualFixture[];
  cases: ManualCase[];
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-device-evidence-report.json");
const DEVICE_EVIDENCE_DIR = path.join(ARTIFACT_DIR, "native-device-evidence");
const SDK_ROOT = "/data00/home/liucaiyu/Android/Sdk";
const ADB = path.join(SDK_ROOT, "platform-tools", "adb");
const PACKAGE_NAME = "com.anonymous.bead_count";
const MAIN_ACTIVITY = `${PACKAGE_NAME}/.MainActivity`;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const sourceSnapshotPaths = ["scripts/verify-native-device-evidence.ts", "docs/test-cases/manual-native-plan.json"] as const;
const requiredOutcomeNotesByCase: Record<string, string[]> = {
  "native-pattern-generated-grid": [
    "Recognition method observed, including grid-color-count if the case passed",
    "Recognized counts observed: F2=40, B2=30, and C5=15",
    "Busy state or reason it was too fast to capture",
    "Responsiveness notes during recognition",
  ],
  "native-pattern-downloaded-webp": [
    "Native picker WebP behavior",
    "User-visible success or failure state",
    "Whether any silent hang occurred",
    "Responsiveness notes during image normalization or recognition",
  ],
  "native-excel-import": [
    "Target inventory before Excel import",
    "Main Excel import completion notice and three processed bead colors",
    "Whether F2 +11, B2 +4, and C5 -2 were applied to the active account",
    "Whether missing, zero, and fractional Excel rows were ignored",
    "Whether the missing-amount workbook applied only the valid B2 +6 row",
    "Empty Excel import failure notice and unchanged inventory",
    "DocumentPicker behavior, busy labels, and responsiveness during Excel imports",
  ],
  "native-backup-import": [
    "Target account before import",
    "Backup import completion notice",
    "Imported inventory or pattern merge result",
    "Whether other accounts remained isolated",
    "Missing-pattern-image backup warning",
    "Whether the missing-image pattern detail remained available",
    "Whether the missing image zoom entry was disabled",
    "Dirty backup sanitization result",
    "Whether fractional, negative, unknown, invalid, or empty rows were filtered",
    "Whether the valid dirty backup pattern remained available",
    "Invalid non-ZIP backup unreadable-file failure notice and unchanged account data",
    "Corrupt-manifest backup parse failure notice and unchanged account data",
    "Missing-manifest backup failure notice and unchanged account data",
    "Incompatible-version backup failure notice and unchanged account data",
    "Incomplete backup failure notice",
    "Whether inventory, patterns, and active account stayed unchanged after the incomplete backup failure",
  ],
  "native-export-share-sheets": [
    "Inventory export result",
    "Backup export result",
    "Pattern export result",
    "Native share sheet behavior and completion notice after returning",
  ],
  "native-runtime-responsiveness": [
    "Recognition responsiveness",
    "Backup import responsiveness",
    "Backup export responsiveness",
    "Busy state, disabled conflicting buttons, completion or failure feedback, and observed delay",
  ],
  "native-zoom-gesture": [
    "Pinch zoom behavior",
    "Drag behavior while zoomed",
    "Close control usability",
    "Any native viewer clipping or overlap",
  ],
  "human-visual-review": [
    "Reviewer identity and review date",
    "Saved Web screenshot groups reviewed",
    "Native screens reviewed",
    "Visual pass/fail criteria including clipping, overlap, hidden controls, and long-action state clarity",
  ],
};

const tail = (text: string, lines = 20) => text.trim().split(/\r?\n/).filter(Boolean).slice(-lines);
const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));
const run = (command: string, timeout = 15000): RunResult => {
  const result = spawnSync("bash", ["-lc", command], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout,
    env: {
      ...process.env,
      ANDROID_HOME: SDK_ROOT,
      ANDROID_SDK_ROOT: SDK_ROOT,
    },
  });

  return {
    command,
    exitCode: result.status,
    signal: result.signal,
    stdout: result.stdout,
    stderr: result.stderr,
    stdoutTail: tail(result.stdout),
    stderrTail: tail(result.stderr),
  };
};

const shellQuote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`;
const runCommand = (command: string, args: string[], timeout = 15000): RunResult => {
  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout,
    env: {
      ...process.env,
      ANDROID_HOME: SDK_ROOT,
      ANDROID_SDK_ROOT: SDK_ROOT,
    },
  });

  return {
    command: [command, ...args.map((arg) => (/\s|;|\||&|>|<|\(|\)|'|"/.test(arg) ? shellQuote(arg) : arg))].join(" "),
    exitCode: result.status,
    signal: result.signal,
    stdout: result.stdout,
    stderr: result.stderr,
    stdoutTail: tail(result.stdout),
    stderrTail: tail(result.stderr),
  };
};

const fileFingerprintLines = (relativePath: string) => {
  const absolutePath = path.join(process.cwd(), relativePath);
  if (!existsSync(absolutePath)) {
    return ["outputBytes=0", "outputSha256=missing"];
  }
  return [`outputBytes=${statSync(absolutePath).size}`, `outputSha256=${sha256File(relativePath)}`];
};
const readJson = <T>(relativePath: string) => JSON.parse(readFileSync(path.join(process.cwd(), relativePath), "utf8")) as T;

const writeCommand = (fileName: string, result: RunResult, extraLines: string[] = []) => {
  const filePath = path.join(DEVICE_EVIDENCE_DIR, fileName);
  writeFileSync(
    filePath,
    [
      `$ ${result.command}`,
      `exitCode=${result.exitCode ?? "null"}`,
      `signal=${result.signal ?? "null"}`,
      ...extraLines,
      "",
      "stdout:",
      result.stdout.trim(),
      "",
      "stderr:",
      result.stderr.trim(),
      "",
    ].join("\n"),
  );
  return path.relative(process.cwd(), filePath);
};

const manualPlan = readJson<ManualPlan>("docs/test-cases/manual-native-plan.json");
const manualCaseById = new Map(manualPlan.cases.map((manualCase) => [manualCase.id, manualCase]));
const fixtureById = new Map(manualPlan.fixtures.map((fixture) => [fixture.id, fixture]));

const buildFixtureLines = (manualCase: ManualCase) => {
  if (manualCase.fixtures.length === 0) {
    return ["- None required by this manual case."];
  }

  return manualCase.fixtures.map((fixtureId) => {
    const fixture = fixtureById.get(fixtureId);
    assert(fixture, `${manualCase.id} references unknown fixture: ${fixtureId}`);
    return `- ${fixture.id}: ${fixture.path} (${fixture.purpose})`;
  });
};

const buildNotesTemplate = (manualCase: ManualCase, notes: string[]) =>
  [
    `Case: ${manualCase.id}`,
    `Title: ${manualCase.title}`,
    "Capture label: snapshot",
    "",
    "This is a template for real-device execution notes. Do not list this template as passed evidence.",
    `After executing the case, copy the completed observations into ${manualCase.id}-notes.txt and replace every TODO.`,
    "",
    "Tester: TODO",
    "Executed at: TODO ISO timestamp, for example 2026-07-30T10:15:00+08:00",
    "Environment: TODO Android device or stable emulator model, Android OS version, SDK level, adb serial, and app package com.anonymous.bead_count",
    "App build/source revision: TODO APK variant or source commit used for this native/manual run",
    "App source fingerprint: TODO copy the current value from docs/test-cases/manual-native-plan-report.json",
    "Evidence reviewed: TODO summary of the screenshots, UI hierarchy XML, status files, videos, gfxinfo, and logs used for this result",
    "",
    "Reviewed evidence files:",
    "- TODO: list the repo-relative screenshots, UI hierarchy XML, status files, videos, gfxinfo, and logs reviewed for this case.",
    "",
    "Required fixtures from plan:",
    ...buildFixtureLines(manualCase),
    "",
    "Required execution steps from plan:",
    ...manualCase.steps.map((item, index) => `- TODO: S${index + 1}: ${item}`),
    "",
    "Expected results from plan:",
    ...manualCase.expectedResults.map((item, index) => `- TODO: R${index + 1}: ${item}`),
    "",
    "Required evidence from plan:",
    ...manualCase.requiredEvidence.map((item, index) => `- TODO: E${index + 1}: ${item}`),
    "",
    "Required outcome notes:",
    ...notes.map((note) => `- TODO: ${note}`),
    "",
    "Observations:",
    "- TODO: replace this line with concrete native/manual observations before marking the case passed.",
    "",
  ].join("\n");

const writeCaseNoteTemplates = () =>
  Object.fromEntries(
    Object.entries(requiredOutcomeNotesByCase).map(([caseId, notes]) => {
      const manualCase = manualCaseById.get(caseId);
      assert(manualCase, `manual plan missing case for notes template: ${caseId}`);
      const filePath = path.join(DEVICE_EVIDENCE_DIR, `${caseId}-notes.template.txt`);
      writeFileSync(filePath, buildNotesTemplate(manualCase, notes));
      return [caseId, path.relative(process.cwd(), filePath)];
    }),
  );
const caseNoteTemplates = writeCaseNoteTemplates();

const parseAdbDevices = (output: string) =>
  output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("List of devices"))
    .map((line) => {
      const [serial = "unknown", state = "unknown"] = line.split(/\s+/);
      return { serial, state, raw: line };
    });

const safeReadText = (relativePath: string) => {
  const absolutePath = path.join(process.cwd(), relativePath);
  return existsSync(absolutePath) ? readFileSync(absolutePath, "utf8") : "";
};

const artifact = (relativePath: string) => {
  const absolutePath = path.join(process.cwd(), relativePath);
  return {
    path: relativePath,
    present: existsSync(absolutePath),
    bytes: existsSync(absolutePath) ? statSync(absolutePath).size : 0,
  };
};

const pngArtifact = (relativePath: string): ArtifactInfo => {
  const info = artifact(relativePath);
  if (!info.present || info.bytes < 24) {
    return { ...info, validPng: false };
  }

  const bytes = readFileSync(path.join(process.cwd(), relativePath));
  const validPng =
    bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE) &&
    bytes.subarray(12, 16).toString("ascii") === "IHDR";
  if (!validPng) {
    return { ...info, validPng: false };
  }

  return {
    ...info,
    validPng: true,
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
  };
};

const pngIsSubstantive = (info?: ArtifactInfo) =>
  Boolean(info?.present && info.bytes > 1024 && info.validPng && (info.width ?? 0) > 0 && (info.height ?? 0) > 0);

const uiHierarchyArtifact = (relativePath: string): ArtifactInfo => {
  const info = artifact(relativePath);
  if (!info.present || info.bytes === 0) {
    return { ...info, validXml: false };
  }
  const text = readFileSync(path.join(process.cwd(), relativePath), "utf8");
  const nodeCount = (text.match(/<node\b/g) ?? []).length;
  const textLikeAttributeCount = (text.match(/\b(?:text|content-desc|resource-id)="[^"]+"/g) ?? []).length;
  return {
    ...info,
    validXml: /^\s*<\?xml\b/.test(text) && /<hierarchy\b/.test(text) && nodeCount > 0,
    nodeCount,
    textLikeAttributeCount,
  };
};

const uiHierarchyIsSubstantive = (info?: ArtifactInfo) =>
  Boolean(info?.present && info.bytes > 256 && info.validXml && (info.nodeCount ?? 0) > 0);

mkdirSync(DEVICE_EVIDENCE_DIR, { recursive: true });

const adbExists = existsSync(ADB);
const adbDevicesResult = run(`${ADB} devices -l`);
const adbDevices = parseAdbDevices(adbDevicesResult.stdout);
const onlineDevices = adbDevices.filter((device) => device.state === "device");
const selectedSerial = process.env.ANDROID_SERIAL || onlineDevices[0]?.serial;
const commandArtifacts = {
  adbDevices: writeCommand("adb-devices.txt", adbDevicesResult),
};

const blockedReport: NativeDeviceEvidenceReport = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  status: "blocked",
  selectedSerial: selectedSerial ?? "",
  adb: {
    adbExists,
    devices: adbDevices,
    onlineDeviceCount: onlineDevices.length,
    commandArtifact: commandArtifacts.adbDevices,
  },
  app: {
    packageName: PACKAGE_NAME,
    mainActivity: MAIN_ACTIVITY,
    packageInstalled: false,
    mainActivityForeground: false,
  },
  evidenceArtifacts: commandArtifacts,
  caseNoteTemplates,
  assessment: {
    deviceEvidenceReady: false,
    result: "no_adb_device_online_for_native_device_evidence",
    reason: "No adb device is currently online, so native picker/share/gesture/manual evidence cannot be collected from this workstation.",
  },
  manualCasesStillRequired: true,
  limitation:
    "This collector only gathers device/runtime artifacts when a real device or stable emulator is already connected. It does not execute the manual native picker, share-sheet, gesture, responsiveness, or visual review cases by itself.",
};

let report: NativeDeviceEvidenceReport = blockedReport;

if (selectedSerial) {
  const adbPrefix = `${ADB} -s ${selectedSerial}`;
  const shell = (command: string, timeout = 15000) => runCommand(ADB, ["-s", selectedSerial, "shell", command], timeout);
  const deviceProps = shell("getprop ro.product.manufacturer; getprop ro.product.model; getprop ro.build.version.release; getprop ro.build.version.sdk; getprop ro.product.cpu.abi");
  const wmSize = shell("wm size");
  const wmDensity = shell("wm density");
  const packagePath = shell(`pm path ${PACKAGE_NAME}`);
  const resolveActivity = shell(`cmd package resolve-activity --brief ${PACKAGE_NAME}`, 15000);
  const currentFocus = shell("dumpsys window | grep -E 'mCurrentFocus|mFocusedApp' || true", 15000);
  const topActivity = shell("dumpsys activity top | head -120", 15000);
  const pidofApp = shell(`pidof ${PACKAGE_NAME} || true`, 10000);
  const logcat = run(`${adbPrefix} logcat -d -t 200 | grep -iE 'bead_count|ReactNativeJS|AndroidRuntime|ANR|FATAL' || true`, 15000);
  const screenshotPath = path.join(DEVICE_EVIDENCE_DIR, "current-screen.png");
  const screenshot = run(`${adbPrefix} exec-out screencap -p > ${screenshotPath}`, 20000);
  const packageInstalled = /^package:/m.test(packagePath.stdout);
  const mainActivityForeground = currentFocus.stdout.includes(PACKAGE_NAME) || topActivity.stdout.includes(PACKAGE_NAME);
  const screenshotRelativePath = path.relative(process.cwd(), screenshotPath);
  const screenshotArtifact = pngArtifact(screenshotRelativePath);
  const deviceUiHierarchyPath = "/sdcard/Download/bead-count-test-fixtures/current-ui.xml";
  const uiHierarchyPath = path.join(DEVICE_EVIDENCE_DIR, "current-ui.xml");
  const uiHierarchyRelativePath = path.relative(process.cwd(), uiHierarchyPath);
  shell(`rm -f ${deviceUiHierarchyPath}`, 5000);
  const uiDump = run(`${adbPrefix} shell uiautomator dump ${deviceUiHierarchyPath}`, 15000);
  const uiPull =
    uiDump.exitCode === 0
      ? run(`${adbPrefix} pull ${deviceUiHierarchyPath} ${uiHierarchyRelativePath}`, 15000)
      : {
          command: `${adbPrefix} pull ${deviceUiHierarchyPath} ${uiHierarchyRelativePath}`,
          exitCode: null,
          signal: null,
          stdout: "",
          stderr: "Skipped because uiautomator dump did not exit successfully.",
          stdoutTail: [],
          stderrTail: ["Skipped because uiautomator dump did not exit successfully."],
        };
  const uiHierarchy = uiHierarchyArtifact(uiHierarchyRelativePath);
  const deviceEvidenceReady =
    packageInstalled && mainActivityForeground && pngIsSubstantive(screenshotArtifact) && uiHierarchyIsSubstantive(uiHierarchy);
  const blockedResult = !packageInstalled
    ? "adb_device_online_but_app_package_not_installed"
    : !mainActivityForeground
      ? "adb_device_online_but_app_not_foreground"
      : "adb_device_online_but_screenshot_invalid";

  const richArtifacts = {
    ...commandArtifacts,
    deviceProps: writeCommand("device-props.txt", deviceProps),
    wmSize: writeCommand("wm-size.txt", wmSize),
    wmDensity: writeCommand("wm-density.txt", wmDensity),
    packagePath: writeCommand("pm-path.txt", packagePath),
    resolveActivity: writeCommand("resolve-activity.txt", resolveActivity),
    currentFocus: writeCommand("current-focus.txt", currentFocus),
    topActivity: writeCommand("activity-top.txt", topActivity),
    pidofApp: writeCommand("pidof-app.txt", pidofApp),
    logcat: writeCommand("logcat-app-tail.txt", logcat),
    screenshotStatus: writeCommand("screenshot-status.txt", screenshot, fileFingerprintLines(screenshotRelativePath)),
    screenshot: screenshotRelativePath,
    uiHierarchyStatus: writeCommand(
      "ui-hierarchy-status.txt",
      uiDump,
      [
        `$ ${uiPull.command}`,
        `pullExitCode=${uiPull.exitCode ?? "null"}`,
        `pullSignal=${uiPull.signal ?? "null"}`,
        ...fileFingerprintLines(uiHierarchyRelativePath),
        "",
        "pull stdout:",
        uiPull.stdout.trim(),
        "",
        "pull stderr:",
        uiPull.stderr.trim(),
      ],
    ),
    uiHierarchy: uiHierarchyRelativePath,
  };

  report = {
    generatedAt: new Date().toISOString(),
    sourceSnapshots: buildSourceSnapshots(),
    passed: true,
    status: deviceEvidenceReady ? "evidence_collected" : "blocked",
    selectedSerial,
    adb: {
      adbExists,
      devices: adbDevices,
      onlineDeviceCount: onlineDevices.length,
      commandArtifact: commandArtifacts.adbDevices,
    },
    app: {
      packageName: PACKAGE_NAME,
      mainActivity: MAIN_ACTIVITY,
      packageInstalled,
      mainActivityForeground,
      currentFocus: currentFocus.stdoutTail,
      pidof: pidofApp.stdout.trim(),
    },
    device: {
      props: deviceProps.stdoutTail,
      wmSize: wmSize.stdoutTail,
      wmDensity: wmDensity.stdoutTail,
    },
    evidenceArtifacts: richArtifacts,
    caseNoteTemplates,
    screenshot: screenshotArtifact,
    uiHierarchy,
    assessment: {
      deviceEvidenceReady,
      result: deviceEvidenceReady ? "native_device_evidence_collected_manual_cases_still_required" : blockedResult,
      reason: deviceEvidenceReady
        ? "A native target is online, the app package is installed, the app is foregrounded, and a valid screenshot was collected. Manual picker, share-sheet, gesture, responsiveness, and visual results still need to be executed and recorded."
        : !packageInstalled
          ? `A native target is online (${selectedSerial}), but ${PACKAGE_NAME} is not installed, so app-specific manual evidence cannot start yet.`
          : !mainActivityForeground
            ? `A native target is online (${selectedSerial}) and ${PACKAGE_NAME} is installed, but the app is not foregrounded, so app-specific manual evidence cannot start yet.`
            : !uiHierarchyIsSubstantive(uiHierarchy)
              ? `A native target is online (${selectedSerial}) and ${PACKAGE_NAME} is installed and foregrounded, but the collected UI hierarchy XML is not valid or substantive.`
              : `A native target is online (${selectedSerial}) and ${PACKAGE_NAME} is installed and foregrounded, but the collected screenshot is not a valid substantive PNG.`,
    },
    manualCasesStillRequired: true,
    limitation:
      "This collector captures environment, package, foreground, screenshot, and log artifacts only. It does not execute the manual native picker, share-sheet, gesture, responsiveness, or visual review cases by itself.",
  };
}

assert.equal(report.passed, true, "native device evidence report must be generated");
assert.equal(report.adb.adbExists, true, "native device evidence collector must find adb");
assert(report.evidenceArtifacts.adbDevices, "native device evidence collector must save adb device output");
assert.equal(
  Object.keys(report.caseNoteTemplates).length,
  Object.keys(requiredOutcomeNotesByCase).length,
  "native device evidence collector must write every case notes template",
);
for (const [caseId, templatePath] of Object.entries(report.caseNoteTemplates)) {
  assert(templatePath.endsWith(`${caseId}-notes.template.txt`), `${caseId} notes template must not masquerade as passed evidence`);
  assert(existsSync(path.join(process.cwd(), templatePath)), `${caseId} notes template was not written`);
  const templateText = readFileSync(path.join(process.cwd(), templatePath), "utf8");
  assert(templateText.includes("Do not list this template as passed evidence"), `${caseId} template must keep evidence boundary explicit`);
  assert(templateText.includes("Evidence reviewed:"), `${caseId} template must include evidence reviewed summary`);
  assert(templateText.includes("Reviewed evidence files:"), `${caseId} template must include reviewed evidence section`);
  assert(templateText.includes("ISO timestamp"), `${caseId} template must request an ISO-like execution timestamp`);
  assert(templateText.includes("Android OS version"), `${caseId} template must request native OS version`);
  assert(templateText.includes("SDK level"), `${caseId} template must request native SDK level`);
  assert(templateText.includes("adb serial"), `${caseId} template must request adb serial`);
  assert(templateText.includes("app package com.anonymous.bead_count"), `${caseId} template must request the app package name`);
  assert(templateText.includes("App build/source revision:"), `${caseId} template must request app build/source revision`);
  assert(templateText.includes("App source fingerprint:"), `${caseId} template must request app source fingerprint`);
  assert(templateText.includes("E1:"), `${caseId} template must include E-numbered required evidence prompts`);
  assert(templateText.includes("S1:"), `${caseId} template must include S-numbered step prompts`);
  assert(templateText.includes("R1:"), `${caseId} template must include R-numbered expected result prompts`);
  assert(templateText.includes(`${caseId}-notes.txt`), `${caseId} template must point to the real notes evidence name`);
}
assert.equal(report.manualCasesStillRequired, true, "device evidence collection must not replace manual native cases");
assert(
  /does not execute the manual native picker/.test(report.limitation),
  "native device evidence limitation must keep manual execution gap explicit",
);
if (report.status === "evidence_collected") {
  assert(report.selectedSerial, "collected device evidence must record selected serial");
  assert.equal(report.app.packageInstalled, true, "collected evidence must have app package installed");
  assert.equal(report.app.mainActivityForeground, true, "collected evidence must have app foregrounded");
  assert.equal(report.assessment.deviceEvidenceReady, true, "collected evidence must be marked device-ready");
  const collectedScreenshot = report.screenshot;
  assert(collectedScreenshot?.present, "collected device evidence must save a screenshot");
  assert(collectedScreenshot.bytes > 1024, "collected device screenshot must be non-empty");
  assert.equal(collectedScreenshot.validPng, true, "collected device screenshot must be a valid PNG");
  assert((collectedScreenshot.width ?? 0) > 0, "collected device screenshot must have a positive width");
  assert((collectedScreenshot.height ?? 0) > 0, "collected device screenshot must have a positive height");
  assert(uiHierarchyIsSubstantive(report.uiHierarchy), "collected device evidence must save a substantive UI hierarchy XML");
  assert(report.evidenceArtifacts.uiHierarchyStatus, "collected device evidence must include a UI hierarchy status artifact");
} else {
  assert(
    report.assessment.result === "no_adb_device_online_for_native_device_evidence" ||
      report.assessment.result === "adb_device_online_but_app_package_not_installed" ||
      report.assessment.result === "adb_device_online_but_app_not_foreground" ||
      report.assessment.result === "adb_device_online_but_screenshot_invalid",
    "blocked native device evidence result is unexpected",
  );
  assert.equal(report.assessment.deviceEvidenceReady, false, "blocked native device evidence must not be ready");
}

const completionAudit = safeReadText("docs/test-cases/completion-audit-report.json");
assert(
  /"completionAchieved": false/.test(completionAudit),
  "native device evidence collector should be run while completion remains blocked",
);

writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Native device evidence generated: ${report.assessment.result}.`);
