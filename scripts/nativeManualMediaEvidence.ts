import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { inflateSync } from "node:zlib";

type ManualResultCandidateWithEvidence = {
  results: Array<{
    caseId: string;
    status: string;
    evidence: string[];
  }>;
};

type PngImage = {
  width: number;
  height: number;
  pixels: Buffer;
};

export type InvalidMediaEvidence = {
  caseId: string;
  evidencePath: string;
  reason: string;
};

const MIN_BINARY_EVIDENCE_BYTES = 1024;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const pngChannels = (caseId: string, evidencePath: string, colorType: number) => {
  if (colorType === 2) {
    return 3;
  }
  if (colorType === 6) {
    return 4;
  }
  throw new Error(`${caseId} PNG evidence uses unsupported color type ${colorType}: ${evidencePath}`);
};

const decodePng = (caseId: string, evidencePath: string, bytes: Buffer): PngImage => {
  if (bytes.length < 24) {
    throw new Error(`${caseId} PNG evidence is too small to contain dimensions: ${evidencePath}`);
  }
  if (!bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
    throw new Error(`${caseId} PNG evidence has invalid signature: ${evidencePath}`);
  }
  if (bytes.subarray(12, 16).toString("ascii") !== "IHDR") {
    throw new Error(`${caseId} PNG evidence is missing IHDR: ${evidencePath}`);
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks: Buffer[] = [];
  while (offset < bytes.length) {
    if (offset + 8 > bytes.length) {
      throw new Error(`${caseId} PNG evidence has truncated chunk header: ${evidencePath}`);
    }
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > bytes.length) {
      throw new Error(`${caseId} PNG evidence has truncated ${type} chunk: ${evidencePath}`);
    }
    const data = bytes.subarray(dataStart, dataEnd);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === "IDAT") {
      idatChunks.push(data);
    } else if (type === "IEND") {
      break;
    }
    offset = dataEnd + 4;
  }

  if (width <= 0) {
    throw new Error(`${caseId} PNG evidence has invalid width: ${evidencePath}`);
  }
  if (height <= 0) {
    throw new Error(`${caseId} PNG evidence has invalid height: ${evidencePath}`);
  }
  if (bitDepth !== 8) {
    throw new Error(`${caseId} PNG evidence must use 8-bit channels: ${evidencePath}`);
  }
  if (idatChunks.length === 0) {
    throw new Error(`${caseId} PNG evidence has no image data: ${evidencePath}`);
  }

  const channels = pngChannels(caseId, evidencePath, colorType);
  const rowBytes = width * channels;
  const inflated = inflateSync(Buffer.concat(idatChunks));
  const pixels = Buffer.alloc(width * height * 4);
  let sourceOffset = 0;
  let previousRow = Buffer.alloc(rowBytes);
  for (let y = 0; y < height; y += 1) {
    if (sourceOffset + 1 + rowBytes > inflated.length) {
      throw new Error(`${caseId} PNG evidence has truncated image data: ${evidencePath}`);
    }
    const filter = inflated[sourceOffset];
    sourceOffset += 1;
    const row = Buffer.from(inflated.subarray(sourceOffset, sourceOffset + rowBytes));
    sourceOffset += rowBytes;
    const recon = Buffer.alloc(rowBytes);

    for (let x = 0; x < rowBytes; x += 1) {
      const left = x >= channels ? recon[x - channels] : 0;
      const up = previousRow[x] ?? 0;
      const upLeft = x >= channels ? previousRow[x - channels] : 0;
      let predictor = 0;
      if (filter === 1) {
        predictor = left;
      } else if (filter === 2) {
        predictor = up;
      } else if (filter === 3) {
        predictor = Math.floor((left + up) / 2);
      } else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        predictor = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      } else if (filter !== 0) {
        throw new Error(`${caseId} PNG evidence uses unsupported PNG filter ${filter}: ${evidencePath}`);
      }
      recon[x] = (row[x] + predictor) & 0xff;
    }

    for (let x = 0; x < width; x += 1) {
      const sourceIndex = x * channels;
      const targetIndex = (y * width + x) * 4;
      pixels[targetIndex] = recon[sourceIndex];
      pixels[targetIndex + 1] = recon[sourceIndex + 1];
      pixels[targetIndex + 2] = recon[sourceIndex + 2];
      pixels[targetIndex + 3] = channels === 4 ? recon[sourceIndex + 3] : 255;
    }
    previousRow = recon;
  }

  return { width, height, pixels };
};

const pngEvidenceContentError = (caseId: string, evidencePath: string, bytes: Buffer) => {
  const image = decodePng(caseId, evidencePath, bytes);
  const sampleStep = Math.max(1, Math.floor(Math.sqrt((image.width * image.height) / 12000)));
  const colorBuckets = new Set<string>();
  let sampledPixels = 0;
  let nonWhitePixels = 0;
  let nonDarkPixels = 0;

  for (let y = 0; y < image.height; y += sampleStep) {
    for (let x = 0; x < image.width; x += sampleStep) {
      const index = (y * image.width + x) * 4;
      const r = image.pixels[index];
      const g = image.pixels[index + 1];
      const b = image.pixels[index + 2];
      const alpha = image.pixels[index + 3];
      if (alpha < 10) {
        continue;
      }
      sampledPixels += 1;
      colorBuckets.add(`${Math.floor(r / 32)}:${Math.floor(g / 32)}:${Math.floor(b / 32)}`);
      if (!(r > 248 && g > 248 && b > 248)) {
        nonWhitePixels += 1;
      }
      if (r > 18 || g > 18 || b > 18) {
        nonDarkPixels += 1;
      }
    }
  }

  if (sampledPixels === 0) {
    return `${caseId} PNG evidence has no visible pixels: ${evidencePath}`;
  }
  if (colorBuckets.size < 2) {
    return `${caseId} PNG evidence is visually too flat: ${evidencePath}`;
  }
  if (nonWhitePixels / sampledPixels < 0.01) {
    return `${caseId} PNG evidence is mostly blank white: ${evidencePath}`;
  }
  if (nonDarkPixels / sampledPixels < 0.01) {
    return `${caseId} PNG evidence is mostly blank dark: ${evidencePath}`;
  }
  return null;
};

const mp4EvidenceContentError = (caseId: string, evidencePath: string, bytes: Buffer) => {
  if (bytes.length < MIN_BINARY_EVIDENCE_BYTES) {
    return `${caseId} MP4 evidence is too small to be substantive: ${evidencePath}`;
  }
  if (bytes.length < 12) {
    return `${caseId} MP4 evidence is too small to contain an ftyp box: ${evidencePath}`;
  }
  const boxSize = bytes.readUInt32BE(0);
  if (boxSize < 8 || boxSize > bytes.length) {
    return `${caseId} MP4 evidence has invalid first box size: ${evidencePath}`;
  }
  if (bytes.subarray(4, 8).toString("ascii") !== "ftyp") {
    return `${caseId} MP4 evidence is missing ftyp signature: ${evidencePath}`;
  }
  if (bytes.subarray(8, 12).toString("ascii").trim().length === 0) {
    return `${caseId} MP4 evidence is missing major brand: ${evidencePath}`;
  }
  return null;
};

const mediaEvidenceContentError = (caseId: string, evidencePath: string, absolutePath: string) => {
  const extension = path.extname(evidencePath).toLowerCase();
  const bytes = readFileSync(absolutePath);
  try {
    if (extension === ".png") {
      return pngEvidenceContentError(caseId, evidencePath, bytes);
    }
    if (extension === ".mp4") {
      return mp4EvidenceContentError(caseId, evidencePath, bytes);
    }
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return null;
};

export const findPassedResultsWithInvalidMediaEvidenceContent = (
  candidateResults: ManualResultCandidateWithEvidence,
  repoRoot: string,
  deviceEvidenceDir: string,
) =>
  candidateResults.results.flatMap((result) => {
    if (result.status !== "passed") {
      return [];
    }
    return result.evidence.flatMap((evidencePath): InvalidMediaEvidence[] => {
      if (
        !evidencePath.startsWith(`${deviceEvidenceDir}/`) ||
        ![".png", ".mp4"].includes(path.extname(evidencePath).toLowerCase())
      ) {
        return [];
      }
      const absolutePath = path.join(repoRoot, evidencePath);
      if (!existsSync(absolutePath) || !statSync(absolutePath).isFile()) {
        return [];
      }
      const reason = mediaEvidenceContentError(result.caseId, evidencePath, absolutePath);
      return reason ? [{ caseId: result.caseId, evidencePath, reason }] : [];
    });
  });
