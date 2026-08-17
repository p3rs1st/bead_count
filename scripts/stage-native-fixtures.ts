import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type RunResult = {
  command: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
};

type Fixture = {
  id: string;
  localPath: string;
  deviceFileName: string;
  purpose: string;
};

type NativeRerunGate = {
  status: "native_target_signal_available" | "blocked_until_new_native_target_signal";
  shouldRepeatBlockedNativeAttempts: boolean;
  hasOnlineAdbDevice: boolean;
  hasHardwareAcceleratedEmulator: boolean;
  acceptableNewSignals: string[];
  reason: string;
};

type NativeUnblockerReport = {
  passed: boolean;
  rerunGate: NativeRerunGate;
};

type ManualNativePlan = {
  fixtures: Array<{
    id: string;
    path: string;
    required: boolean;
  }>;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-fixture-staging-report.json");
const NATIVE_UNBLOCKER_REPORT_PATH = path.join(ARTIFACT_DIR, "native-unblocker-report.json");
const MANUAL_NATIVE_PLAN_PATH = path.join(ARTIFACT_DIR, "manual-native-plan.json");
const DEFAULT_SDK_ROOT = "/data00/home/liucaiyu/Android/Sdk";
const resolveSdkRoot = () => {
  if (process.env.ANDROID_SDK_ROOT) {
    return { root: process.env.ANDROID_SDK_ROOT, source: "ANDROID_SDK_ROOT" as const };
  }
  if (process.env.ANDROID_HOME) {
    return { root: process.env.ANDROID_HOME, source: "ANDROID_HOME" as const };
  }
  return { root: DEFAULT_SDK_ROOT, source: "default" as const };
};
const resolvedSdk = resolveSdkRoot();
const SDK_ROOT = resolvedSdk.root;
const ADB = path.join(SDK_ROOT, "platform-tools", "adb");
const DEVICE_DIR = "/sdcard/Download/bead-count-test-fixtures";
const sourceSnapshotPaths = [
  "scripts/stage-native-fixtures.ts",
  "scripts/stableGeneratedReport.ts",
  "docs/test-cases/native-unblocker-report.json",
  "docs/test-cases/manual-native-plan.json",
] as const;

const fixtures: Fixture[] = [
  {
    id: "generated-grid-pattern",
    localPath: "docs/test-cases/patterns/generated-grid-pattern.jpg",
    deviceFileName: "generated-grid-pattern.jpg",
    purpose: "Native ImagePicker generated grid JPEG fixture.",
  },
  {
    id: "pixelbeads-cute-cat-webp",
    localPath: "docs/test-cases/patterns/pixelbeads-cute-cat.webp",
    deviceFileName: "pixelbeads-cute-cat.webp",
    purpose: "Native ImagePicker downloaded Pixelbeads WebP fixture.",
  },
  {
    id: "pixelbeads-spongebob-webp",
    localPath: "docs/test-cases/patterns/pixelbeads-spongebob.webp",
    deviceFileName: "pixelbeads-spongebob.webp",
    purpose: "Native ImagePicker second downloaded Pixelbeads WebP fixture.",
  },
  {
    id: "web-import-deltas",
    localPath: "docs/test-cases/ui/web-import-deltas.xlsx",
    deviceFileName: "web-import-deltas.xlsx",
    purpose: "Native DocumentPicker Excel delta import fixture.",
  },
  {
    id: "web-missing-amount-deltas",
    localPath: "docs/test-cases/ui/web-missing-amount-deltas.xlsx",
    deviceFileName: "web-missing-amount-deltas.xlsx",
    purpose: "Native DocumentPicker Excel import row-filtering fixture.",
  },
  {
    id: "web-empty-deltas",
    localPath: "docs/test-cases/ui/web-empty-deltas.xlsx",
    deviceFileName: "web-empty-deltas.xlsx",
    purpose: "Native DocumentPicker empty Excel import failure fixture.",
  },
  {
    id: "web-import-backup",
    localPath: "docs/test-cases/ui/web-import-backup.zip",
    deviceFileName: "web-import-backup.zip",
    purpose: "Native DocumentPicker backup ZIP fixture.",
  },
  {
    id: "web-incomplete-backup",
    localPath: "docs/test-cases/ui/web-incomplete-backup.zip",
    deviceFileName: "web-incomplete-backup.zip",
    purpose: "Native DocumentPicker incomplete backup ZIP error fixture.",
  },
  {
    id: "web-missing-pattern-image-backup",
    localPath: "docs/test-cases/ui/web-missing-pattern-image-backup.zip",
    deviceFileName: "web-missing-pattern-image-backup.zip",
    purpose: "Native DocumentPicker partial pattern-image restore warning fixture.",
  },
  {
    id: "web-malformed-pattern-image-map-backup",
    localPath: "docs/test-cases/ui/web-malformed-pattern-image-map-backup.zip",
    deviceFileName: "web-malformed-pattern-image-map-backup.zip",
    purpose: "Native DocumentPicker malformed pattern-image mapping restore warning fixture.",
  },
  {
    id: "web-dirty-backup",
    localPath: "docs/test-cases/ui/web-dirty-backup.zip",
    deviceFileName: "web-dirty-backup.zip",
    purpose: "Native DocumentPicker backup sanitization fixture.",
  },
  {
    id: "web-invalid-backup",
    localPath: "docs/test-cases/ui/web-invalid-backup.zip",
    deviceFileName: "web-invalid-backup.zip",
    purpose: "Native DocumentPicker unreadable-backup error fixture.",
  },
  {
    id: "web-corrupt-manifest-backup",
    localPath: "docs/test-cases/ui/web-corrupt-manifest-backup.zip",
    deviceFileName: "web-corrupt-manifest-backup.zip",
    purpose: "Native DocumentPicker corrupt manifest error fixture.",
  },
  {
    id: "web-missing-manifest-backup",
    localPath: "docs/test-cases/ui/web-missing-manifest-backup.zip",
    deviceFileName: "web-missing-manifest-backup.zip",
    purpose: "Native DocumentPicker missing manifest error fixture.",
  },
  {
    id: "web-incompatible-backup",
    localPath: "docs/test-cases/ui/web-incompatible-backup.zip",
    deviceFileName: "web-incompatible-backup.zip",
    purpose: "Native DocumentPicker incompatible backup error fixture.",
  },
];

const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));
const shellQuote = (value: string) => `'${value.replace(/'/g, "'\\''")}'`;
const commandString = (command: string, args: string[]) =>
  [command, ...args.map((arg) => (/\s|;|\||&|>|<|\(|\)|'|"/.test(arg) ? shellQuote(arg) : arg))].join(" ");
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
    command: commandString(command, args),
    exitCode: result.status,
    signal: result.signal,
    stdout: result.stdout,
    stderr: result.stderr,
  };
};
const tail = (text: string, lines = 20) => text.trim().split(/\r?\n/).filter(Boolean).slice(-lines);
const parseOnlineDevices = (output: string) =>
  output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("List of devices"))
    .map((line) => {
      const [serial = "", state = ""] = line.split(/\s+/);
      return { serial, state, raw: line };
    })
    .filter((device) => device.state === "device");
const readJson = <T>(filePath: string) => JSON.parse(readFileSync(filePath, "utf8")) as T;
assert(existsSync(NATIVE_UNBLOCKER_REPORT_PATH), "native-unblocker-report.json is missing");
assert(existsSync(MANUAL_NATIVE_PLAN_PATH), "manual-native-plan.json is missing");
const nativeUnblockerReport = readJson<NativeUnblockerReport>(NATIVE_UNBLOCKER_REPORT_PATH);
const manualNativePlan = readJson<ManualNativePlan>(MANUAL_NATIVE_PLAN_PATH);
const nativeRerunGate = nativeUnblockerReport.rerunGate;
assert.equal(nativeUnblockerReport.passed, true, "native fixture staging requires a passing native unblocker report");
assert.equal(
  nativeRerunGate.shouldRepeatBlockedNativeAttempts,
  nativeRerunGate.status === "native_target_signal_available",
  "native fixture staging rerun flag must follow current target availability",
);
assert(
  nativeRerunGate.status === "native_target_signal_available"
    ? /native\/manual capture sequence can be attempted/.test(nativeRerunGate.reason)
    : /Do not repeat prior blocked/.test(nativeRerunGate.reason),
  "native fixture staging requires a rerun gate reason that matches current target availability",
);

const visualOnlyManualFixtureId = "saved-web-screenshots";
const fixtureIds = fixtures.map((fixture) => fixture.id);
const planFixtureIds = manualNativePlan.fixtures.map((fixture) => fixture.id);
assert.equal(new Set(fixtureIds).size, fixtureIds.length, "native fixture staging ids must be unique");
assert.equal(new Set(planFixtureIds).size, planFixtureIds.length, "manual native plan fixture ids must be unique");
const stageablePlanFixtures = manualNativePlan.fixtures.filter((fixture) => fixture.id !== visualOnlyManualFixtureId);
const visualOnlyFixture = manualNativePlan.fixtures.find((fixture) => fixture.id === visualOnlyManualFixtureId);
assert(visualOnlyFixture, "manual native plan must keep saved web screenshots as a visual-only fixture");
assert.equal(
  visualOnlyFixture.path,
  "docs/test-cases/ui",
  "manual native plan visual-only fixture path changed unexpectedly",
);
assert.deepEqual(
  stageablePlanFixtures.map((fixture) => fixture.id),
  fixtureIds,
  "native fixture staging must track every stageable manual native plan fixture in plan order",
);
for (const planFixture of stageablePlanFixtures) {
  assert.equal(planFixture.required, true, `${planFixture.id} manual native plan fixture must remain required`);
  const stagingFixture = fixtures.find((fixture) => fixture.id === planFixture.id);
  assert(stagingFixture, `${planFixture.id} is missing from native fixture staging`);
  assert.equal(stagingFixture.localPath, planFixture.path, `${planFixture.id} staging path must match manual native plan`);
}

const fixtureStatus = fixtures.map((fixture) => {
  const absolutePath = path.join(process.cwd(), fixture.localPath);
  return {
    ...fixture,
    present: existsSync(absolutePath),
    bytes: existsSync(absolutePath) ? statSync(absolutePath).size : 0,
    sha256: existsSync(absolutePath) ? sha256File(fixture.localPath) : "",
    devicePath: `${DEVICE_DIR}/${fixture.deviceFileName}`,
  };
});

mkdirSync(ARTIFACT_DIR, { recursive: true });

const adbExists = existsSync(ADB);
const adbDevices = adbExists ? runCommand(ADB, ["devices", "-l"]) : runCommand("printf", ["adb missing\n"]);
const onlineDevices = adbExists ? parseOnlineDevices(adbDevices.stdout) : [];
const selectedSerial = process.env.ANDROID_SERIAL || onlineDevices[0]?.serial || "";
const missingFixtures = fixtureStatus.filter((fixture) => !fixture.present || fixture.bytes <= 0);
const pushResults: Array<{
  id: string;
  devicePath: string;
  exitCode: number | null;
  stdoutTail: string[];
  stderrTail: string[];
}> = [];

let mkdirResult: RunResult | undefined;
let status: "blocked" | "staged" = "blocked";
let result:
  | "adb_missing_for_native_fixture_staging"
  | "no_adb_device_online_for_native_fixture_staging"
  | "missing_local_native_fixture"
  | "native_fixtures_staged_to_device";
let reason = "";

if (!adbExists) {
  result = "adb_missing_for_native_fixture_staging";
  reason = "adb is not available, so native fixture files cannot be staged to a device.";
} else if (missingFixtures.length > 0) {
  result = "missing_local_native_fixture";
  reason = `Required local fixture files are missing or empty: ${missingFixtures.map((fixture) => fixture.localPath).join(", ")}`;
} else if (!selectedSerial) {
  result = "no_adb_device_online_for_native_fixture_staging";
  reason = "No adb device is currently online, so native fixture files were not pushed.";
} else {
  mkdirResult = runCommand(ADB, ["-s", selectedSerial, "shell", "mkdir", "-p", DEVICE_DIR], 15000);
  for (const fixture of fixtureStatus) {
    const push = runCommand(ADB, ["-s", selectedSerial, "push", fixture.localPath, fixture.devicePath], 30000);
    pushResults.push({
      id: fixture.id,
      devicePath: fixture.devicePath,
      exitCode: push.exitCode,
      stdoutTail: tail(push.stdout),
      stderrTail: tail(push.stderr),
    });
  }
  const failedPushes = pushResults.filter((push) => push.exitCode !== 0);
  status = mkdirResult.exitCode === 0 && failedPushes.length === 0 ? "staged" : "blocked";
  result = status === "staged" ? "native_fixtures_staged_to_device" : "no_adb_device_online_for_native_fixture_staging";
  reason =
    status === "staged"
      ? `Native fixture files were pushed to ${DEVICE_DIR} on ${selectedSerial}. Manual picker cases still need execution.`
      : `A device was selected (${selectedSerial}), but fixture staging failed.`;
}

let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  status,
  rerunGate: nativeRerunGate,
  androidSdk: {
    root: SDK_ROOT,
    rootSource: resolvedSdk.source,
    defaultRoot: DEFAULT_SDK_ROOT,
    adbPath: ADB,
    adbExists,
  },
  adb: {
    adbExists,
    onlineDeviceCount: onlineDevices.length,
    selectedSerial,
    devicesTail: tail(adbDevices.stdout),
  },
  localFixtures: fixtureStatus,
  deviceDirectory: DEVICE_DIR,
  mkdir: mkdirResult
    ? {
        exitCode: mkdirResult.exitCode,
        stdoutTail: tail(mkdirResult.stdout),
        stderrTail: tail(mkdirResult.stderr),
      }
    : undefined,
  pushResults,
  assessment: {
    fixturesReadyOnDevice: status === "staged",
    result,
    reason,
  },
  manualCasesStillRequired: true,
  limitation:
    "This staging helper only copies test fixtures to a connected Android target. It does not execute native picker, document picker, share-sheet, gesture, responsiveness, or visual-review cases.",
};

assert.equal(report.passed, true, "native fixture staging report must be generated");
assert.equal(report.androidSdk.adbExists, true, "native fixture staging must find the configured adb binary");
assert(
  ["ANDROID_SDK_ROOT", "ANDROID_HOME", "default"].includes(report.androidSdk.rootSource),
  "native fixture staging must record the Android SDK root source",
);
assert.equal(report.androidSdk.defaultRoot, DEFAULT_SDK_ROOT, "native fixture staging must record the default Android SDK root");
assert.deepEqual(report.rerunGate, nativeUnblockerReport.rerunGate, "native fixture staging rerun gate must match native unblocker report");
assert.equal(
  report.rerunGate.shouldRepeatBlockedNativeAttempts,
  report.rerunGate.status === "native_target_signal_available",
  "native fixture staging report rerun flag must follow current target availability",
);
assert.equal(report.localFixtures.length, fixtures.length, "native fixture staging must track every required fixture");
assert.deepEqual(missingFixtures, [], "native fixture staging local fixtures must exist before reporting");
assert.equal(report.manualCasesStillRequired, true, "fixture staging must not replace manual native cases");
assert(
  /does not execute native picker/.test(report.limitation),
  "native fixture staging limitation must keep manual execution gap explicit",
);
if (report.status === "staged") {
  assert(report.adb.selectedSerial, "staged fixtures must record selected serial");
  assert(report.pushResults.length === fixtures.length, "staged fixtures must record every push result");
  assert(report.pushResults.every((push) => push.exitCode === 0), "staged fixtures must have successful push results");
}

report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Native rerun gate: ${report.rerunGate.status}`);
console.log(`Repeat blocked native attempts: ${String(report.rerunGate.shouldRepeatBlockedNativeAttempts)}`);
console.log(`Native rerun gate reason: ${report.rerunGate.reason}`);
console.log("Acceptable new native target signals:");
for (const signal of report.rerunGate.acceptableNewSignals) {
  console.log(`- ${signal}`);
}
console.log(`Native fixture staging generated: ${report.assessment.result}.`);
