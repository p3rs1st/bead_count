import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

type CommandCheck = {
  name: string;
  available: boolean;
  path?: string;
  version?: string;
  note?: string;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-readiness-report.json");

const readJson = <T>(relativePath: string) => JSON.parse(readFileSync(path.join(process.cwd(), relativePath), "utf8")) as T;
const fileExists = (relativePath: string) => existsSync(path.join(process.cwd(), relativePath));
const run = (cmd: string, args: string[]) =>
  spawnSync(cmd, args, {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 15000,
  });

const commandPath = (name: string) => {
  const result = spawnSync("bash", ["-lc", `command -v ${name}`], { encoding: "utf8" });
  const stdout = result.stdout.trim();
  return result.status === 0 && stdout ? stdout : undefined;
};

const firstLine = (value: string) => value.split(/\r?\n/).map((line) => line.trim()).find(Boolean);

const checkCommand = (name: string, versionArgs?: string[]): CommandCheck => {
  const resolvedPath = commandPath(name);
  if (!resolvedPath) {
    return {
      name,
      available: false,
      note: "Command is not available on PATH.",
    };
  }

  const check: CommandCheck = {
    name,
    available: true,
    path: resolvedPath,
  };

  if (versionArgs) {
    const versionResult = run(name, versionArgs);
    check.version = firstLine(`${versionResult.stdout}${versionResult.stderr}`);
    if (versionResult.status !== 0) {
      check.note = `Version command exited with status ${versionResult.status}.`;
    }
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

const checkAdbDevices = (adbAvailable: boolean) => {
  if (!adbAvailable) {
    return {
      checked: false,
      connectedDeviceCount: 0,
      devices: [] as string[],
      note: "adb is not available, so Android device enumeration was skipped.",
    };
  }

  const result = run("adb", ["devices"]);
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

const packageJson = readJson<{
  dependencies: Record<string, string>;
  scripts: Record<string, string>;
}>("package.json");
const manualPlan = readJson<{
  cases: Array<{ id: string; category: string; required: boolean }>;
  fixtures: Array<{ id: string; path: string; required: boolean }>;
}>("docs/test-cases/manual-native-plan.json");

const requiredNativeDependencies = [
  "expo",
  "expo-document-picker",
  "expo-image-manipulator",
  "expo-image-picker",
  "expo-sharing",
];
const requiredScripts = ["android", "ios", "test:native-contracts", "test:native-readiness", "test:manual-plan"];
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
  adb: checkCommand("adb", ["version"]),
  emulator: checkCommand("emulator", ["-version"]),
  xcrun: checkCommand("xcrun", ["--version"]),
};
const adbDevices = checkAdbDevices(commandChecks.adb.available);

const missingDependencies = dependencyStatus.filter((item) => !item.present).map((item) => item.name);
const missingScripts = scriptStatus.filter((item) => !item.present).map((item) => item.name);
const missingFixtures = fixtureStatus.filter((item) => item.required && !item.present).map((item) => item.path);
const missingManualCategories = manualCategoryStatus
  .filter((item) => item.requiredCaseCount === 0)
  .map((item) => item.category);

assert.deepEqual(missingDependencies, [], `Missing native dependencies: ${missingDependencies.join(", ")}`);
assert.deepEqual(missingScripts, [], `Missing native scripts: ${missingScripts.join(", ")}`);
assert.deepEqual(missingFixtures, [], `Missing native/manual fixtures: ${missingFixtures.join(", ")}`);
assert.deepEqual(missingManualCategories, [], `Missing manual plan categories: ${missingManualCategories.join(", ")}`);

const androidAutomatedReady =
  commandChecks.expo.available &&
  commandChecks.adb.available &&
  (commandChecks.emulator.available || adbDevices.connectedDeviceCount > 0);
const iosAutomatedReady = commandChecks.expo.available && commandChecks.xcrun.available;
const automatedNativeReady = androidAutomatedReady || iosAutomatedReady;
const manualExpoStartReady = commandChecks.expo.available;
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
          reason: "Automated Android native validation needs adb plus either an emulator command or an adb-visible device.",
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
];

const report = {
  generatedAt: new Date().toISOString(),
  automatedNativeReady,
  manualExpoStartReady,
  readiness: {
    androidAutomatedReady,
    iosAutomatedReady,
    manualExpoStartReady,
  },
  commands: commandChecks,
  adbDevices,
  dependencyStatus,
  scriptStatus,
  fixtureStatus,
  manualCategoryStatus,
  blockers,
  nextActions: automatedNativeReady
    ? [
        "Run the app on the available native target.",
        "Execute the cases in docs/test-cases/manual-native-plan.json.",
        "Record results in docs/test-cases/manual-native-results.json.",
      ]
    : [
        "Install or expose Android adb/emulator tools, or run on a machine with xcrun and iOS simulator support.",
        "Alternatively run the Expo app on a real device and record manual evidence in docs/test-cases/manual-native-results.json.",
        "Re-run npm run test:native-readiness, npm run test:manual-plan, and npm run test:completion-audit after results are recorded.",
      ],
  limitation:
    "This readiness report only checks whether this machine can launch or support native validation. It does not execute picker, share-sheet, gesture, or responsiveness cases.",
};

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  `Native readiness generated: automatedNativeReady=${automatedNativeReady}, manualExpoStartReady=${manualExpoStartReady}.`,
);
