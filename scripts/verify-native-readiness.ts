import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type CommandCheck = {
  name: string;
  available: boolean;
  path?: string;
  version?: string;
  note?: string;
  source?: "PATH" | "candidate";
};

type AndroidSdkCandidate = {
  path: string;
  source: string;
  exists: boolean;
  adbPath: string;
  adbExists: boolean;
  emulatorPath: string;
  emulatorExists: boolean;
};

type NativeRerunGate = {
  status: "native_target_signal_available" | "blocked_until_new_native_target_signal";
  shouldRepeatBlockedNativeAttempts: boolean;
  hasOnlineAdbDevice: boolean;
  hasHardwareAcceleratedEmulator: boolean;
  acceptableNewSignals: string[];
  reason: string;
};

type StaleSourceOnlyCapture = {
  gate: "STALE_SOURCE_ONLY=1";
  source: string;
  caseIds: string[];
  caseCount: number;
  commandCount: number;
  dryRunCommand: string;
  executionPreflightCommand: string;
  interactiveExecutionCommand: string;
  continuousExecutionCommand: string;
  rule: string;
};

type CaseNextStepSummary = {
  caseCount: number;
  blockedCaseCount: number;
  readyCaseCount: number;
  candidateCheckStatus: string;
  completionEvidence: boolean;
  rows: Array<{
    id: string;
    category: string;
    readyForResultEntry: string;
    nextCaptureCommand: string;
    canonicalNotesFile: string;
    candidateCheckStatus: string;
    candidateBlockedWhileCaseReports: string;
    candidateCheckBlockedReason: string;
    captureManifestInvalidArtifactCount: number;
    requiredFieldCount: number;
    evidenceToListCount: number;
  }>;
};

type FingerprintEvidence = {
  path: string;
  kind: string;
  fingerprints: string[];
  current: boolean;
};

type NativeManualEvidenceGapsReport = {
  status: string;
  appSourceFingerprint: {
    algorithm: "sha256";
    value: string;
    staleEvidenceCount: number;
  };
  totals: {
    missingEvidence: number;
    staleAppSourceFingerprintEvidence: number;
  };
  caseGaps: Array<{
    id: string;
    category: string;
    readyForResultEntry: string;
    nextCaptureCommand: string;
    notesTemplate: string;
    candidateCheckStatus: string;
    candidateBlockedWhileCaseReports: string;
    candidateCheckBlockedReason: string;
    appSourceFingerprintEvidence: {
      currentFingerprint: string;
      currentEvidenceCount: number;
      staleEvidenceCount: number;
      staleEvidence: FingerprintEvidence[];
    };
  }>;
  manualCasesStillRequired: boolean;
  limitation: string;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-readiness-report.json");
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
const sourceSnapshotPaths = [
  "scripts/verify-native-readiness.ts",
  "scripts/stableGeneratedReport.ts",
  "package.json",
  "docs/test-cases/manual-native-plan.json",
  "docs/test-cases/manual-native-plan-report.json",
  "docs/test-cases/android-emulator-probe-report.json",
  "docs/test-cases/native-manual-execution-queue-report.json",
  "docs/test-cases/native-manual-next-actions-report.json",
  "docs/test-cases/native-manual-result-candidate-init-report.json",
  "docs/test-cases/native-manual-result-entry-checklist-report.json",
] as const;

const readJson = <T>(relativePath: string) => JSON.parse(readFileSync(path.join(process.cwd(), relativePath), "utf8")) as T;
const fileExists = (relativePath: string) => existsSync(path.join(process.cwd(), relativePath));
const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));
const run = (cmd: string, args: string[]) =>
  spawnSync(cmd, args, {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 15000,
  });
const findLocalLibDirectories = (root: string): string[] => {
  if (!existsSync(root)) {
    return [];
  }

  const matches: string[] = [];
  const visit = (dir: string) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) {
        continue;
      }
      const child = path.join(dir, entry.name);
      if (child.includes(`${path.sep}usr${path.sep}lib${path.sep}x86_64-linux-gnu`)) {
        matches.push(child);
      }
      visit(child);
    }
  };

  visit(root);
  return matches;
};
const androidSdkLocalLibraryPath = (sdkRoot: string) => {
  return findLocalLibDirectories(path.join(sdkRoot, "local-libs")).join(":");
};

const commandPath = (name: string) => {
  for (const directory of (process.env.PATH ?? "").split(path.delimiter)) {
    if (!directory) {
      continue;
    }
    const candidatePath = path.join(directory, name);
    if (executableExists(candidatePath)) {
      return candidatePath;
    }
  }
  return undefined;
};

const firstLine = (value: string) => value.split(/\r?\n/).map((line) => line.trim()).find(Boolean);

const executableExists = (filePath: string) => {
  try {
    return existsSync(filePath);
  } catch {
    return false;
  }
};

const runToolVersion = (toolPath: string, versionArgs: string[], env?: Record<string, string>) => {
  const versionResult = spawnSync(toolPath, versionArgs, {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 15000,
    env: env ? { ...process.env, ...env } : process.env,
  });
  return {
    version: firstLine(`${versionResult.stdout}${versionResult.stderr}`),
    status: versionResult.status,
  };
};

const checkCommand = (name: string, versionArgs?: string[], candidatePath?: string): CommandCheck => {
  const resolvedPath = commandPath(name);
  const toolPath = resolvedPath ?? candidatePath;
  if (!toolPath) {
    return {
      name,
      available: false,
      note: "Command is not available on PATH.",
    };
  }

  const check: CommandCheck = {
    name,
    available: true,
    path: toolPath,
    source: resolvedPath ? "PATH" : "candidate",
  };

  if (versionArgs) {
    const emulatorSdkRoot = name === "emulator" && candidatePath ? path.resolve(candidatePath, "..", "..") : "";
    const localLibs = emulatorSdkRoot ? androidSdkLocalLibraryPath(emulatorSdkRoot) : "";
    const versionResult = runToolVersion(
      toolPath,
      versionArgs,
      localLibs ? { LD_LIBRARY_PATH: [localLibs, process.env.LD_LIBRARY_PATH].filter(Boolean).join(":") } : undefined,
    );
    check.version = versionResult.version;
    if (versionResult.status !== 0) {
      check.note = `Version command exited with status ${versionResult.status}.`;
    }
  }
  if (!resolvedPath && candidatePath) {
    check.note = "Command is not on PATH, but a candidate executable was found in an Android SDK directory.";
  }

  return check;
};

const checkNpxExpo = (): CommandCheck => {
  const npxPath = commandPath("npx");
  if (!npxPath) {
    return {
      name: "npx expo",
      available: false,
      note: "npx is not available, so the local Expo CLI cannot be started from this shell.",
    };
  }

  const result = run("npx", ["expo", "--version"]);
  return {
    name: "npx expo",
    available: result.status === 0,
    path: npxPath,
    version: firstLine(`${result.stdout}${result.stderr}`),
    note:
      result.status === 0
        ? "Local Expo CLI is invokable through npx."
        : `npx expo --version exited with status ${result.status}.`,
  };
};

const checkAdbDevices = (adb: CommandCheck) => {
  const adbPath = adb.path ?? "adb";
  if (!adb.available) {
    return {
      checked: false,
      connectedDeviceCount: 0,
      devices: [] as string[],
      note: "adb is not available, so Android device enumeration was skipped.",
    };
  }

  const result = run(adbPath, ["devices"]);
  const lines = result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("List of devices"));
  const devices = lines.filter((line) => /\tdevice$/.test(line));
  return {
    checked: true,
    connectedDeviceCount: devices.length,
    devices,
    note:
      devices.length > 0
        ? "At least one Android device is visible to adb."
        : "No adb-connected Android device is visible.",
  };
};

const homeDir = process.env.HOME ?? "";
const rawAndroidSdkCandidates = [
  { path: resolvedSdk.root, source: resolvedSdk.source },
  { path: process.env.ANDROID_HOME, source: "ANDROID_HOME" },
  { path: process.env.ANDROID_SDK_ROOT, source: "ANDROID_SDK_ROOT" },
  { path: homeDir ? path.join(homeDir, "Android", "Sdk") : undefined, source: "$HOME/Android/Sdk" },
  { path: homeDir ? path.join(homeDir, "Library", "Android", "sdk") : undefined, source: "$HOME/Library/Android/sdk" },
  { path: "/opt/android-sdk", source: "/opt/android-sdk" },
  { path: "/usr/lib/android-sdk", source: "/usr/lib/android-sdk" },
  { path: DEFAULT_SDK_ROOT, source: "default" },
];
const seenSdkPaths = new Set<string>();
const androidSdkCandidates: AndroidSdkCandidate[] = rawAndroidSdkCandidates
  .filter((candidate): candidate is { path: string; source: string } => Boolean(candidate.path))
  .filter((candidate) => {
    if (seenSdkPaths.has(candidate.path)) {
      return false;
    }
    seenSdkPaths.add(candidate.path);
    return true;
  })
  .map((candidate) => {
    const adbPath = path.join(candidate.path, "platform-tools", "adb");
    const emulatorPath = path.join(candidate.path, "emulator", "emulator");
    return {
      path: candidate.path,
      source: candidate.source,
      exists: existsSync(candidate.path),
      adbPath,
      adbExists: executableExists(adbPath),
      emulatorPath,
      emulatorExists: executableExists(emulatorPath),
    };
  });
const firstAdbCandidate = androidSdkCandidates.find((candidate) => candidate.adbExists)?.adbPath;
const firstEmulatorCandidate = androidSdkCandidates.find((candidate) => candidate.emulatorExists)?.emulatorPath;
const preferredAndroidSdk = {
  root: resolvedSdk.root,
  rootSource: resolvedSdk.source,
  defaultRoot: DEFAULT_SDK_ROOT,
  adbPath: path.join(resolvedSdk.root, "platform-tools", "adb"),
  adbExists: executableExists(path.join(resolvedSdk.root, "platform-tools", "adb")),
  emulatorPath: path.join(resolvedSdk.root, "emulator", "emulator"),
  emulatorExists: executableExists(path.join(resolvedSdk.root, "emulator", "emulator")),
  localLibsPath: path.join(resolvedSdk.root, "local-libs"),
  localLibsPresent: existsSync(path.join(resolvedSdk.root, "local-libs")),
};
assert(
  ["ANDROID_SDK_ROOT", "ANDROID_HOME", "default"].includes(preferredAndroidSdk.rootSource),
  "native readiness preferred Android SDK source must use a supported source label",
);
assert.equal(
  preferredAndroidSdk.defaultRoot,
  DEFAULT_SDK_ROOT,
  "native readiness preferred Android SDK must report the canonical default root",
);
assert.equal(
  androidSdkCandidates[0]?.path,
  preferredAndroidSdk.root,
  "native readiness Android SDK candidate list must start with the resolved preferred root",
);
assert.equal(
  androidSdkCandidates[0]?.source,
  preferredAndroidSdk.rootSource,
  "native readiness Android SDK candidate list must preserve the preferred root source",
);
assert(
  androidSdkCandidates.some(
    (candidate) => candidate.path === preferredAndroidSdk.root && candidate.source === preferredAndroidSdk.rootSource,
  ),
  "native readiness Android SDK candidates must include the preferred SDK root",
);

const packageJson = readJson<{
  dependencies: Record<string, string>;
  scripts: Record<string, string>;
}>("package.json");
const manualPlan = readJson<{
  cases: Array<{ id: string; category: string; required: boolean }>;
  fixtures: Array<{ id: string; path: string; required: boolean }>;
}>("docs/test-cases/manual-native-plan.json");
const manualPlanReport = readJson<{
  appSourceFingerprint: {
    algorithm: "sha256";
    value: string;
    files: string[];
  };
  manualCompletionAchieved: boolean;
}>("docs/test-cases/manual-native-plan-report.json");
const nativeManualExecutionQueueReport = readJson<{
  status: string;
  totals: {
    caseCount: number;
    missingEvidence: number;
    missingRequiredEvidence: number;
    missingRequiredSteps: number;
    missingExpectedResults: number;
    missingRequiredOutcomeNotes: number;
    captureCommandCount: number;
  };
  captureEvidenceManifestSummary: {
    commandCount: number;
    readyCommandCount: number;
    missingArtifactCount: number;
    invalidArtifactCount?: number;
    allCommandsReady: boolean;
  };
  manualCasesStillRequired: boolean;
}>("docs/test-cases/native-manual-execution-queue-report.json");
const nativeManualNextActionsReport = readJson<{
  totals: {
    caseCount: number;
    captureCommandCount: number;
    captureManifestReadyCommandCount: number;
    captureManifestMissingArtifactCount: number;
    captureManifestInvalidArtifactCount: number;
  };
  recommendedSession: {
    recommendedConnectedDeviceSequence: string[];
    guardedAllInOneCommand: string;
    preflightCommand: string;
    resultEntryChecklist: {
      command: string;
      markdown: string;
      report: string;
      purpose: string;
    };
    staleSourceOnlyCapture: StaleSourceOnlyCapture;
  };
  recommendedSequence: [
    {
      phase: "connect-target";
      rerunGate: NativeRerunGate;
    },
    ...unknown[],
  ];
}>("docs/test-cases/native-manual-next-actions-report.json");
const nativeManualResultCandidateInitReport = readJson<{
  suggestedCandidate: string;
  defaultCandidateExists: boolean;
  defaultSuggestedCandidateBlocked: boolean;
  commands: {
    initCommand: string;
    readinessCommand: string;
    applyCommand: string;
  };
}>("docs/test-cases/native-manual-result-candidate-init-report.json");
const nativeManualResultEntryChecklistReport = readJson<{
  completionBoundary: {
    isCompletionEvidence: boolean;
    resultEntryAidOnly: boolean;
    connectsToDevice: boolean;
    collectsNativeEvidence: boolean;
    createsOrAppliesCompletedCandidate: boolean;
    editsLiveManualResults: boolean;
    requiresRealNativeManualEvidence: boolean;
    blockedUntil: string;
  };
  caseNextStepSummary: CaseNextStepSummary;
}>("docs/test-cases/native-manual-result-entry-checklist-report.json");
const nativeManualEvidenceGapsReport = readJson<NativeManualEvidenceGapsReport>(
  "docs/test-cases/native-manual-evidence-gaps-report.json",
);

const requiredNativeDependencies = [
  "expo",
  "expo-document-picker",
  "expo-image-manipulator",
  "expo-image-picker",
  "expo-sharing",
];
const requiredScripts = [
  "android",
  "ios",
  "test:native-contracts",
  "test:native-readiness",
  "test:native-file-helpers",
  "test:native-bundles",
  "test:native-launch-attempt",
  "test:native-unblocker",
  "test:native-device-evidence",
  "test:native-fixture-staging",
  "test:native-app-launch-prep",
  "test:native-case-evidence",
  "test:native-result-draft",
  "test:native-manual-runbook",
  "test:native-direct-build-attempt",
  "test:android-emulator-probe",
  "test:manual-plan",
  "test:manual-plan-negative",
];
const requiredManualCategories = [
  "native-pattern-import",
  "native-backup",
  "native-export",
  "native-responsiveness",
  "native-gesture",
  "manual-visual-review",
];

const dependencyStatus = requiredNativeDependencies.map((name) => ({
  name,
  present: Boolean(packageJson.dependencies[name]),
  version: packageJson.dependencies[name],
}));
const scriptStatus = requiredScripts.map((name) => ({
  name,
  present: Boolean(packageJson.scripts[name]),
  command: packageJson.scripts[name],
}));
const fixtureStatus = manualPlan.fixtures.map((fixture) => ({
  id: fixture.id,
  path: fixture.path,
  required: fixture.required,
  present: fileExists(fixture.path),
}));
const manualCategoryStatus = requiredManualCategories.map((category) => ({
  category,
  requiredCaseCount: manualPlan.cases.filter((manualCase) => manualCase.required && manualCase.category === category).length,
}));

const commandChecks = {
  npx: checkCommand("npx", ["--version"]),
  expo: checkNpxExpo(),
  adb: checkCommand("adb", ["version"], firstAdbCandidate),
  emulator: checkCommand("emulator", ["-version"], firstEmulatorCandidate),
  xcrun: checkCommand("xcrun", ["--version"]),
};
const adbDevices = checkAdbDevices(commandChecks.adb);

const missingDependencies = dependencyStatus.filter((item) => !item.present).map((item) => item.name);
const missingScripts = scriptStatus.filter((item) => !item.present).map((item) => item.name);
const missingFixtures = fixtureStatus.filter((item) => item.required && !item.present).map((item) => item.path);
const missingManualCategories = manualCategoryStatus
  .filter((item) => item.requiredCaseCount === 0)
  .map((item) => item.category);
const androidEmulatorProbe = fileExists("docs/test-cases/android-emulator-probe-report.json")
  ? (readJson<{
      passed: boolean;
      sdk: {
        root: string;
        adbExists: boolean;
        emulatorExists: boolean;
        localLibsPresent: boolean;
      };
      avd: {
        name: string;
        configExists: boolean;
        configSummary: {
          api: string;
          device: string;
        };
      };
      bootProbe: {
        attempted: boolean;
        reachedStartup: boolean;
        adbOnline?: boolean;
        systemBootCompleted?: boolean;
        bootCompleted: boolean;
        result: string;
        timeoutSeconds: number;
      };
      limitation: string;
    }>("docs/test-cases/android-emulator-probe-report.json"))
  : undefined;

assert.deepEqual(missingDependencies, [], `Missing native dependencies: ${missingDependencies.join(", ")}`);
assert.deepEqual(missingScripts, [], `Missing native scripts: ${missingScripts.join(", ")}`);
assert.deepEqual(missingFixtures, [], `Missing native/manual fixtures: ${missingFixtures.join(", ")}`);
assert.deepEqual(missingManualCategories, [], `Missing manual plan categories: ${missingManualCategories.join(", ")}`);

const androidEmulatorBootReady = Boolean(androidEmulatorProbe?.bootProbe.bootCompleted);
const androidAutomatedReady = commandChecks.expo.available && commandChecks.adb.available && (adbDevices.connectedDeviceCount > 0 || androidEmulatorBootReady);
const iosAutomatedReady = commandChecks.expo.available && commandChecks.xcrun.available;
const automatedNativeReady = androidAutomatedReady || iosAutomatedReady;
const manualExpoStartReady = commandChecks.expo.available;
assert.equal(
  nativeManualNextActionsReport.totals.captureManifestInvalidArtifactCount,
  nativeManualExecutionQueueReport.captureEvidenceManifestSummary.invalidArtifactCount ?? 0,
  "native readiness next-actions invalid capture artifact total must mirror the execution queue",
);
const nativeManualStatus = {
  status: nativeManualExecutionQueueReport.status,
  caseCount: nativeManualExecutionQueueReport.totals.caseCount,
  manualCasesStillRequired: nativeManualExecutionQueueReport.manualCasesStillRequired,
  manualCompletionAchieved: manualPlanReport.manualCompletionAchieved,
  missingEvidence: nativeManualExecutionQueueReport.totals.missingEvidence,
  missingRequiredEvidence: nativeManualExecutionQueueReport.totals.missingRequiredEvidence,
  missingRequiredSteps: nativeManualExecutionQueueReport.totals.missingRequiredSteps,
  missingExpectedResults: nativeManualExecutionQueueReport.totals.missingExpectedResults,
  missingRequiredOutcomeNotes: nativeManualExecutionQueueReport.totals.missingRequiredOutcomeNotes,
  captureCommandCount: nativeManualExecutionQueueReport.totals.captureCommandCount,
  captureManifestReadyCommandCount: nativeManualExecutionQueueReport.captureEvidenceManifestSummary.readyCommandCount,
  captureManifestMissingArtifactCount: nativeManualExecutionQueueReport.captureEvidenceManifestSummary.missingArtifactCount,
  captureManifestInvalidArtifactCount: nativeManualNextActionsReport.totals.captureManifestInvalidArtifactCount,
  captureManifestAllCommandsReady: nativeManualExecutionQueueReport.captureEvidenceManifestSummary.allCommandsReady,
  suggestedCandidate: nativeManualResultCandidateInitReport.suggestedCandidate,
  defaultCandidateExists: nativeManualResultCandidateInitReport.defaultCandidateExists,
  defaultSuggestedCandidateBlocked: nativeManualResultCandidateInitReport.defaultSuggestedCandidateBlocked,
  rerunGate: nativeManualNextActionsReport.recommendedSequence[0].rerunGate,
};
const nativeManualCaseNextSteps = nativeManualResultEntryChecklistReport.caseNextStepSummary;
assert.equal(
  nativeManualCaseNextSteps.caseCount,
  nativeManualStatus.caseCount,
  "native readiness case next steps must cover every native/manual case",
);
assert.equal(
  nativeManualCaseNextSteps.blockedCaseCount,
  nativeManualStatus.caseCount,
  "native readiness case next steps must keep every case blocked until native/manual evidence exists",
);
assert.equal(
  nativeManualCaseNextSteps.readyCaseCount,
  0,
  "native readiness case next steps must not claim ready cases before native/manual evidence exists",
);
assert.equal(
  nativeManualCaseNextSteps.completionEvidence,
  false,
  "native readiness case next steps must not be completion evidence",
);
assert(
  nativeManualCaseNextSteps.rows.every(
    (manualCase) =>
      manualCase.nextCaptureCommand.includes(`CASE_ID=${manualCase.id}`) &&
      manualCase.nextCaptureCommand.includes("npm run test:native-case-evidence") &&
      manualCase.canonicalNotesFile.endsWith(`${manualCase.id}-notes.txt`),
  ),
  "native readiness case next steps must expose executable capture commands and canonical notes files",
);
assert.equal(
  nativeManualEvidenceGapsReport.manualCasesStillRequired,
  true,
  "native readiness evidence gap summary must not replace native/manual execution",
);
assert.equal(
  nativeManualEvidenceGapsReport.appSourceFingerprint.value,
  manualPlanReport.appSourceFingerprint.value,
  "native readiness stale-source summary must use the current manual plan app source fingerprint",
);
assert.equal(
  nativeManualEvidenceGapsReport.appSourceFingerprint.staleEvidenceCount,
  nativeManualEvidenceGapsReport.totals.staleAppSourceFingerprintEvidence,
  "native readiness stale-source summary count must match evidence gap totals",
);
assert.equal(
  nativeManualEvidenceGapsReport.caseGaps.reduce(
    (total, manualCase) => total + manualCase.appSourceFingerprintEvidence.staleEvidenceCount,
    0,
  ),
  nativeManualEvidenceGapsReport.totals.staleAppSourceFingerprintEvidence,
  "native readiness stale-source summary case counts must match evidence gap totals",
);
const staleAppSourceRecaptureCases = nativeManualEvidenceGapsReport.caseGaps
  .filter((manualCase) => manualCase.appSourceFingerprintEvidence.staleEvidenceCount > 0)
  .map((manualCase) => {
    const nextStep = nativeManualCaseNextSteps.rows.find((row) => row.id === manualCase.id);
    assert(nextStep, `${manualCase.id} stale-source recapture case must exist in native readiness case next steps`);
    assert.equal(
      nextStep.nextCaptureCommand,
      manualCase.nextCaptureCommand,
      `${manualCase.id} stale-source recapture command must match the case next step command`,
    );
    assert.equal(
      manualCase.appSourceFingerprintEvidence.currentFingerprint,
      manualPlanReport.appSourceFingerprint.value,
      `${manualCase.id} stale-source recapture must use the current manual plan fingerprint`,
    );
    assert(
      manualCase.nextCaptureCommand.includes(`CASE_ID=${manualCase.id}`) &&
        manualCase.nextCaptureCommand.includes("npm run test:native-case-evidence"),
      `${manualCase.id} stale-source recapture must expose an executable capture command`,
    );
    assert(
      manualCase.appSourceFingerprintEvidence.staleEvidence.every((evidence) => !evidence.current),
      `${manualCase.id} stale-source recapture summary must only list stale evidence paths`,
    );
    return {
      id: manualCase.id,
      category: manualCase.category,
      readyForResultEntry: manualCase.readyForResultEntry,
      currentFingerprint: manualCase.appSourceFingerprintEvidence.currentFingerprint,
      staleEvidenceCount: manualCase.appSourceFingerprintEvidence.staleEvidenceCount,
      currentEvidenceCount: manualCase.appSourceFingerprintEvidence.currentEvidenceCount,
      staleEvidencePaths: manualCase.appSourceFingerprintEvidence.staleEvidence.map((evidence) => evidence.path),
      nextCaptureCommand: manualCase.nextCaptureCommand,
      notesTemplate: manualCase.notesTemplate,
      candidateCheckStatus: manualCase.candidateCheckStatus,
      candidateBlockedWhileCaseReports: manualCase.candidateBlockedWhileCaseReports,
      candidateCheckBlockedReason: manualCase.candidateCheckBlockedReason,
    };
  });
const staleAppSourceRecapture = {
  sourceReport: "docs/test-cases/native-manual-evidence-gaps-report.json",
  status: nativeManualEvidenceGapsReport.status,
  currentFingerprint: manualPlanReport.appSourceFingerprint.value,
  caseCount: staleAppSourceRecaptureCases.length,
  staleEvidenceCount: nativeManualEvidenceGapsReport.totals.staleAppSourceFingerprintEvidence,
  completionEvidence: false,
  instruction:
    "Present native/manual files with stale App source fingerprints cannot be used as completion evidence. Recapture these cases on a connected target and rewrite canonical notes with the current fingerprint before result entry.",
  shortcut: nativeManualNextActionsReport.recommendedSession.staleSourceOnlyCapture,
  cases: staleAppSourceRecaptureCases,
};
assert.equal(
  staleAppSourceRecapture.cases.reduce((total, manualCase) => total + manualCase.staleEvidenceCount, 0),
  staleAppSourceRecapture.staleEvidenceCount,
  "native readiness stale-source recapture case total must match stale evidence total",
);
assert.equal(
  staleAppSourceRecapture.completionEvidence,
  false,
  "native readiness stale-source recapture summary must not be completion evidence",
);
assert.equal(staleAppSourceRecapture.shortcut.gate, "STALE_SOURCE_ONLY=1", "native readiness stale-source shortcut gate changed");
assert.deepEqual(
  staleAppSourceRecapture.shortcut.caseIds,
  nativeManualCaseNextSteps.rows
    .filter((manualCase) => manualCase.readyForResultEntry === "stale_app_source_evidence_needs_recapture")
    .map((manualCase) => manualCase.id),
  "native readiness stale-source shortcut cases must mirror stale-source result-entry cases",
);
assert.equal(
  staleAppSourceRecapture.shortcut.caseCount,
  staleAppSourceRecapture.shortcut.caseIds.length,
  "native readiness stale-source shortcut case count must match case ids",
);
assert(
  staleAppSourceRecapture.shortcut.commandCount > 0 &&
    staleAppSourceRecapture.shortcut.commandCount < nativeManualStatus.captureCommandCount,
  "native readiness stale-source shortcut must narrow the full native/manual capture command list",
);
assert(
  [
    staleAppSourceRecapture.shortcut.dryRunCommand,
    staleAppSourceRecapture.shortcut.executionPreflightCommand,
    staleAppSourceRecapture.shortcut.interactiveExecutionCommand,
    staleAppSourceRecapture.shortcut.continuousExecutionCommand,
  ].every((command) => command.startsWith("STALE_SOURCE_ONLY=1 ") && command.includes("native-manual-capture-commands.sh")),
  "native readiness stale-source shortcut commands must use the capture helper with the stale-source gate",
);
const blockers = [
  ...(!commandChecks.expo.available
    ? [
        {
          area: "expo",
          reason: "Local Expo CLI is not invokable through npx.",
        },
      ]
    : []),
  ...(!androidAutomatedReady
    ? [
        {
          area: "android",
          reason: androidEmulatorProbe?.bootProbe.attempted
            ? `Android SDK and AVD are installed, and the emulator probe result is ${androidEmulatorProbe.bootProbe.result}; automated Android validation still needs a boot-completed emulator target or a real device.`
            : "Automated Android native validation needs adb plus a boot-completed emulator target or a real device.",
        },
      ]
    : []),
  ...(!iosAutomatedReady
    ? [
        {
          area: "ios",
          reason: "Automated iOS native validation needs xcrun and an available simulator runtime.",
        },
      ]
    : []),
  ...(nativeManualStatus.manualCasesStillRequired
    ? [
        {
          area: "native-manual-evidence",
          reason:
            `${nativeManualStatus.caseCount} native/manual case(s) still require real device or stable simulator execution; ` +
            `${nativeManualStatus.captureManifestMissingArtifactCount} capture artifact(s) are still missing and ` +
            `${nativeManualStatus.captureManifestInvalidArtifactCount} capture artifact(s) are invalid.`,
        },
      ]
    : []),
];

let report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  automatedNativeReady,
  manualExpoStartReady,
  rerunGate: nativeManualStatus.rerunGate,
  readiness: {
    androidAutomatedReady,
    iosAutomatedReady,
    manualExpoStartReady,
  },
  commands: commandChecks,
  adbDevices,
  environment: {
    ANDROID_HOME: process.env.ANDROID_HOME || "",
    ANDROID_SDK_ROOT: process.env.ANDROID_SDK_ROOT || "",
    HOME: homeDir,
  },
  preferredAndroidSdk,
  androidSdkCandidates,
  androidEmulatorProbe: androidEmulatorProbe
    ? {
        passed: androidEmulatorProbe.passed,
        sdk: androidEmulatorProbe.sdk,
        avd: androidEmulatorProbe.avd,
        bootProbe: androidEmulatorProbe.bootProbe,
        limitation: androidEmulatorProbe.limitation,
      }
    : undefined,
  dependencyStatus,
  scriptStatus,
  fixtureStatus,
  manualCategoryStatus,
  nativeManualStatus,
  nativeManualCaseNextSteps,
  staleAppSourceRecapture,
  recommendedNativeManualSession: {
    preflightCommand: nativeManualNextActionsReport.recommendedSession.preflightCommand,
    recommendedConnectedDeviceSequence: nativeManualNextActionsReport.recommendedSession.recommendedConnectedDeviceSequence,
    guardedAllInOneCommand: nativeManualNextActionsReport.recommendedSession.guardedAllInOneCommand,
    resultEntryChecklist: nativeManualNextActionsReport.recommendedSession.resultEntryChecklist,
    resultEntryCompletionBoundary: nativeManualResultEntryChecklistReport.completionBoundary,
    candidateCommands: nativeManualResultCandidateInitReport.commands,
  },
  blockers,
  nextActions: automatedNativeReady
    ? [
        "Run the app on the available native target.",
        nativeManualNextActionsReport.recommendedSession.preflightCommand,
        "Execute the connected-device native/manual session sequence from recommendedNativeManualSession.",
        "Record completed observations in a completed candidate and run readiness/apply commands.",
      ]
    : [
        androidEmulatorProbe?.bootProbe.attempted
          ? "Use a host with hardware virtualization/KVM, extend the emulator boot path until it reports sys.boot_completed=1, or connect a real Android device."
          : "Install or expose Android adb/emulator tools, or run on a machine with xcrun and iOS simulator support.",
        staleAppSourceRecapture.caseCount > 0
          ? `Recapture ${staleAppSourceRecapture.caseCount} stale App source fingerprint native/manual case(s) before result entry; see staleAppSourceRecapture.cases for the first capture command per case.`
          : "No stale App source fingerprint recapture cases are currently listed.",
        nativeManualNextActionsReport.recommendedSession.preflightCommand,
        "Alternatively run the Expo app on a real device and execute the connected-device native/manual session sequence from recommendedNativeManualSession.",
        "Re-run npm run test:native-readiness, npm run test:manual-plan, and npm run test:completion-audit after results are recorded.",
      ],
  limitation:
    "This readiness report checks whether this machine can launch or support native validation and mirrors the current native/manual execution queue. It does not execute picker, share-sheet, gesture, responsiveness, or visual-review cases.",
};
report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  `Native readiness generated: automatedNativeReady=${automatedNativeReady}, manualExpoStartReady=${manualExpoStartReady}.`,
);
