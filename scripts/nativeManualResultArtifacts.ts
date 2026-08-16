export const nativeManualResultArtifacts = {
  liveResults: "docs/test-cases/manual-native-results.json",
  templateResults: "docs/test-cases/manual-native-results.template.json",
  deviceDraft: "docs/test-cases/manual-native-results.device-draft.json",
  completedCandidate: "docs/test-cases/manual-native-results.completed-candidate.json",
  missingCompletedCandidate: "docs/test-cases/manual-native-results.completed-candidate.missing.json",
  completedCandidateSkeleton: "docs/test-cases/manual-native-results.completed-candidate.skeleton.json",
  completedCandidatePlaceholder: "/absolute/path/to/completed-manual-native-results.json",
} as const;

export const nativeManualResultArtifactCommands = {
  candidatePlaceholderManualPlan: "MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:manual-plan",
  candidatePlaceholderInit: "MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:native-result-candidate-init",
  candidatePlaceholderReadiness: "MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:native-result-readiness",
  candidatePlaceholderApply: "MANUAL_NATIVE_RESULTS_PATH=<candidate> npm run test:native-result-apply",
  completedCandidateInit: `MANUAL_NATIVE_RESULTS_PATH=${nativeManualResultArtifacts.completedCandidate} npm run test:native-result-candidate-init`,
  completedCandidateReadiness: `MANUAL_NATIVE_RESULTS_PATH=${nativeManualResultArtifacts.completedCandidate} npm run test:native-result-readiness`,
  completedCandidateApply: `MANUAL_NATIVE_RESULTS_PATH=${nativeManualResultArtifacts.completedCandidate} npm run test:native-result-apply`,
  placeholderReadiness: `MANUAL_NATIVE_RESULTS_PATH=${nativeManualResultArtifacts.completedCandidatePlaceholder} npm run test:native-result-readiness`,
  placeholderApply: `MANUAL_NATIVE_RESULTS_PATH=${nativeManualResultArtifacts.completedCandidatePlaceholder} npm run test:native-result-apply`,
} as const;
