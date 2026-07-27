import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

const readJson = <T>(filePath: string) => JSON.parse(readFileSync(filePath, "utf8")) as T;
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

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
const writeFlatPng = (filePath: string) => {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(8, 0);
  ihdr.writeUInt32BE(8, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(8 * 4, 255)]);
  const idat = deflateSync(Buffer.concat(Array.from({ length: 8 }, () => row)));
  writeFileSync(filePath, Buffer.concat([signature, pngChunk("IHDR", ihdr), pngChunk("IDAT", idat), pngChunk("IEND", Buffer.alloc(0))]));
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
    id: "passed-still-blocked",
    expectedError: /passed observations still describe a blocker/,
    mutate: (results) => {
      results.summary.overallStatus = "passed";
      for (const result of results.results) {
        result.status = "passed";
        result.environment = "Real Android device, app com.anonymous.bead_count foregrounded, valid native screenshots captured.";
        result.evidence = cleanPassedEvidence;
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
        result.evidence = [path.relative(process.cwd(), flatPngPath), ...cleanPassedEvidence];
      }
    },
  },
];

mkdirSync(TEMP_DIR, { recursive: true });
const caseResults = negativeCases.map((negativeCase) => {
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

rmSync(TEMP_DIR, { recursive: true, force: true });

const report = {
  generatedAt: new Date().toISOString(),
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
