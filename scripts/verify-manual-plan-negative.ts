import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { deflateSync } from "node:zlib";

type ManualResult = {
  caseId: string;
  status: "pending" | "blocked" | "failed" | "passed";
  tester: string;
  executedAt: string;
  environment: string;
  evidence: string[];
  observations: string;
};

type ManualResults = {
  schemaVersion: number;
  updatedAt: string;
  summary: {
    overallStatus: "pending" | "blocked" | "failed" | "passed";
    completionClaim: string;
    testedBy: string;
    executionWindow: string;
    environments: string[];
  };
  results: ManualResult[];
};

type NegativeCase = {
  id: string;
  expectedError: RegExp;
  mutate: (results: ManualResults) => void;
};

const ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases");
const LIVE_RESULTS_PATH = path.join(ARTIFACT_DIR, "manual-native-results.json");
const OUTPUT_PATH = path.join(ARTIFACT_DIR, "manual-native-plan-negative-report.json");
const TEMP_DIR = path.join(ARTIFACT_DIR, ".tmp-manual-negative");
const DEVICE_EVIDENCE_DIR = path.join(ARTIFACT_DIR, "native-device-evidence");
const BASE_DEVICE_EVIDENCE = [
  "docs/test-cases/native-device-evidence/adb-devices.txt",
  "docs/test-cases/native-device-evidence/device-props.txt",
  "docs/test-cases/native-device-evidence/current-screen.png",
];

const readJson = <T>(filePath: string) => JSON.parse(readFileSync(filePath, "utf8")) as T;
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const sha256File = (relativePath: string) =>
  createHash("sha256").update(readFileSync(path.join(process.cwd(), relativePath))).digest("hex");
const buildSourceSnapshots = () =>
  [
    "scripts/verify-manual-plan-negative.ts",
    "scripts/verify-manual-plan.ts",
    "docs/test-cases/manual-native-results.json",
  ].map((relativePath) => ({
    file: relativePath,
    sha256: sha256File(relativePath),
  }));

const baseResults = readJson<ManualResults>(LIVE_RESULTS_PATH);
assert(baseResults.results[0], "manual native results must include at least one result");
const cleanPassedEvidence = [
  "docs/test-cases/native-readiness-report.json",
  "docs/test-cases/native-unblocker-report.json",
  "docs/test-cases/native-device-evidence-report.json",
  "docs/test-cases/manual-native-plan.json",
  "docs/test-cases/completion-audit-report.json",
];

const crcTable = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});
const crc32 = (buffer: Buffer) => {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
};
const pngChunk = (type: string, data: Buffer) => {
  const typeBytes = Buffer.from(type, "ascii");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
  return Buffer.concat([length, typeBytes, data, crc]);
};
const writeTestPng = (filePath: string, flat: boolean) => {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(8, 0);
  ihdr.writeUInt32BE(8, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const rows = Array.from({ length: 8 }, (_, y) => {
    const pixels = Buffer.alloc(8 * 4);
    for (let x = 0; x < 8; x += 1) {
      const offset = x * 4;
      const checker = (x + y) % 2 === 0;
      pixels[offset] = flat ? 255 : checker ? 20 : 230;
      pixels[offset + 1] = flat ? 255 : checker ? 120 : 245;
      pixels[offset + 2] = flat ? 255 : checker ? 220 : 40;
      pixels[offset + 3] = 255;
    }
    return Buffer.concat([Buffer.from([0]), pixels]);
  });
  const idat = deflateSync(Buffer.concat(rows));
  writeFileSync(filePath, Buffer.concat([signature, pngChunk("IHDR", ihdr), pngChunk("IDAT", idat), pngChunk("IEND", Buffer.alloc(0))]));
};
const writeFlatPng = (filePath: string) => writeTestPng(filePath, true);
const writeSubstantivePng = (filePath: string) => writeTestPng(filePath, false);

const makeRepoRelativeTempEvidence = (fileName: string, content: string | Buffer) => {
  const evidencePath = path.join(TEMP_DIR, fileName);
  writeFileSync(evidencePath, content);
  return path.relative(process.cwd(), evidencePath);
};

const createdBaseEvidencePaths: string[] = [];
const writeIfMissing = (filePath: string, write: () => void) => {
  if (!existsSync(filePath)) {
    write();
    createdBaseEvidencePaths.push(filePath);
  }
};
const ensureTemporaryBaseDeviceEvidence = () => {
  mkdirSync(DEVICE_EVIDENCE_DIR, { recursive: true });
  writeIfMissing(path.join(DEVICE_EVIDENCE_DIR, "device-props.txt"), () => {
    writeFileSync(path.join(DEVICE_EVIDENCE_DIR, "device-props.txt"), "Temporary Android device properties for negative verifier.\n");
  });
  writeIfMissing(path.join(DEVICE_EVIDENCE_DIR, "current-screen.png"), () => {
    writeSubstantivePng(path.join(DEVICE_EVIDENCE_DIR, "current-screen.png"));
  });
};
const makeCaseNotesEvidence = (caseId: string) => {
  const notesPath = path.join(TEMP_DIR, `${caseId}-notes.txt`);
  writeFileSync(notesPath, `Temporary notes for ${caseId} negative coverage case.\n`);
  return path.relative(process.cwd(), notesPath);
};
const makeCaseSpecificImageEvidence = (caseId: string) => {
  const imagePath = path.join(TEMP_DIR, `${caseId}-detail.png`);
  writeSubstantivePng(imagePath);
  return path.relative(process.cwd(), imagePath);
};
const makeCleanPassedEvidenceFor = (caseId: string) => {
  const notesEvidence = makeCaseNotesEvidence(caseId);
  if (caseId === "human-visual-review") {
    return [
      ...cleanPassedEvidence,
      "docs/test-cases/visual-review-report.json",
      "docs/test-cases/web-visual-review-report.json",
      notesEvidence,
    ];
  }
  ensureTemporaryBaseDeviceEvidence();
  return [...BASE_DEVICE_EVIDENCE, ...cleanPassedEvidence, notesEvidence, makeCaseSpecificImageEvidence(caseId)];
};

const negativeCases: NegativeCase[] = [
  {
    id: "summary-status-mismatch",
    expectedError: /manual summary overallStatus must match required case result statuses/,
    mutate: (results) => {
      results.summary.overallStatus = "passed";
    },
  },
  {
    id: "executed-at-not-iso",
    expectedError: /executedAt should be recorded as an ISO-like timestamp/,
    mutate: (results) => {
      results.results[0].executedAt = "2026-07-28 00:28:30";
    },
  },
  {
    id: "todo-placeholder-in-executed-result",
    expectedError: /still contains a TODO placeholder/,
    mutate: (results) => {
      results.results[0].observations = "TODO: replace after real-device execution";
    },
  },
  {
    id: "duplicate-evidence",
    expectedError: /has duplicate evidence entries/,
    mutate: (results) => {
      const evidencePath = results.results[0].evidence[0];
      assert(evidencePath, "base blocked result must include evidence");
      results.results[0].evidence = [evidencePath, evidencePath];
    },
  },
  {
    id: "blocked-blank-text-evidence",
    expectedError: /text evidence is blank/,
    mutate: (results) => {
      results.results[0].evidence = [makeRepoRelativeTempEvidence("blank-blocked-evidence.txt", "\n")];
    },
  },
  {
    id: "blocked-invalid-json-evidence",
    expectedError: /JSON evidence must be parseable/,
    mutate: (results) => {
      results.results[0].evidence = [makeRepoRelativeTempEvidence("invalid-blocked-evidence.json", "{not-json")];
    },
  },
  {
    id: "blocked-invalid-png-evidence",
    expectedError: /PNG evidence has invalid signature/,
    mutate: (results) => {
      results.results[0].evidence = [
        makeRepoRelativeTempEvidence("invalid-blocked-evidence.png", "not a png but long enough to pass the size precheck"),
      ];
    },
  },
  {
    id: "blocked-invalid-webp-evidence",
    expectedError: /WebP evidence has invalid signature/,
    mutate: (results) => {
      results.results[0].evidence = [makeRepoRelativeTempEvidence("invalid-blocked-evidence.webp", "not a webp")];
    },
  },
  {
    id: "passed-still-blocked",
    expectedError: /passed observations still describe a blocker/,
    mutate: (results) => {
      results.summary.overallStatus = "passed";
      for (const result of results.results) {
        result.status = "passed";
        result.environment = "Real Android device, app com.anonymous.bead_count foregrounded, valid native screenshots captured.";
        result.evidence = makeCleanPassedEvidenceFor(result.caseId);
        result.observations = "Passed with real-device evidence.";
      }
      results.results[0] = {
        ...results.results[0],
        status: "passed",
        observations: "Still blocked because no real-device evidence was recorded.",
      };
    },
  },
  {
    id: "passed-flat-png-evidence",
    expectedError: /PNG evidence is visually too flat/,
    mutate: (results) => {
      const flatPngPath = path.join(TEMP_DIR, "flat-evidence.png");
      writeFlatPng(flatPngPath);
      results.summary.overallStatus = "passed";
      for (const result of results.results) {
        result.status = "passed";
        result.environment = "Real Android device, app com.anonymous.bead_count foregrounded, valid native screenshots captured.";
        result.observations = "Passed with real-device evidence.";
        result.evidence = [path.relative(process.cwd(), flatPngPath), ...makeCleanPassedEvidenceFor(result.caseId)];
      }
    },
  },
  {
    id: "passed-missing-base-device-evidence",
    expectedError: /passed evidence must include docs\/test-cases\/native-device-evidence\/adb-devices\.txt/,
    mutate: (results) => {
      results.summary.overallStatus = "passed";
      for (const result of results.results) {
        result.status = "passed";
        result.environment = "Real Android device, app com.anonymous.bead_count foregrounded, valid native screenshots captured.";
        result.observations = "Passed with real-device evidence.";
        result.evidence = [...cleanPassedEvidence, makeCaseNotesEvidence(result.caseId)];
      }
    },
  },
  {
    id: "passed-only-notes-case-specific-evidence",
    expectedError: /passed evidence must include non-notes case-specific native evidence paths/,
    mutate: (results) => {
      results.summary.overallStatus = "passed";
      for (const result of results.results) {
        result.status = "passed";
        result.environment = "Real Android device, app com.anonymous.bead_count foregrounded, valid native screenshots captured.";
        result.observations = "Passed with real-device evidence.";
        if (result.caseId === "human-visual-review") {
          result.evidence = makeCleanPassedEvidenceFor(result.caseId);
        } else {
          ensureTemporaryBaseDeviceEvidence();
          result.evidence = [...BASE_DEVICE_EVIDENCE, ...cleanPassedEvidence, makeCaseNotesEvidence(result.caseId)];
        }
      }
    },
  },
  {
    id: "passed-human-review-without-native-screen",
    expectedError: /human-visual-review passed evidence must include native screen image or video evidence/,
    mutate: (results) => {
      results.summary.overallStatus = "passed";
      for (const result of results.results) {
        result.status = "passed";
        result.environment = "Real Android device, app com.anonymous.bead_count foregrounded, valid native screenshots captured.";
        result.observations = "Passed with real-device evidence.";
        if (result.caseId === "human-visual-review") {
          result.evidence = [
            ...cleanPassedEvidence,
            "docs/test-cases/visual-review-report.json",
            "docs/test-cases/web-visual-review-report.json",
            makeCaseNotesEvidence(result.caseId),
          ];
        } else {
          result.evidence = makeCleanPassedEvidenceFor(result.caseId);
        }
      }
    },
  },
];

mkdirSync(TEMP_DIR, { recursive: true });
let caseResults: Array<{
  id: string;
  fixture: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  expectedError: string;
  stdoutTail: string[];
  stderrTail: string[];
  passed: true;
}> = [];
try {
  caseResults = negativeCases.map((negativeCase) => {
    const mutatedResults = clone(baseResults);
    negativeCase.mutate(mutatedResults);
    const fixturePath = path.join(TEMP_DIR, `${negativeCase.id}.json`);
    writeFileSync(fixturePath, `${JSON.stringify(mutatedResults, null, 2)}\n`);

    const result = spawnSync("npm", ["run", "test:manual-plan"], {
      cwd: process.cwd(),
      encoding: "utf8",
      env: {
        ...process.env,
        MANUAL_NATIVE_RESULTS_PATH: fixturePath,
      },
      timeout: 30000,
    });
    const output = `${result.stdout}\n${result.stderr}`;
    const failedAsExpected = result.status !== 0 && negativeCase.expectedError.test(output);
    assert(failedAsExpected, `${negativeCase.id} did not fail with expected verifier error`);

    return {
      id: negativeCase.id,
      fixture: path.relative(process.cwd(), fixturePath),
      exitCode: result.status,
      signal: result.signal,
      expectedError: negativeCase.expectedError.source,
      stdoutTail: result.stdout.trim().split(/\r?\n/).filter(Boolean).slice(-8),
      stderrTail: result.stderr.trim().split(/\r?\n/).filter(Boolean).slice(-8),
      passed: true,
    };
  });
} finally {
  rmSync(TEMP_DIR, { recursive: true, force: true });
  for (const createdPath of createdBaseEvidencePaths) {
    rmSync(createdPath, { force: true });
  }
}

const report = {
  generatedAt: new Date().toISOString(),
  sourceSnapshots: buildSourceSnapshots(),
  passed: true,
  sourceResults: path.relative(process.cwd(), LIVE_RESULTS_PATH),
  caseCount: caseResults.length,
  cases: caseResults.map((caseResult) => ({
    ...caseResult,
    fixture: "removed after verifier rejection",
  })),
  limitation:
    "This negative verifier mutates temporary copies of manual-native-results.json and confirms the manual plan verifier rejects inconsistent or placeholder native/manual results.",
};

writeFileSync(OUTPUT_PATH, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Manual/native negative verification passed: ${caseResults.length} invalid result shapes rejected.`);
