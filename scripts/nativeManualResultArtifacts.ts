export const nativeManualResultArtifacts = {
  liveResults: "docs/test-cases/manual-native-results.json",
  templateResults: "docs/test-cases/manual-native-results.template.json",
  deviceDraft: "docs/test-cases/manual-native-results.device-draft.json",
  completedCandidate: "docs/test-cases/manual-native-results.completed-candidate.json",
  completedCandidateSkeleton: "docs/test-cases/manual-native-results.completed-candidate.skeleton.json",
} as const;

export const nativeManualResultArtifactCommands = {
  completedCandidateInit: `MANUAL_NATIVE_RESULTS_PATH=${nativeManualResultArtifacts.completedCandidate} npm run test:native-result-candidate-init`,
  completedCandidateReadiness: `MANUAL_NATIVE_RESULTS_PATH=${nativeManualResultArtifacts.completedCandidate} npm run test:native-result-readiness`,
  completedCandidateApply: `MANUAL_NATIVE_RESULTS_PATH=${nativeManualResultArtifacts.completedCandidate} npm run test:native-result-apply`,
  placeholderReadiness: "MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json npm run test:native-result-readiness",
  placeholderApply: "MANUAL_NATIVE_RESULTS_PATH=/absolute/path/to/completed-manual-native-results.json npm run test:native-result-apply",
} as const;
