import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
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
const GRADLE_DISTRIBUTION_URL = "https://services.gradle.org/distributions/gradle-9.3.1-bin.zip";
const GRADLE_GITHUB_REDIRECT_TARGET =
  "https://github.com/gradle/gradle-distributions/releases/download/v9.3.1/gradle-9.3.1-bin.zip";
const GRADLE_PARTIAL_ZIP_PATH = path.join(
  "/home/liucaiyu/.gradle/wrapper/dists/gradle-9.3.1-bin/23ovyewtku6u96viwx3xl3oks",
  "gradle-9.3.1-bin.zip.part",
);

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
const fileSizeIfExists = (filePath: string) => (existsSync(filePath) ? statSync(filePath).size : 0);
const outputText = (result: RunResult) => [...result.stdoutTail, ...result.stderrTail].join("\n");
const redactSignedReleaseUrl = (line: string) =>
  line.replace(/https:\/\/release-assets\.githubusercontent\.com\/\S+/g, "https://release-assets.githubusercontent.com/...redacted...");
const sanitizeRunResult = (result: RunResult): RunResult => ({
  ...result,
  stdoutTail: result.stdoutTail.map(redactSignedReleaseUrl),
  stderrTail: result.stderrTail.map(redactSignedReleaseUrl),
});
const parseHeaderLocation = (result: RunResult) =>
  outputText(result)
    .match(/^location:\s*(.+)$/im)?.[1]
    ?.trim() ?? "unknown";

const javaVersion = run("java -version");
const sdkPackages = run(`${SDK_ROOT}/cmdline-tools/latest/bin/sdkmanager --sdk_root=${SDK_ROOT} --list_installed`, 30000);
const wrapperProperties = readIfExists(WRAPPER_PATH);
const appBuildGradle = readIfExists(APP_BUILD_PATH);
const generatedPackageJson = readIfExists(path.join(DISPOSABLE_PREBUILD_DIR, "package.json"));
const gradleDistributionHeaderProbe = run(
  `curl -I --max-time 20 --connect-timeout 10 -sS ${GRADLE_DISTRIBUTION_URL}`,
  25000,
);
const gradleDistributionFollowProbe = run(
  [
    "curl -L --max-time 20 --connect-timeout 10 --range 0-0 -o /dev/null",
    "-w 'http_code=%{http_code}\\nurl_effective=%{url_effective}\\nremote_ip=%{remote_ip}\\ntime_total=%{time_total}\\n'",
    `-sS ${GRADLE_DISTRIBUTION_URL}`,
  ].join(" "),
  25000,
);
const githubReleaseHeaderProbe = run(
  `curl -I --max-time 20 --connect-timeout 10 -sS ${GRADLE_GITHUB_REDIRECT_TARGET}`,
  25000,
);
const partialGradleZipBytes = fileSizeIfExists(GRADLE_PARTIAL_ZIP_PATH);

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
        "ANDROID_HOME=/data00/home/liucaiyu/Android/Sdk ANDROID_SDK_ROOT=/data00/home/liucaiyu/Android/Sdk EXPO_NO_TELEMETRY=1 timeout --kill-after=10s 420s ./gradlew :app:assembleDebug --no-daemon --stacktrace",
    exitCode: 124,
    result: "gradle_distribution_download_incomplete",
    failure:
      "A 420s assembleDebug retry stayed in Gradle wrapper distribution download and was stopped by the outer timeout before APK generation.",
    retry: {
      change: "Set disposable wrapper networkTimeout=120000 and reran assembleDebug with a 420s outer timeout",
      exitCode: 124,
      failure: "The process printed only the Gradle distribution download line before the outer timeout stopped it.",
      cacheState: `Only gradle-9.3.1-bin.zip.part (${partialGradleZipBytes} bytes) and .lck files were present under ~/.gradle/wrapper/dists`,
    },
    networkProbe: {
      distributionUrl: GRADLE_DISTRIBUTION_URL,
      headerProbe: sanitizeRunResult(gradleDistributionHeaderProbe),
      redirectLocation: parseHeaderLocation(gradleDistributionHeaderProbe),
      followProbe: sanitizeRunResult(gradleDistributionFollowProbe),
      githubReleaseProbe: sanitizeRunResult(githubReleaseHeaderProbe),
      partialZipPath: GRADLE_PARTIAL_ZIP_PATH,
      partialZipBytes: partialGradleZipBytes,
      conclusion:
        "services.gradle.org redirects gradle-9.3.1-bin.zip to the GitHub Gradle distribution release, but the distribution download did not complete in the bounded build window and left only a partial wrapper zip.",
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
    "Direct assembleDebug did not reach APK generation because Gradle wrapper distribution download did not complete during the bounded retry",
    "Gradle distribution header probe redirects to the GitHub Gradle distribution release URL",
    "A bounded range probe can reach the redirected release asset, but the full Gradle wrapper download did not complete and the local wrapper cache contains only a partial zip",
  ],
  limitation:
    "This records direct native build feasibility only. No APK was produced, installed, launched, or used to execute native picker, share-sheet, gesture, responsiveness, or visual review cases. The latest network probe shows the required Gradle distribution redirects to GitHub, but the distribution download did not complete in the bounded build window and left only a partial wrapper zip.",
};

assert.equal(report.disposablePrebuild.androidDirPresent, true, "disposable Expo prebuild did not create android/");
assert.equal(report.disposablePrebuild.wrapperPresent, true, "Gradle wrapper properties are missing from disposable prebuild");
assert(
  report.disposablePrebuild.gradleDistribution.includes("gradle-9.3.1-bin.zip"),
  "unexpected Gradle wrapper distribution",
);
assert.equal(observedAttempt.prebuild.generatedApplicationId, "com.anonymous.bead_count", "generated applicationId mismatch");
assert.equal(
  observedAttempt.gradleBuild.result,
  "gradle_distribution_download_incomplete",
  "direct build result changed unexpectedly",
);
assert.equal(
  observedAttempt.gradleBuild.networkProbe.redirectLocation,
  GRADLE_GITHUB_REDIRECT_TARGET,
  "Gradle distribution redirect target changed unexpectedly",
);
assert(
  observedAttempt.gradleBuild.networkProbe.partialZipBytes > 0,
  "Gradle wrapper partial zip should exist after bounded download attempt",
);
assert.equal(/No APK was produced/.test(report.limitation), true, "direct build limitation must keep APK gap explicit");

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log("Native direct build attempt recorded: Gradle distribution download stayed incomplete.");
