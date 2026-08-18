export type NativeManualCompletionBoundary = {
  isCompletionEvidence: boolean;
  resultEntryAidOnly: boolean;
  connectsToDevice: boolean;
  executesNativeManualCases: boolean;
  collectsNativeEvidence: boolean;
  createsOrAppliesCompletedCandidate: boolean;
  editsLiveManualResults: boolean;
  requiresRealNativeManualEvidence: boolean;
  requiresZeroBlockerCompletionAudit: boolean;
  blockedUntil: string;
};

export type NativeManualCandidateSkeletonCompletionBoundary = {
  isCompletionEvidence: boolean;
  candidateSkeletonOnly: boolean;
  pendingSkeletonOnly: boolean;
  containsTodoPlaceholders: boolean;
  connectsToDevice: boolean;
  executesNativeManualCases: boolean;
  collectsNativeEvidence: boolean;
  createsCompletedCandidate: boolean;
  appliesCompletedCandidate: boolean;
  editsLiveManualResults: boolean;
  safeToApplyAsIs: boolean;
  requiresCandidateInitialization: boolean;
  requiresRealNativeManualEvidence: boolean;
  requiresReadinessAcceptedCandidate: boolean;
  requiresAppliedLiveResults: boolean;
  requiresZeroBlockerCompletionAudit: boolean;
  blockedUntil: string;
};

export type NativeManualResultCandidateBoundary = {
  isCompletionEvidence: boolean;
  candidateGateOnly: boolean;
  negativeGuardrailOnly: boolean;
  cleanStateOnly: boolean;
  noOpWithoutCandidate: boolean;
  connectsToDevice: boolean;
  executesNativeManualCases: boolean;
  collectsNativeEvidence: boolean;
  createsCompletedCandidate: boolean;
  appliesCompletedCandidate: boolean;
  editsLiveManualResults: boolean;
  provesManualCompletion: boolean;
  requiresRealNativeManualEvidence: boolean;
  requiresReadinessAcceptedCandidate: boolean;
  requiresAppliedLiveResults: boolean;
  requiresZeroBlockerCompletionAudit: boolean;
  blockedUntil: string;
};

export const nativeManualCompletionBlockedUntil =
  "A native target signal is available, every native/manual case has real device or stable simulator capture artifacts, completed canonical notes, a readiness-accepted completed candidate, applied live results, and a zero-blocker completion audit.";

export const nativeManualResultEntryCompletionBoundary: NativeManualCompletionBoundary = {
  isCompletionEvidence: false,
  resultEntryAidOnly: true,
  connectsToDevice: false,
  executesNativeManualCases: false,
  collectsNativeEvidence: false,
  createsOrAppliesCompletedCandidate: false,
  editsLiveManualResults: false,
  requiresRealNativeManualEvidence: true,
  requiresZeroBlockerCompletionAudit: true,
  blockedUntil: nativeManualCompletionBlockedUntil,
};

export const nativeManualCandidateSkeletonCompletionBoundary: NativeManualCandidateSkeletonCompletionBoundary = {
  isCompletionEvidence: false,
  candidateSkeletonOnly: true,
  pendingSkeletonOnly: true,
  containsTodoPlaceholders: true,
  connectsToDevice: false,
  executesNativeManualCases: false,
  collectsNativeEvidence: false,
  createsCompletedCandidate: false,
  appliesCompletedCandidate: false,
  editsLiveManualResults: false,
  safeToApplyAsIs: false,
  requiresCandidateInitialization: true,
  requiresRealNativeManualEvidence: true,
  requiresReadinessAcceptedCandidate: true,
  requiresAppliedLiveResults: true,
  requiresZeroBlockerCompletionAudit: true,
  blockedUntil:
    "The suggested completed-candidate path is initialized through candidate-init, TODO placeholders are replaced with real native/manual evidence, candidate readiness passes, live results are applied, and completion audit has zero blockers.",
};

export const nativeManualResultCandidateGateBoundary: NativeManualResultCandidateBoundary = {
  isCompletionEvidence: false,
  candidateGateOnly: true,
  negativeGuardrailOnly: false,
  cleanStateOnly: false,
  noOpWithoutCandidate: true,
  connectsToDevice: false,
  executesNativeManualCases: false,
  collectsNativeEvidence: false,
  createsCompletedCandidate: false,
  appliesCompletedCandidate: false,
  editsLiveManualResults: false,
  provesManualCompletion: false,
  requiresRealNativeManualEvidence: true,
  requiresReadinessAcceptedCandidate: true,
  requiresAppliedLiveResults: true,
  requiresZeroBlockerCompletionAudit: true,
  blockedUntil:
    "Every native/manual case has real native/manual evidence from device or stable simulator capture artifacts, completed canonical notes, a readiness-accepted completed candidate, applied live results, and a zero-blocker completion audit.",
};

export const nativeManualResultNegativeGuardrailBoundary: NativeManualResultCandidateBoundary = {
  isCompletionEvidence: false,
  candidateGateOnly: false,
  negativeGuardrailOnly: true,
  cleanStateOnly: false,
  noOpWithoutCandidate: false,
  connectsToDevice: false,
  executesNativeManualCases: false,
  collectsNativeEvidence: false,
  createsCompletedCandidate: false,
  appliesCompletedCandidate: false,
  editsLiveManualResults: false,
  provesManualCompletion: false,
  requiresRealNativeManualEvidence: true,
  requiresReadinessAcceptedCandidate: true,
  requiresAppliedLiveResults: true,
  requiresZeroBlockerCompletionAudit: true,
  blockedUntil:
    "Negative candidate rejection coverage is only a guardrail; completion still requires real native/manual evidence, a readiness-accepted completed candidate, applied live results, and a zero-blocker completion audit.",
};

export const nativeManualCleanStateBoundary: NativeManualResultCandidateBoundary = {
  isCompletionEvidence: false,
  candidateGateOnly: false,
  negativeGuardrailOnly: false,
  cleanStateOnly: true,
  noOpWithoutCandidate: true,
  connectsToDevice: false,
  executesNativeManualCases: false,
  collectsNativeEvidence: false,
  createsCompletedCandidate: false,
  appliesCompletedCandidate: false,
  editsLiveManualResults: false,
  provesManualCompletion: false,
  requiresRealNativeManualEvidence: true,
  requiresReadinessAcceptedCandidate: true,
  requiresAppliedLiveResults: true,
  requiresZeroBlockerCompletionAudit: true,
  blockedUntil:
    "A clean local native/manual state is only a guardrail; completion still requires real native/manual evidence, a readiness-accepted completed candidate, applied live results, and a zero-blocker completion audit.",
};
