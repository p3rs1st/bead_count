import { existsSync, readFileSync } from "node:fs";

const withoutTopLevelGeneratedAt = (value: unknown) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return value;
  }

  const { generatedAt: _generatedAt, ...rest } = value as Record<string, unknown>;
  return rest;
};

export const reuseGeneratedAtWhenUnchanged = <T extends { generatedAt: string }>(
  outputPath: string,
  nextReport: T,
): T => {
  if (!existsSync(outputPath)) {
    return nextReport;
  }

  try {
    const existingReport = JSON.parse(readFileSync(outputPath, "utf8")) as { generatedAt?: unknown };
    if (
      typeof existingReport.generatedAt === "string" &&
      JSON.stringify(withoutTopLevelGeneratedAt(existingReport)) ===
        JSON.stringify(withoutTopLevelGeneratedAt(nextReport))
    ) {
      return { ...nextReport, generatedAt: existingReport.generatedAt } as T;
    }
  } catch {
    return nextReport;
  }

  return nextReport;
};
