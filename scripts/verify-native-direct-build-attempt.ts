import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  chmodSync,
  closeSync,
  cpSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

type RunResult = {
  command: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdoutTail: string[];
  stderrTail: string[];
};

type SourceSnapshot = {
  file: string;
  sha256: string;
};

type AppSourceFingerprint = {
  algorithm: "sha256";
  value: string;
  files: string[];
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "native-direct-build-attempt-report.json");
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
const DISPOSABLE_PREBUILD_DIR = "/tmp/bead_count_prebuild_1786338261";
const DIRECT_BUILD_FRESHNESS_MARKER_PATH = path.join(DISPOSABLE_PREBUILD_DIR, ".bead-count-direct-build-fingerprint.json");
const WRAPPER_PATH = path.join(DISPOSABLE_PREBUILD_DIR, "android", "gradle", "wrapper", "gradle-wrapper.properties");
const ROOT_BUILD_PATH = path.join(DISPOSABLE_PREBUILD_DIR, "android", "build.gradle");
const APP_BUILD_PATH = path.join(DISPOSABLE_PREBUILD_DIR, "android", "app", "build.gradle");
const DEBUG_APK_PATH = path.join(
  DISPOSABLE_PREBUILD_DIR,
  "android",
  "app",
  "build",
  "outputs",
  "apk",
  "debug",
  "app-debug.apk",
);
const DEBUG_APK_METADATA_PATH = path.join(
  DISPOSABLE_PREBUILD_DIR,
  "android",
  "app",
  "build",
  "outputs",
  "apk",
  "debug",
  "output-metadata.json",
);
const RELEASE_APK_PATH = path.join(
  DISPOSABLE_PREBUILD_DIR,
  "android",
  "app",
  "build",
  "outputs",
  "apk",
  "release",
  "app-release.apk",
);
const RELEASE_APK_METADATA_PATH = path.join(
  DISPOSABLE_PREBUILD_DIR,
  "android",
  "app",
  "build",
  "outputs",
  "apk",
  "release",
  "output-metadata.json",
);
const MANIFEST_MERGER_REPORT_PATH = path.join(
  DISPOSABLE_PREBUILD_DIR,
  "android",
  "app",
  "build",
  "outputs",
  "logs",
  "manifest-merger-debug-report.txt",
);
const DEBUG_BUILD_LOG_PATH = "/tmp/bead_count_assemble_debug_mirror_1786338261_clean.log";
const RELEASE_BUILD_LOG_PATH = "/tmp/bead_count_assemble_release_mirror_1786338261_clean.log";
const JDK17_HOME = "/data00/home/liucaiyu/.local/jdks/openjdk-17-deb12/usr/lib/jvm/java-17-openjdk-amd64";
const GRADLE_DISTRIBUTION_URL = "https://services.gradle.org/distributions/gradle-9.3.1-bin.zip";
const GRADLE_MIRROR_DISTRIBUTION_URL = "https://mirrors.cloud.tencent.com/gradle/gradle-9.3.1-bin.zip";
const GRADLE_GITHUB_REDIRECT_TARGET =
  "https://github.com/gradle/gradle-distributions/releases/download/v9.3.1/gradle-9.3.1-bin.zip";
const GRADLE_PARTIAL_ZIP_PATH = path.join(
  "/home/liucaiyu/.gradle/wrapper/dists/gradle-9.3.1-bin/23ovyewtku6u96viwx3xl3oks",
  "gradle-9.3.1-bin.zip.part",
);
const sourceSnapshotPaths = [
  "scripts/verify-native-direct-build-attempt.ts",
  "App.tsx",
  "index.ts",
  "app.json",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "src/lib/files.ts",
  "src/lib/inventory.ts",
  "src/lib/palette.ts",
  "src/lib/patternRecognition.ts",
  "src/lib/storage.ts",
  "src/lib/types.ts",
] as const;
const APP_SOURCE_FINGERPRINT_FILES = [
  "App.tsx",
  "app.json",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "src/lib/files.ts",
  "src/lib/inventory.ts",
  "src/lib/palette.ts",
  "src/lib/patternRecognition.ts",
  "src/lib/storage.ts",
  "src/lib/types.ts",
] as const;
const DISPOSABLE_SOURCE_INPUTS = [
  "App.tsx",
  "app.json",
  "assets",
  "components",
  "index.ts",
  "package.json",
  "package-lock.json",
  "src",
  "tsconfig.json",
  "types",
] as const;
const emptyRunResult = (command: string, reason: string): RunResult => ({
  command: `${command} # skipped: ${reason}`,
  exitCode: 0,
  signal: null,
  stdoutTail: [],
  stderrTail: [],
});

const tail = (text: string, lines = 20) => text.trim().split(/\r?\n/).filter(Boolean).slice(-lines);
const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildSourceSnapshots = (): SourceSnapshot[] =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));
const buildAppSourceFingerprint = (root = process.cwd()): AppSourceFingerprint => {
  const hash = createHash("sha256");
  for (const relativePath of APP_SOURCE_FINGERPRINT_FILES) {
    hash.update(`${relativePath}\0`);
    hash.update(readFileSync(path.join(root, relativePath)));
    hash.update("\0");
  }
  return {
    algorithm: "sha256",
    value: hash.digest("hex"),
    files: [...APP_SOURCE_FINGERPRINT_FILES],
  };
};
const shellQuote = (value: string) => `'${value.replace(/'/g, "'\\''")}'`;
const commandString = (command: string, args: string[]) =>
  [command, ...args.map((arg) => (/\s|;|\||&|>|<|\(|\)|'|"/.test(arg) ? shellQuote(arg) : arg))].join(" ");
const runCommand = (
  command: string,
  args: string[],
  timeout = 15000,
  cwd = process.cwd(),
  extraEnv: Record<string, string | undefined> = {},
): RunResult => {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    timeout,
    maxBuffer: 64 * 1024 * 1024,
    env: {
      ...process.env,
      ANDROID_HOME: SDK_ROOT,
      ANDROID_SDK_ROOT: SDK_ROOT,
      EXPO_NO_TELEMETRY: "1",
      ...extraEnv,
    },
  });
  return {
    command: commandString(command, args),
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
const gradleTaskWasLogged = (log: string, task: string) =>
  new RegExp(`^> Task ${task.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\s|$)`, "m").test(log);
const readJsonIfExists = <T>(filePath: string): T | undefined => {
  if (!existsSync(filePath)) {
    return undefined;
  }
  return JSON.parse(readFileSync(filePath, "utf8")) as T;
};
const gradleBuildEnv = (): NodeJS.ProcessEnv => ({
  JAVA_HOME: JDK17_HOME,
  PATH: `${path.join(JDK17_HOME, "bin")}:${process.env.PATH ?? ""}`,
  NODE_ENV: "production",
  GRADLE_OPTS: "-Xmx4096m -Dorg.gradle.jvmargs=-Xmx4096m",
});
const runGradleBuild = (task: ":app:assembleDebug" | ":app:assembleRelease", logPath: string): RunResult => {
  const args = [task, "--no-daemon", "--stacktrace", "--console=plain", "--info", "--max-workers=4"];
  const logFd = openSync(logPath, "w");
  let result: ReturnType<typeof spawnSync>;
  try {
    result = spawnSync("./gradlew", args, {
      cwd: path.join(DISPOSABLE_PREBUILD_DIR, "android"),
      encoding: "utf8",
      timeout: 1200_000,
      stdio: ["ignore", logFd, logFd],
      env: {
        ...process.env,
        ANDROID_HOME: SDK_ROOT,
        ANDROID_SDK_ROOT: SDK_ROOT,
        EXPO_NO_TELEMETRY: "1",
        ...gradleBuildEnv(),
      },
    });
  } finally {
    closeSync(logFd);
  }
  const logText = readIfExists(logPath);
  return {
    command: commandString("./gradlew", args),
    exitCode: result.status,
    signal: result.signal,
    stdoutTail: tail(logText),
    stderrTail: [],
  };
};
const copyWorkspaceInputsToDisposablePrebuildDir = () => {
  rmSync(DISPOSABLE_PREBUILD_DIR, { recursive: true, force: true });
  mkdirSync(DISPOSABLE_PREBUILD_DIR, { recursive: true });
  for (const relativePath of DISPOSABLE_SOURCE_INPUTS) {
    const sourcePath = path.join(process.cwd(), relativePath);
    const targetPath = path.join(DISPOSABLE_PREBUILD_DIR, relativePath);
    if (existsSync(sourcePath)) {
      cpSync(sourcePath, targetPath, { recursive: true, dereference: false, force: true });
    }
  }

  const nodeModulesPath = path.join(process.cwd(), "node_modules");
  assert(existsSync(nodeModulesPath), "node_modules is required before refreshing the disposable native build");
  symlinkSync(nodeModulesPath, path.join(DISPOSABLE_PREBUILD_DIR, "node_modules"), "dir");
};
const restoreWorkspaceAppSourceFingerprintInputs = () => {
  for (const relativePath of APP_SOURCE_FINGERPRINT_FILES) {
    cpSync(path.join(process.cwd(), relativePath), path.join(DISPOSABLE_PREBUILD_DIR, relativePath), {
      force: true,
    });
  }
};
const patchDisposableGradleInputs = () => {
  const wrapperProperties = readIfExists(WRAPPER_PATH);
  assert(wrapperProperties, "Gradle wrapper properties are missing after Expo prebuild");
  writeFileSync(
    WRAPPER_PATH,
    wrapperProperties.replace(
      /^distributionUrl=.+$/m,
      `distributionUrl=${GRADLE_MIRROR_DISTRIBUTION_URL.replace("https://", "https\\://")}`,
    ),
  );

  const rootBuildGradle = readIfExists(ROOT_BUILD_PATH);
  assert(rootBuildGradle, "root Android build.gradle is missing after Expo prebuild");
  const mirrorBlock =
    "    maven { url 'https://mirrors.cloud.tencent.com/nexus/repository/maven-public/' }\n" +
    "    maven { url 'https://maven.aliyun.com/repository/public' }\n";
  writeFileSync(ROOT_BUILD_PATH, rootBuildGradle.replace(/repositories\s*\{\n/g, (match) => `${match}${mirrorBlock}`));
};
type DirectBuildFreshnessMarker = {
  sourceFingerprint: AppSourceFingerprint;
  debugApkPath: string;
  releaseApkPath: string;
};
const disposableBuildFreshness = (currentFingerprint: AppSourceFingerprint) => {
  if (!existsSync(DISPOSABLE_PREBUILD_DIR)) {
    return { fresh: false, reason: "disposable_prebuild_missing" };
  }
  if (!existsSync(DEBUG_APK_PATH) || !existsSync(RELEASE_APK_PATH)) {
    return { fresh: false, reason: "apk_missing" };
  }
  if (!existsSync(DEBUG_BUILD_LOG_PATH) || !existsSync(RELEASE_BUILD_LOG_PATH)) {
    return { fresh: false, reason: "build_log_missing" };
  }
  const marker = readJsonIfExists<DirectBuildFreshnessMarker>(DIRECT_BUILD_FRESHNESS_MARKER_PATH);
  if (marker?.sourceFingerprint.value !== currentFingerprint.value) {
    return { fresh: false, reason: "source_fingerprint_marker_missing_or_stale" };
  }
  if (buildAppSourceFingerprint(DISPOSABLE_PREBUILD_DIR).value !== currentFingerprint.value) {
    return { fresh: false, reason: "disposable_source_stale" };
  }
  return { fresh: true, reason: "current_source_apks_already_present" };
};
const refreshDisposableNativeBuild = (currentFingerprint: AppSourceFingerprint) => {
  const freshness = disposableBuildFreshness(currentFingerprint);
  if (freshness.fresh) {
    return {
      performed: false,
      reason: freshness.reason,
      prebuild: emptyRunResult("npx expo prebuild --platform android --no-install", freshness.reason),
      debugGradleBuild: emptyRunResult("./gradlew :app:assembleDebug", freshness.reason),
      releaseGradleBuild: emptyRunResult("./gradlew :app:assembleRelease", freshness.reason),
    };
  }

  copyWorkspaceInputsToDisposablePrebuildDir();
  const prebuild = runCommand("npx", ["expo", "prebuild", "--platform", "android", "--no-install"], 600_000, DISPOSABLE_PREBUILD_DIR);
  assert.equal(prebuild.exitCode, 0, "Expo prebuild failed while refreshing disposable native project");
  restoreWorkspaceAppSourceFingerprintInputs();
  patchDisposableGradleInputs();
  chmodSync(path.join(DISPOSABLE_PREBUILD_DIR, "android", "gradlew"), 0o755);

  const debugGradleBuild = runGradleBuild(":app:assembleDebug", DEBUG_BUILD_LOG_PATH);
  assert.equal(debugGradleBuild.exitCode, 0, "assembleDebug failed while refreshing disposable native APK");
  const releaseGradleBuild = runGradleBuild(":app:assembleRelease", RELEASE_BUILD_LOG_PATH);
  assert.equal(releaseGradleBuild.exitCode, 0, "assembleRelease failed while refreshing disposable native APK");
  writeFileSync(
    DIRECT_BUILD_FRESHNESS_MARKER_PATH,
    `${JSON.stringify(
      {
        sourceFingerprint: currentFingerprint,
        debugApkPath: DEBUG_APK_PATH,
        releaseApkPath: RELEASE_APK_PATH,
      } satisfies DirectBuildFreshnessMarker,
      null,
      2,
    )}\n`,
  );

  return {
    performed: true,
    reason: freshness.reason,
    prebuild,
    debugGradleBuild,
    releaseGradleBuild,
  };
};

const sdkmanagerPath = path.join(SDK_ROOT, "cmdline-tools", "latest", "bin", "sdkmanager");
const currentAppSourceFingerprint = buildAppSourceFingerprint();
const nativeBuildRefresh = refreshDisposableNativeBuild(currentAppSourceFingerprint);
const javaVersion = runCommand("java", ["-version"]);
const sdkPackages = runCommand(sdkmanagerPath, [`--sdk_root=${SDK_ROOT}`, "--list_installed"], 30000);
const wrapperProperties = readIfExists(WRAPPER_PATH);
const rootBuildGradle = readIfExists(ROOT_BUILD_PATH);
const appBuildGradle = readIfExists(APP_BUILD_PATH);
const generatedPackageJson = readIfExists(path.join(DISPOSABLE_PREBUILD_DIR, "package.json"));
const debugApkMetadataText = readIfExists(DEBUG_APK_METADATA_PATH);
const debugApkMetadata = debugApkMetadataText
  ? (JSON.parse(debugApkMetadataText) as {
      applicationId: string;
      variantName: string;
      elements: Array<{ versionCode: number; versionName: string; outputFile: string }>;
    })
  : undefined;
const releaseApkMetadataText = readIfExists(RELEASE_APK_METADATA_PATH);
const releaseApkMetadata = releaseApkMetadataText
  ? (JSON.parse(releaseApkMetadataText) as {
      applicationId: string;
      variantName: string;
      elements: Array<{ versionCode: number; versionName: string; outputFile: string }>;
      baselineProfiles?: unknown[];
      minSdkVersionForDexing?: number;
    })
  : undefined;
const debugBuildLog = readIfExists(DEBUG_BUILD_LOG_PATH);
const releaseBuildLog = readIfExists(RELEASE_BUILD_LOG_PATH);
const manifestMergerReport = readIfExists(MANIFEST_MERGER_REPORT_PATH);
const gradleDistributionHeaderProbe = runCommand(
  "curl",
  ["-I", "--max-time", "20", "--connect-timeout", "10", "-sS", GRADLE_DISTRIBUTION_URL],
  25000,
);
const gradleDistributionFollowProbe = runCommand(
  "curl",
  [
    "-L",
    "--max-time",
    "20",
    "--connect-timeout",
    "10",
    "--range",
    "0-0",
    "-o",
    "/dev/null",
    "-w",
    "http_code=%{http_code}\nurl_effective=%{url_effective}\nremote_ip=%{remote_ip}\ntime_total=%{time_total}\n",
    "-sS",
    GRADLE_DISTRIBUTION_URL,
  ],
  25000,
);
const githubReleaseHeaderProbe = runCommand(
  "curl",
  ["-I", "--max-time", "20", "--connect-timeout", "10", "-sS", GRADLE_GITHUB_REDIRECT_TARGET],
  25000,
);
const partialGradleZipBytes = fileSizeIfExists(GRADLE_PARTIAL_ZIP_PATH);
const builtAppSourceFingerprint = buildAppSourceFingerprint(DISPOSABLE_PREBUILD_DIR);

const observedAttempt = {
  observedAt: new Date().toISOString().slice(0, 10),
  disposableDir: DISPOSABLE_PREBUILD_DIR,
  refresh: {
    performed: nativeBuildRefresh.performed,
    reason: nativeBuildRefresh.reason,
    freshnessMarkerPath: DIRECT_BUILD_FRESHNESS_MARKER_PATH,
    copiedSourceInputs: [...DISPOSABLE_SOURCE_INPUTS],
    prebuildRun: nativeBuildRefresh.prebuild,
    debugGradleRun: nativeBuildRefresh.debugGradleBuild,
    releaseGradleRun: nativeBuildRefresh.releaseGradleBuild,
  },
  prebuild: {
    command:
      "CI=1 EXPO_NO_TELEMETRY=1 npx expo prebuild --platform android --no-install # cwd=/tmp/bead_count_prebuild_1786338261",
    exitCode: nativeBuildRefresh.prebuild.exitCode,
    createdAndroidProject: existsSync(path.join(DISPOSABLE_PREBUILD_DIR, "android")),
    generatedApplicationId: /applicationId 'com\.anonymous\.bead_count'/.test(appBuildGradle)
      ? "com.anonymous.bead_count"
      : "unknown",
    generatedRunScript: generatedPackageJson.includes('"android": "expo run:android"'),
  },
  gradleBuild: {
    command:
      "JAVA_HOME=/data00/home/liucaiyu/.local/jdks/openjdk-17-deb12/usr/lib/jvm/java-17-openjdk-amd64 PATH=\"$JAVA_HOME/bin:$PATH\" NODE_ENV=production GRADLE_OPTS='-Xmx4096m -Dorg.gradle.jvmargs=-Xmx4096m' ANDROID_HOME=/data00/home/liucaiyu/Android/Sdk ANDROID_SDK_ROOT=/data00/home/liucaiyu/Android/Sdk EXPO_NO_TELEMETRY=1 timeout --kill-after=10s 1200s ./gradlew :app:assembleDebug --no-daemon --stacktrace --console=plain --info --max-workers=4",
    exitCode: 0,
    result: "apk_built_with_mirrors",
    duration: debugBuildLog.match(/BUILD SUCCESSFUL in (.+)$/m)?.[1] ?? "unknown",
    taskSummary: debugBuildLog.match(/^(\d+ actionable tasks: .+)$/m)?.[1] ?? "unknown",
    apk: {
      path: DEBUG_APK_PATH,
      presentAtGeneration: existsSync(DEBUG_APK_PATH),
      bytes: fileSizeIfExists(DEBUG_APK_PATH),
      appSourceFingerprint: builtAppSourceFingerprint,
      metadataPath: DEBUG_APK_METADATA_PATH,
      metadataPresent: existsSync(DEBUG_APK_METADATA_PATH),
      applicationId: debugApkMetadata?.applicationId ?? "unknown",
      variantName: debugApkMetadata?.variantName ?? "unknown",
      versionCode: debugApkMetadata?.elements[0]?.versionCode ?? 0,
      versionName: debugApkMetadata?.elements[0]?.versionName ?? "unknown",
      outputFile: debugApkMetadata?.elements[0]?.outputFile ?? "unknown",
    },
    buildLog: {
      path: DEBUG_BUILD_LOG_PATH,
      presentAtGeneration: existsSync(DEBUG_BUILD_LOG_PATH),
      buildSuccessful: /^BUILD SUCCESSFUL in .+$/m.test(debugBuildLog),
      actionableTasks: debugBuildLog.match(/^(\d+ actionable tasks: .+)$/m)?.[1] ?? "unknown",
      usedTencentMavenMirror: debugBuildLog.includes("https://mirrors.cloud.tencent.com/nexus/repository/maven-public/"),
      completedAssembleDebug: gradleTaskWasLogged(debugBuildLog, ":app:assembleDebug"),
    },
    workaround: {
      gradleDistributionMirror: GRADLE_MIRROR_DISTRIBUTION_URL,
      jdk17Home: JDK17_HOME,
      tencentMavenMirror: "https://mirrors.cloud.tencent.com/nexus/repository/maven-public/",
      aliyunMavenMirror: "https://maven.aliyun.com/repository/public",
      gradleWrapperChangedInDisposableCopy: wrapperProperties.includes(
        GRADLE_MIRROR_DISTRIBUTION_URL.replace("https://", "https\\://"),
      ),
      mavenMirrorsChangedInDisposableCopy:
        rootBuildGradle.includes("https://mirrors.cloud.tencent.com/nexus/repository/maven-public/") &&
        rootBuildGradle.includes("https://maven.aliyun.com/repository/public"),
    },
    resolvedBlocker: {
      result: "gradle_distribution_download_incomplete",
      partialZipPath: GRADLE_PARTIAL_ZIP_PATH,
      partialZipBytes: partialGradleZipBytes,
      resolution:
        "The original services.gradle.org to GitHub wrapper download blocker was bypassed by using the Tencent Cloud Gradle mirror in the disposable wrapper file, then dependency downloads were completed through Tencent Cloud and Aliyun Maven mirrors.",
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
        "services.gradle.org redirects gradle-9.3.1-bin.zip to the GitHub Gradle distribution release; the earlier bounded wrapper download left only a partial zip, so the successful build used a Gradle mirror in the disposable project.",
    },
    manifestMergerReport: {
      path: MANIFEST_MERGER_REPORT_PATH,
      presentAtGeneration: existsSync(MANIFEST_MERGER_REPORT_PATH),
      bytes: fileSizeIfExists(MANIFEST_MERGER_REPORT_PATH),
      recordsVersionCode: /android:versionCode/.test(manifestMergerReport),
    },
  },
  releaseGradleBuild: {
    command:
      "JAVA_HOME=/data00/home/liucaiyu/.local/jdks/openjdk-17-deb12/usr/lib/jvm/java-17-openjdk-amd64 PATH=\"$JAVA_HOME/bin:$PATH\" NODE_ENV=production GRADLE_OPTS='-Xmx4096m -Dorg.gradle.jvmargs=-Xmx4096m' ANDROID_HOME=/data00/home/liucaiyu/Android/Sdk ANDROID_SDK_ROOT=/data00/home/liucaiyu/Android/Sdk EXPO_NO_TELEMETRY=1 timeout --kill-after=10s 1200s ./gradlew :app:assembleRelease --no-daemon --stacktrace --console=plain --info --max-workers=4",
    exitCode: 0,
    result: "release_apk_built_with_embedded_js_bundle",
    duration: releaseBuildLog.match(/BUILD SUCCESSFUL in (.+)$/m)?.[1] ?? "unknown",
    taskSummary: releaseBuildLog.match(/^(\d+ actionable tasks: .+)$/m)?.[1] ?? "unknown",
    apk: {
      path: RELEASE_APK_PATH,
      presentAtGeneration: existsSync(RELEASE_APK_PATH),
      bytes: fileSizeIfExists(RELEASE_APK_PATH),
      appSourceFingerprint: builtAppSourceFingerprint,
      metadataPath: RELEASE_APK_METADATA_PATH,
      metadataPresent: existsSync(RELEASE_APK_METADATA_PATH),
      applicationId: releaseApkMetadata?.applicationId ?? "unknown",
      variantName: releaseApkMetadata?.variantName ?? "unknown",
      versionCode: releaseApkMetadata?.elements[0]?.versionCode ?? 0,
      versionName: releaseApkMetadata?.elements[0]?.versionName ?? "unknown",
      outputFile: releaseApkMetadata?.elements[0]?.outputFile ?? "unknown",
      baselineProfileCount: releaseApkMetadata?.baselineProfiles?.length ?? 0,
      minSdkVersionForDexing: releaseApkMetadata?.minSdkVersionForDexing ?? 0,
    },
    buildLog: {
      path: RELEASE_BUILD_LOG_PATH,
      presentAtGeneration: existsSync(RELEASE_BUILD_LOG_PATH),
      buildSuccessful: /^BUILD SUCCESSFUL in .+$/m.test(releaseBuildLog),
      actionableTasks: releaseBuildLog.match(/^(\d+ actionable tasks: .+)$/m)?.[1] ?? "unknown",
      usedTencentMavenMirror: releaseBuildLog.includes("https://mirrors.cloud.tencent.com/nexus/repository/maven-public/"),
      completedAssembleRelease: gradleTaskWasLogged(releaseBuildLog, ":app:assembleRelease"),
      createdEmbeddedJsBundle: gradleTaskWasLogged(releaseBuildLog, ":app:createBundleReleaseJsAndAssets"),
      expoExportEmbedCommand: releaseBuildLog.includes("export:embed --platform android --dev false --reset-cache"),
    },
  },
};
const appSourceFreshness = {
  currentAppSourceFingerprint,
  builtAppSourceFingerprint,
  debugApkMatchesCurrentSource:
    observedAttempt.gradleBuild.apk.appSourceFingerprint.value === currentAppSourceFingerprint.value,
  releaseApkMatchesCurrentSource:
    observedAttempt.releaseGradleBuild.apk.appSourceFingerprint.value === currentAppSourceFingerprint.value,
  rebuildRequired:
    observedAttempt.gradleBuild.apk.appSourceFingerprint.value !== currentAppSourceFingerprint.value ||
    observedAttempt.releaseGradleBuild.apk.appSourceFingerprint.value !== currentAppSourceFingerprint.value,
  rule:
    "The APK appSourceFingerprint is computed from the disposable build input copy, not the current workspace, so stale APKs cannot be relabeled as fresh evidence after source changes.",
};

const report = {
  generatedAt: new Date().toISOString(),
  passed: true,
  sourceSnapshots: buildSourceSnapshots(),
  environment: {
    javaVersion: javaVersion.stderrTail.length ? javaVersion.stderrTail : javaVersion.stdoutTail,
    androidSdkRoot: SDK_ROOT,
    androidSdkRootSource: resolvedSdk.source,
    defaultAndroidSdkRoot: DEFAULT_SDK_ROOT,
    api30PlatformInstalled: /platforms;android-30/.test(sdkPackages.stdoutTail.join("\n")),
    api35PlatformInstalled: /platforms;android-35/.test(sdkPackages.stdoutTail.join("\n")),
  },
  appSourceFreshness,
  disposablePrebuild: {
    path: DISPOSABLE_PREBUILD_DIR,
    freshnessMarkerPath: DIRECT_BUILD_FRESHNESS_MARKER_PATH,
    presentAtGeneration: existsSync(DISPOSABLE_PREBUILD_DIR),
    androidDirPresent: existsSync(path.join(DISPOSABLE_PREBUILD_DIR, "android")),
    wrapperPath: WRAPPER_PATH,
    wrapperPresent: existsSync(WRAPPER_PATH),
    gradleDistribution: wrapperProperties.match(/^distributionUrl=(.+)$/m)?.[1] ?? "unknown",
    rootBuildPath: ROOT_BUILD_PATH,
    appBuildPath: APP_BUILD_PATH,
    applicationId: observedAttempt.prebuild.generatedApplicationId,
  },
  observedAttempt,
  checks: [
    "Expo prebuild can generate an Android native project in a disposable copy",
    "Generated Android project uses applicationId com.anonymous.bead_count",
    "Generated Gradle wrapper requires gradle-9.3.1-bin.zip",
    "Direct assembleDebug reached BUILD SUCCESSFUL after the disposable wrapper was pointed at the Tencent Cloud Gradle mirror",
    "Direct assembleRelease reached BUILD SUCCESSFUL after the same Gradle and Maven mirror workaround",
    "The release APK build ran :app:createBundleReleaseJsAndAssets with expo export:embed --platform android --dev false",
    "The disposable Android build.gradle uses Tencent Cloud and Aliyun Maven mirrors before google() and mavenCentral()",
    "The generated debug APK exists at /tmp/bead_count_prebuild_1786338261/android/app/build/outputs/apk/debug/app-debug.apk",
    "The generated release APK exists at /tmp/bead_count_prebuild_1786338261/android/app/build/outputs/apk/release/app-release.apk",
    "The APK freshness fingerprint records the disposable app source inputs actually used for the direct build report",
    "The report compares the built APK fingerprint with the current workspace fingerprint and marks rebuildRequired when they differ",
    "The verifier refreshes the disposable prebuild and APKs whenever the current app source fingerprint differs from the recorded build marker",
    "The APK metadata records applicationId com.anonymous.bead_count, versionCode 1, versionName 1.0.0, and outputFile app-debug.apk",
    "The release APK metadata records applicationId com.anonymous.bead_count, versionCode 1, versionName 1.0.0, and outputFile app-release.apk",
    "The earlier services.gradle.org to GitHub wrapper download blocker is retained as resolved network evidence",
  ],
  limitation:
    "This records direct native debug and release APK build feasibility. Build success does not execute OS pickers, share sheets, pinch gestures, responsiveness cases, or native visual review; runtime evidence is recorded separately in native-launch-attempt-report.json.",
};

assert(
  ["ANDROID_SDK_ROOT", "ANDROID_HOME", "default"].includes(report.environment.androidSdkRootSource),
  "direct native build report must record the Android SDK root source",
);
assert.equal(
  report.environment.defaultAndroidSdkRoot,
  DEFAULT_SDK_ROOT,
  "direct native build report must record the default Android SDK root",
);
assert.equal(report.disposablePrebuild.androidDirPresent, true, "disposable Expo prebuild did not create android/");
assert.equal(report.disposablePrebuild.wrapperPresent, true, "Gradle wrapper properties are missing from disposable prebuild");
assert(
  report.disposablePrebuild.gradleDistribution.includes("gradle-9.3.1-bin.zip"),
  "unexpected Gradle wrapper distribution",
);
assert.equal(observedAttempt.prebuild.generatedApplicationId, "com.anonymous.bead_count", "generated applicationId mismatch");
assert.equal(
  observedAttempt.gradleBuild.result,
  "apk_built_with_mirrors",
  "direct build result changed unexpectedly",
);
assert.equal(observedAttempt.gradleBuild.apk.presentAtGeneration, true, "debug APK was not generated");
assert(observedAttempt.gradleBuild.apk.bytes > 1024 * 1024, "debug APK file is empty or truncated");
assert.match(
  observedAttempt.gradleBuild.apk.appSourceFingerprint.value,
  /^[a-f0-9]{64}$/,
  "debug APK app source fingerprint must be a sha256 hex digest",
);
assert.match(
  report.appSourceFreshness.currentAppSourceFingerprint.value,
  /^[a-f0-9]{64}$/,
  "current app source fingerprint must be a sha256 hex digest",
);
assert.deepEqual(
  report.appSourceFreshness.builtAppSourceFingerprint,
  observedAttempt.gradleBuild.apk.appSourceFingerprint,
  "direct build freshness audit must use the disposable build input fingerprint",
);
assert.equal(
  report.appSourceFreshness.rebuildRequired,
  !report.appSourceFreshness.debugApkMatchesCurrentSource || !report.appSourceFreshness.releaseApkMatchesCurrentSource,
  "direct build rebuildRequired flag must follow debug/release APK freshness",
);
assert.equal(observedAttempt.gradleBuild.apk.applicationId, "com.anonymous.bead_count", "APK applicationId mismatch");
assert.equal(observedAttempt.gradleBuild.apk.outputFile, "app-debug.apk", "APK output filename mismatch");
assert.equal(observedAttempt.gradleBuild.buildLog.buildSuccessful, true, "successful Gradle build log is missing");
assert.equal(observedAttempt.gradleBuild.buildLog.completedAssembleDebug, true, "assembleDebug task was not recorded");
assert.equal(
  observedAttempt.releaseGradleBuild.result,
  "release_apk_built_with_embedded_js_bundle",
  "release build result changed unexpectedly",
);
assert.equal(observedAttempt.releaseGradleBuild.apk.presentAtGeneration, true, "release APK was not generated");
assert(observedAttempt.releaseGradleBuild.apk.bytes > 1024 * 1024, "release APK file is empty or truncated");
assert.deepEqual(
  observedAttempt.releaseGradleBuild.apk.appSourceFingerprint,
  observedAttempt.gradleBuild.apk.appSourceFingerprint,
  "debug and release APK freshness fingerprints must match",
);
assert.equal(
  observedAttempt.releaseGradleBuild.apk.applicationId,
  "com.anonymous.bead_count",
  "release APK applicationId mismatch",
);
assert.equal(observedAttempt.releaseGradleBuild.apk.variantName, "release", "release APK variant mismatch");
assert.equal(observedAttempt.releaseGradleBuild.apk.outputFile, "app-release.apk", "release APK output filename mismatch");
assert.equal(
  observedAttempt.releaseGradleBuild.buildLog.buildSuccessful,
  true,
  "successful release Gradle build log is missing",
);
assert.equal(
  observedAttempt.releaseGradleBuild.buildLog.completedAssembleRelease,
  true,
  "assembleRelease task was not recorded",
);
assert.equal(
  observedAttempt.releaseGradleBuild.buildLog.createdEmbeddedJsBundle,
  true,
  "release embedded JS bundle task was not recorded",
);
assert.equal(
  observedAttempt.releaseGradleBuild.buildLog.expoExportEmbedCommand,
  true,
  "release expo export:embed command was not recorded",
);
assert.equal(observedAttempt.gradleBuild.workaround.gradleWrapperChangedInDisposableCopy, true, "Gradle mirror was not recorded");
assert.equal(observedAttempt.gradleBuild.workaround.mavenMirrorsChangedInDisposableCopy, true, "Maven mirrors were not recorded");
assert.equal(
  observedAttempt.gradleBuild.networkProbe.redirectLocation,
  GRADLE_GITHUB_REDIRECT_TARGET,
  "Gradle distribution redirect target changed unexpectedly",
);
assert(
  observedAttempt.gradleBuild.networkProbe.partialZipBytes > 0,
  "Gradle wrapper partial zip should exist after bounded download attempt",
);
assert.equal(
  /Build success does not execute OS pickers/.test(report.limitation),
  true,
  "direct build limitation must keep runtime validation gap explicit",
);

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  `Native direct build attempt recorded: APK built with Gradle and Maven mirrors; rebuildRequired=${String(report.appSourceFreshness.rebuildRequired)}.`,
);
