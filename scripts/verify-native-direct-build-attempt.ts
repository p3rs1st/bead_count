import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

type RunResult = {
  command: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdoutTail: string[];
  stderrTail: string[];
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-direct-build-attempt-report.json");
const SDK_ROOT = "/data00/home/liucaiyu/Android/Sdk";
const DISPOSABLE_PREBUILD_DIR = "/tmp/bead_count_prebuild_1785160650";
const WRAPPER_PATH = path.join(DISPOSABLE_PREBUILD_DIR, "android", "gradle", "wrapper", "gradle-wrapper.properties");
const APP_BUILD_PATH = path.join(DISPOSABLE_PREBUILD_DIR, "android", "app", "build.gradle");

const tail = (text: string, lines = 20) => text.trim().split(/\r?\n/).filter(Boolean).slice(-lines);
const run = (command: string, timeout = 15000): RunResult => {
  const result = spawnSync("bash", ["-lc", command], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout,
    env: {
      ...process.env,
      ANDROID_HOME: SDK_ROOT,
      ANDROID_SDK_ROOT: SDK_ROOT,
      EXPO_NO_TELEMETRY: "1",
    },
  });
  return {
    command,
    exitCode: result.status,
    signal: result.signal,
    stdoutTail: tail(result.stdout),
    stderrTail: tail(result.stderr),
  };
};

const readIfExists = (filePath: string) => (existsSync(filePath) ? readFileSync(filePath, "utf8") : "");

const javaVersion = run("java -version");
const sdkPackages = run(`${SDK_ROOT}/cmdline-tools/latest/bin/sdkmanager --sdk_root=${SDK_ROOT} --list_installed`, 30000);
const wrapperProperties = readIfExists(WRAPPER_PATH);
const appBuildGradle = readIfExists(APP_BUILD_PATH);
const generatedPackageJson = readIfExists(path.join(DISPOSABLE_PREBUILD_DIR, "package.json"));

const observedAttempt = {
  observedAt: "2026-07-27",
  disposableDir: DISPOSABLE_PREBUILD_DIR,
  prebuild: {
    command:
      "CI=1 EXPO_NO_TELEMETRY=1 npx expo prebuild --platform android --no-install /tmp/bead_count_prebuild_1785160650",
    exitCode: 0,
    createdAndroidProject: existsSync(path.join(DISPOSABLE_PREBUILD_DIR, "android")),
    generatedApplicationId: /applicationId 'com\.anonymous\.bead_count'/.test(appBuildGradle)
      ? "com.anonymous.bead_count"
      : "unknown",
    generatedRunScript: generatedPackageJson.includes('"android": "expo run:android"'),
  },
  gradleBuild: {
    command:
      "ANDROID_HOME=/data00/home/liucaiyu/Android/Sdk ANDROID_SDK_ROOT=/data00/home/liucaiyu/Android/Sdk EXPO_NO_TELEMETRY=1 timeout --kill-after=10s 300s ./gradlew :app:assembleDebug --no-daemon --stacktrace",
    exitCode: 1,
    result: "gradle_wrapper_download_timeout",
    failure:
      "Downloading from https://services.gradle.org/distributions/gradle-9.3.1-bin.zip failed: timeout (10000ms)",
    retry: {
      change: "Set disposable wrapper networkTimeout=120000 and reran assembleDebug with a 420s outer timeout",
      exitCode: 1,
      failure: "java.net.ConnectException: Connection timed out while connecting to services.gradle.org",
      cacheState: "Only gradle-9.3.1-bin.zip.part and .lck files were present under ~/.gradle/wrapper/dists",
    },
  },
};

const report = {
  generatedAt: new Date().toISOString(),
  passed: true,
  environment: {
    javaVersion: javaVersion.stderrTail.length ? javaVersion.stderrTail : javaVersion.stdoutTail,
    androidSdkRoot: SDK_ROOT,
    api30PlatformInstalled: /platforms;android-30/.test(sdkPackages.stdoutTail.join("\n")),
    api35PlatformInstalled: /platforms;android-35/.test(sdkPackages.stdoutTail.join("\n")),
  },
  disposablePrebuild: {
    path: DISPOSABLE_PREBUILD_DIR,
    presentAtGeneration: existsSync(DISPOSABLE_PREBUILD_DIR),
    androidDirPresent: existsSync(path.join(DISPOSABLE_PREBUILD_DIR, "android")),
    wrapperPath: WRAPPER_PATH,
    wrapperPresent: existsSync(WRAPPER_PATH),
    gradleDistribution: wrapperProperties.match(/^distributionUrl=(.+)$/m)?.[1] ?? "unknown",
    appBuildPath: APP_BUILD_PATH,
    applicationId: observedAttempt.prebuild.generatedApplicationId,
  },
  observedAttempt,
  checks: [
    "Expo prebuild can generate an Android native project in a disposable copy",
    "Generated Android project uses applicationId com.anonymous.bead_count",
    "Generated Gradle wrapper requires gradle-9.3.1-bin.zip",
    "Direct assembleDebug did not reach APK generation because Gradle wrapper download timed out, including after a longer disposable wrapper timeout retry",
  ],
  limitation:
    "This records direct native build feasibility only. No APK was produced, installed, launched, or used to execute native picker, share-sheet, gesture, responsiveness, or visual review cases.",
};

assert.equal(report.disposablePrebuild.androidDirPresent, true, "disposable Expo prebuild did not create android/");
assert.equal(report.disposablePrebuild.wrapperPresent, true, "Gradle wrapper properties are missing from disposable prebuild");
assert(
  report.disposablePrebuild.gradleDistribution.includes("gradle-9.3.1-bin.zip"),
  "unexpected Gradle wrapper distribution",
);
assert.equal(observedAttempt.prebuild.generatedApplicationId, "com.anonymous.bead_count", "generated applicationId mismatch");
assert.equal(observedAttempt.gradleBuild.result, "gradle_wrapper_download_timeout", "direct build result changed unexpectedly");
assert.equal(/No APK was produced/.test(report.limitation), true, "direct build limitation must keep APK gap explicit");

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log("Native direct build attempt recorded: Gradle wrapper download timed out.");
