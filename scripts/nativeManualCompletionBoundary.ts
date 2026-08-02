export type NativeManualCompletionBoundary = {
  isCompletionEvidence: boolean;
  resultEntryAidOnly: boolean;
  connectsToDevice: boolean;
  collectsNativeEvidence: boolean;
  createsOrAppliesCompletedCandidate: boolean;
  editsLiveManualResults: boolean;
  requiresRealNativeManualEvidence: boolean;
  blockedUntil: string;
};

export const nativeManualResultEntryCompletionBoundary: NativeManualCompletionBoundary = {
  isCompletionEvidence: false,
  resultEntryAidOnly: true,
  connectsToDevice: false,
  collectsNativeEvidence: false,
  createsOrAppliesCompletedCandidate: false,
  editsLiveManualResults: false,
  requiresRealNativeManualEvidence: true,
  blockedUntil:
    "Every native/manual case has real device or stable simulator capture artifacts, completed canonical notes, a readiness-accepted completed candidate, applied live results, and a zero-blocker completion audit.",
};
