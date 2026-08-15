import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { reuseGeneratedAtWhenUnchanged } from "./stableGeneratedReport";

type WebVisualReview = {
  schemaVersion: number;
  reviewedAt: string;
  reviewedBy: string;
  scope: string;
  status: "passed" | "blocked" | "failed";
  screenshotsReviewed: string[];
  evidence: string[];
  checks: Array<{ name: string; status: "passed" | "blocked" | "failed"; notes: string }>;
  issues: Array<unknown>;
  limitation: string;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const UI_DIR = path.join(ARTIFACT_DIR, "ui");
const REVIEW_PATH = path.join(ARTIFACT_DIR, "web-visual-review.json");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "web-visual-review-report.json");
const sourceSnapshotPaths = [
  "scripts/verify-web-visual-review.ts",
  "scripts/stableGeneratedReport.ts",
  "docs/test-cases/web-visual-review.json",
  "docs/test-cases/ui-artifact-report.json",
  "docs/test-cases/visual-review-report.json",
  "docs/test-cases/ui/desktop-layout-audit-report.json",
  "docs/test-cases/ui/mobile-layout-audit-report.json",
] as const;

const projects = ["desktop", "mobile"] as const;
const views = [
  "inventory",
  "accounts",
  "direct-actions",
  "account-management",
  "excel-import",
  "pattern-actions",
  "pattern-import",
  "pattern-rerun",
  "real-pattern-import",
  "backup-import",
] as const;

const expectedScreenshots = projects.flatMap((project) => views.map((view) => `${project}-${view}`));
const expectedReviewEvidence = [
  "docs/test-cases/ui-artifact-report.json",
  "docs/test-cases/visual-review-report.json",
  "docs/test-cases/ui/desktop-layout-audit-report.json",
  "docs/test-cases/ui/mobile-layout-audit-report.json",
] as const;
const expectedReviewChecks = [
  "visual hierarchy",
  "desktop and mobile coverage",
  "text fit and overlap",
  "visual substance",
  "workflow feedback",
] as const;
const reportKinds = [
  "report",
  "direct-actions-report",
  "account-management-report",
  "excel-import-report",
  "pattern-actions-report",
  "pattern-import-report",
  "pattern-rerun-report",
  "failed-pattern-rerun-report",
  "empty-success-pattern-report",
  "real-pattern-import-report",
  "backup-import-report",
  "busy-interactions-report",
  "windowed-lists-report",
  "persistence-report",
  "layout-audit-report",
] as const;
const expectedReports = projects.flatMap((project) => reportKinds.map((reportKind) => `${project}-${reportKind}`));
const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildSourceSnapshots = () =>
  sourceSnapshotPaths.map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));
const readJson = <T>(filePath: string) => JSON.parse(readFileSync(filePath, "utf8")) as T;
const existsInRepo = (relativePath: string) => existsSync(path.join(process.cwd(), relativePath));

assert(existsSync(REVIEW_PATH), "web-visual-review.json is missing");
const review = readJson<WebVisualReview>(REVIEW_PATH);

assert.equal(review.schemaVersion, 1, "web visual review schema version changed unexpectedly");
assert.equal(review.status, "passed", "web visual review must pass before it can be used as evidence");
assert(review.reviewedAt.length > 0, "web visual review is missing reviewedAt");
assert(review.reviewedBy.length > 0, "web visual review is missing reviewedBy");
assert(/Web-only visual review/.test(review.limitation), "web visual review limitation must stay explicit");
assert(/does not replace native screen review/.test(review.limitation), "web visual review must not replace native review");
assert.deepEqual([...review.screenshotsReviewed].sort(), [...expectedScreenshots].sort(), "web visual review screenshot matrix is incomplete");
assert.deepEqual(review.evidence, [...expectedReviewEvidence], "web visual review evidence list changed unexpectedly");
assert.deepEqual(
  review.checks.map((check) => check.name),
  [...expectedReviewChecks],
  "web visual review check matrix changed unexpectedly",
);
assert.deepEqual(review.issues, [], "web visual review has unresolved issues");
assert.deepEqual(review.checks.filter((check) => check.status !== "passed"), [], "web visual review has failed checks");

for (const screenshot of expectedScreenshots) {
  assert(existsInRepo(path.join("docs/test-cases/ui", `${screenshot}.png`)), `${screenshot}.png is missing`);
}
for (const evidence of review.evidence) {
  assert(existsInRepo(evidence), `${evidence} is missing`);
}

const uiArtifactReport = readJson<{
  screenshots: Array<{ project: string; view: string }>;
  reports: Array<{ project: string; kind: string }>;
}>(
  path.join(ARTIFACT_DIR, "ui-artifact-report.json"),
);
const visualReviewReport = readJson<{
  screenshots: Array<{ project: string; view: string }>;
  limitation: string;
}>(path.join(ARTIFACT_DIR, "visual-review-report.json"));
const desktopLayoutReport = readJson<{ issues: unknown[] }>(path.join(UI_DIR, "desktop-layout-audit-report.json"));
const mobileLayoutReport = readJson<{ issues: unknown[] }>(path.join(UI_DIR, "mobile-layout-audit-report.json"));

assert.deepEqual(
  uiArtifactReport.screenshots.map((screenshot) => `${screenshot.project}-${screenshot.view}`).sort(),
  [...expectedScreenshots].sort(),
  "UI artifact report screenshot matrix changed unexpectedly",
);
assert.deepEqual(
  uiArtifactReport.reports.map((reportArtifact) => `${reportArtifact.project}-${reportArtifact.kind}`).sort(),
  [...expectedReports].sort(),
  "UI artifact report matrix changed unexpectedly",
);
assert.deepEqual(
  visualReviewReport.screenshots.map((screenshot) => `${screenshot.project}-${screenshot.view}`).sort(),
  [...expectedScreenshots].sort(),
  "automated visual review screenshot matrix changed unexpectedly",
);
assert(
  /does not replace final human visual judgment/.test(visualReviewReport.limitation),
  "automated visual review limitation must stay explicit",
);
assert.deepEqual(desktopLayoutReport.issues, [], "desktop layout audit has issues");
assert.deepEqual(mobileLayoutReport.issues, [], "mobile layout audit has issues");

const completionBoundary = {
  isCompletionEvidence: false,
  savedWebReviewOnly: true,
  executesNativeRuntime: false,
  executesNativeManualCases: false,
  capturesNativeScreens: false,
  reviewsNativeScreens: false,
  replacesNativeVisualReview: false,
  replacesHumanVisualJudgment: false,
  requiresRealNativeManualEvidence: true,
  requiresZeroBlockerCompletionAudit: true,
  blockedUntil: "real native/manual visual review evidence plus zero-blocker completion audit",
};
assert.equal(completionBoundary.isCompletionEvidence, false, "web visual review report must not be completion evidence");
assert.equal(completionBoundary.savedWebReviewOnly, true, "web visual review report must identify saved Web review scope");
assert.equal(completionBoundary.capturesNativeScreens, false, "web visual review report must not capture native screens");
assert.equal(completionBoundary.reviewsNativeScreens, false, "web visual review report must not review native screens");
assert.equal(completionBoundary.replacesNativeVisualReview, false, "web visual review report must not replace native visual review");
assert.equal(completionBoundary.replacesHumanVisualJudgment, false, "web visual review report must not replace human visual judgment");
assert.equal(completionBoundary.requiresRealNativeManualEvidence, true, "web visual review report must require native/manual evidence");
assert.equal(completionBoundary.requiresZeroBlockerCompletionAudit, true, "web visual review report must require final audit clearance");

let report = {
  generatedAt: new Date().toISOString(),
  passed: true,
  sourceSnapshots: buildSourceSnapshots(),
  review: {
    file: path.relative(process.cwd(), REVIEW_PATH),
    status: review.status,
    reviewedAt: review.reviewedAt,
    reviewedBy: review.reviewedBy,
    screenshotCount: review.screenshotsReviewed.length,
    evidenceCount: review.evidence.length,
    checkCount: review.checks.length,
    checkNames: review.checks.map((check) => check.name),
    issueCount: review.issues.length,
  },
  verifiedEvidence: {
    uiScreenshots: uiArtifactReport.screenshots.length,
    uiReports: uiArtifactReport.reports.length,
    automatedVisualScreenshots: visualReviewReport.screenshots.length,
    desktopLayoutIssues: desktopLayoutReport.issues.length,
    mobileLayoutIssues: mobileLayoutReport.issues.length,
  },
  completionBoundary,
  limitation: review.limitation,
};

mkdirSync(ARTIFACT_DIR, { recursive: true });
report = reuseGeneratedAtWhenUnchanged(OUTPUT_PATH, report);
writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Web visual review verification passed: ${review.screenshotsReviewed.length} screenshots reviewed.`);
