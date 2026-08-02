import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

type ManualResultCandidateWithCaptureCommands = {
  results: Array<{
    caseId: string;
    status: string;
    evidence: string[];
    captureCommands?: string[];
  }>;
};

export type InvalidCaptureProvenanceEvidence = {
  caseId: string;
  provenancePath: string;
  mediaPath: string;
  reason: string;
};

const captureCommandCaseId = (command: string) => command.match(/\bCASE_ID=([^\s]+)/)?.[1] ?? "";
const captureCommandLabel = (command: string) => command.match(/\bCAPTURE_LABEL=([^\s]+)/)?.[1] ?? "";
const captureCommandNeedsVideo = (command: string) => /\bCAPTURE_VIDEO=1\b/.test(command);
const captureArtifactStem = (caseId: string, label: string) =>
  caseId === "human-visual-review" && label.startsWith("native-visual-review-") ? label : `${caseId}-${label}`;
const caseCaptureProvenancePath = (mediaPath: string) =>
  `${mediaPath.slice(0, -path.extname(mediaPath).length)}-capture-provenance.txt`;

const screenshotCommandSerial = (value: string) => {
  const commandLine = value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.startsWith("$") && /exec-out\s+screencap\s+-p/.test(line));
  return commandLine?.match(/\badb\s+-s\s+(\S+)\s+exec-out\s+screencap\s+-p\b/)?.[1] ?? null;
};

const screenrecordCommandSerial = (value: string) => {
  const commandLine = value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.startsWith("$") && /\bshell\s+screenrecord\b/.test(line));
  return commandLine?.match(/\badb\s+-s\s+(\S+)\s+shell\s+screenrecord\b/)?.[1] ?? null;
};

const mediaStatusPath = (mediaPath: string) =>
  `${mediaPath.slice(0, -path.extname(mediaPath).length)}-${mediaPath.endsWith(".mp4") ? "screenrecord" : "screenshot"}-status.txt`;

const mediaSerialFromStatus = (repoRoot: string, mediaPath: string) => {
  const statusPath = mediaStatusPath(mediaPath);
  const absoluteStatusPath = path.join(repoRoot, statusPath);
  if (!existsSync(absoluteStatusPath) || !statSync(absoluteStatusPath).isFile()) {
    return null;
  }
  const statusText = readFileSync(absoluteStatusPath, "utf8");
  return mediaPath.endsWith(".mp4") ? screenrecordCommandSerial(statusText) : screenshotCommandSerial(statusText);
};

const expectedCaptureArtifacts = (deviceEvidenceDir: string, command: string) => {
  const caseId = captureCommandCaseId(command);
  const label = captureCommandLabel(command);
  if (!caseId || !label) {
    return null;
  }
  const mediaPath = `${deviceEvidenceDir}/${captureArtifactStem(caseId, label)}.${captureCommandNeedsVideo(command) ? "mp4" : "png"}`;
  return {
    caseId,
    label,
    mediaPath,
    provenancePath: caseCaptureProvenancePath(mediaPath),
  };
};

const captureProvenanceContentError = (
  provenanceText: string,
  fields: {
    caseId: string;
    label: string;
    mediaPath: string;
    mediaSerial: string | null;
    currentAppSourceFingerprint: string;
  },
) => {
  if (!provenanceText.includes(`Case: ${fields.caseId}`)) {
    return `must record Case: ${fields.caseId}`;
  }
  if (!provenanceText.includes(`Capture label: ${fields.label}`)) {
    return `must record Capture label: ${fields.label}`;
  }
  if (!fields.mediaSerial) {
    return "cannot verify selected adb serial without media status serial";
  }
  if (!provenanceText.includes(`Selected adb serial: ${fields.mediaSerial}`)) {
    return `must record Selected adb serial: ${fields.mediaSerial}`;
  }
  if (!provenanceText.includes("Package: com.anonymous.bead_count")) {
    return "must record package com.anonymous.bead_count";
  }
  if (!provenanceText.includes(`App source fingerprint: ${fields.currentAppSourceFingerprint}`)) {
    return `must include current app source fingerprint ${fields.currentAppSourceFingerprint}`;
  }
  if (!provenanceText.includes(fields.mediaPath)) {
    return `must reference captured media path ${fields.mediaPath}`;
  }
  if (
    !provenanceText.includes(
      "Boundary: this provenance file records capture context only. It is not manual/native completion evidence by itself.",
    )
  ) {
    return "must keep the non-completion boundary text";
  }
  return null;
};

export const findPassedResultsWithInvalidCaptureProvenanceEvidence = (
  candidateResults: ManualResultCandidateWithCaptureCommands,
  repoRoot: string,
  deviceEvidenceDir: string,
  currentAppSourceFingerprint: string,
) =>
  candidateResults.results.flatMap((result) => {
    if (result.status !== "passed") {
      return [];
    }
    const evidence = new Set(result.evidence);
    return (result.captureCommands ?? []).flatMap((command): InvalidCaptureProvenanceEvidence[] => {
      const expectedArtifacts = expectedCaptureArtifacts(deviceEvidenceDir, command);
      if (
        !expectedArtifacts ||
        expectedArtifacts.caseId !== result.caseId ||
        !evidence.has(expectedArtifacts.mediaPath) ||
        !evidence.has(expectedArtifacts.provenancePath)
      ) {
        return [];
      }
      const absoluteProvenancePath = path.join(repoRoot, expectedArtifacts.provenancePath);
      if (!existsSync(absoluteProvenancePath) || !statSync(absoluteProvenancePath).isFile()) {
        return [];
      }
      const reason = captureProvenanceContentError(readFileSync(absoluteProvenancePath, "utf8"), {
        caseId: result.caseId,
        label: expectedArtifacts.label,
        mediaPath: expectedArtifacts.mediaPath,
        mediaSerial: mediaSerialFromStatus(repoRoot, expectedArtifacts.mediaPath),
        currentAppSourceFingerprint,
      });
      return reason
        ? [{
          caseId: result.caseId,
          provenancePath: expectedArtifacts.provenancePath,
          mediaPath: expectedArtifacts.mediaPath,
          reason,
        }]
        : [];
    });
  });
