export type BeadItem = {
  id: string;
  mard: string;
  coco: string;
  count: number;
  updatedAt: string;
};

export type BeadDelta = {
  mard: string;
  coco: string;
  delta: number;
};

export type PatternBead = {
  key: string;
  mard: string;
  coco: string;
  count: number;
  colorHex: string;
};

export type PatternRecognitionMethod = "legend-usage" | "grid-color-count" | "pixel-color-cluster";

export type PatternRecognitionStatus = "unrecognized" | "recognizing" | "success" | "failed";

export type PatternRecognitionResult = {
  beads: PatternBead[];
  method: PatternRecognitionMethod;
  confidence: "low" | "medium" | "high";
  note: string;
  requiresReview?: true;
};

export type Pattern = {
  id: string;
  name: string;
  imageUri?: string;
  importedAt: string;
  beads: PatternBead[];
  status: "available" | "deducted";
  deductedDeltas?: BeadDelta[];
  colorReplacements?: Record<string, string>;
  gridRows?: number;
  gridColumns?: number;
  makingRow?: number;
  recognitionStatus: PatternRecognitionStatus;
  recognition: {
    method?: PatternRecognitionMethod;
    confidence: "low" | "medium" | "high";
    note: string;
  };
};

export type Account = {
  id: string;
  name: string;
  createdAt: string;
};

export type AccountData = {
  inventory: BeadItem[];
  patterns: Pattern[];
};

export type AppState = {
  activeAccountId: string;
  autoDeductOnImport?: boolean;
  accounts: Account[];
  dataByAccount: Record<string, AccountData>;
};

export type BackupFile = {
  schema: "bead-count-backup";
  version: 1;
  exportedAt: string;
  account: Account;
  data: AccountData;
  patternImages?: Record<string, string>;
};
