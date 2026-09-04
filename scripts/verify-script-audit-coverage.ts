import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type PackageJson = {
  scripts: Record<string, string>;
};

type ScriptCoverageRow = {
  name: string;
  command: string;
  category: "audit-verifier" | "native-manual-action" | "lifecycle-or-dev-server";
  coveredByLocalAudit: boolean;
  referencedByCompletionAudit: boolean;
  intentionallyExcluded: boolean;
  intentionallyExcludedReason?: string;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "script-audit-coverage-report.json");
const sourceSnapshotPaths = [
  "scripts/verify-script-audit-coverage.ts",
  "scripts/stableGeneratedReport.ts",
  "package.json",
  "scripts/verify-local-audit.ts",
  "scripts/verify-completion-audit.ts",
] as const;
const lifecycleOrDevServerScripts = new Map<string, string>([
  ["start", "Lifecycle entrypoint; not a standalone local audit verifier."],
  ["android", "Lifecycle entrypoint; not a standalone local audit verifier."],
  ["ios", "Lifecycle entrypoint; not a standalone local audit verifier."],
  ["web", "Lifecycle entrypoint; not a standalone local audit verifier."],
  ["test:web", "Playwright Web UI coverage requires an externally running Expo Web server."],
  ["test:web-run-report", "Wrapper that verifies saved Web UI artifacts from an Expo Web server run; completion audit references it as evidence, but local audit does not own starting that server."],
]);

const readText = (relativePath: string) => readFileSync(path.join(process.cwd(), relativePath), "utf8");
const readJson = <T>(relativePath: string) => JSON.parse(readText(relativePath)) as T;
const sha256File = (relativePath: string) => createHash("sha256").update(readText(relativePath)).digest("hex");
const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));

const collectCommandReferences = (value: unknown, references = new Set<string>()) => {
  if (typeof value === "string") {
    if (value.includes("npm run ") || value.includes("npx ") || value.includes("bash ")) {
      references.add(value);
    }
    return references;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectCommandReferences(item, references);
    }
    return references;
  }
  if (value && typeof value === "object") {
    for (const item of Object.values(value)) {
      collectCommandReferences(item, references);
    }
  }
  return references;
};

const commandReferencesInclude = (references: ReadonlySet<string>, command: string) =>
  [...references].some((reference) => reference === command || reference.includes(command));

const packageJson = readJson<PackageJson>("package.json");
const localAuditSource = readText("scripts/verify-local-audit.ts");
const completionAuditSource = readText("scripts/verify-completion-audit.ts");
const localAuditReferences = collectCommandReferences(localAuditSource);
const completionAuditReferences = collectCommandReferences(completionAuditSource);

const rows: ScriptCoverageRow[] = Object.keys(packageJson.scripts)
  .sort()
  .map((name) => {
    const command = `npm run ${name}`;
    const coveredByLocalAudit = commandReferencesInclude(localAuditReferences, command);
    const referencedByCompletionAudit = commandReferencesInclude(completionAuditReferences, command);
    const intentionallyExcludedReason = lifecycleOrDevServerScripts.get(name);
    const intentionallyExcluded = intentionallyExcludedReason !== undefined;
    const category: ScriptCoverageRow["category"] = intentionallyExcluded
      ? "lifecycle-or-dev-server"
      : name.includes("native") && !coveredByLocalAudit
        ? "native-manual-action"
        : "audit-verifier";
    return {
      name,
      command,
      category,
      coveredByLocalAudit,
      referencedByCompletionAudit,
      intentionallyExcluded,
      ...(intentionallyExcludedReason ? { intentionallyExcludedReason } : {}),
    };
  });

const uncoveredScripts = rows.filter(
  (row) => !row.intentionallyExcluded && !row.coveredByLocalAudit && !row.referencedByCompletionAudit,
);
const lifecycleRows = rows.filter((row) => row.intentionallyExcluded);

assert.deepEqual(
  uncoveredScripts.map((row) => row.name),
  [],
  "every non-lifecycle package script must be covered by local audit or referenced by completion audit",
);
assert.deepEqual(
  lifecycleRows.map((row) => row.name),
  [...lifecycleOrDevServerScripts.keys()].sort(),
  "lifecycle/dev-server script exclusion list must stay explicit",
);
assert(
  rows.some((row) => row.name === "test:local-audit" && row.referencedByCompletionAudit),
  "completion audit must reference the local audit command",
);
assert(
  rows.some((row) => row.name === "test:completion-audit" && row.referencedByCompletionAudit),
  "completion audit must reference the completion audit command",
);

const report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  scriptCount: rows.length,
  coveredScriptCount: rows.filter((row) => row.coveredByLocalAudit || row.referencedByCompletionAudit).length,
  localAuditCoveredScriptCount: rows.filter((row) => row.coveredByLocalAudit).length,
  completionAuditReferencedScriptCount: rows.filter((row) => row.referencedByCompletionAudit).length,
  intentionallyExcludedScriptCount: lifecycleRows.length,
  uncoveredScriptCount: uncoveredScripts.length,
  intentionallyExcludedScripts: lifecycleRows.map((row) => ({
    name: row.name,
    command: row.command,
    reason: row.intentionallyExcludedReason ?? "Lifecycle or dev-server entrypoint; not a standalone local audit verifier.",
  })),
  rows,
  completionBoundary: {
    isCompletionEvidence: false,
    scriptCoverageAuditOnly: true,
    startsWebServer: false,
    executesWebPlaywrightRerun: false,
    executesNativeManualCases: false,
    collectsNativeEvidence: false,
    createsOrAppliesCompletedCandidate: false,
    editsLiveManualResults: false,
    clearsCompletionAuditBlockers: false,
    requiresRealNativeManualEvidence: true,
    requiresZeroBlockerCompletionAudit: true,
    blockedUntil:
      "A real native target signal is available, native/manual evidence is captured and applied, and completion audit has zero blockers.",
  },
  limitation:
    "This verifier only proves npm script entrypoints are represented in the planned local audit or completion audit source evidence chain. It does not execute Web, native/manual, or completion workflows by itself.",
});

mkdirSync(ARTIFACT_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Script audit coverage verified: ${rows.length} package scripts, ${uncoveredScripts.length} uncovered.`);
