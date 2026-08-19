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
  sessionPlan: "bash docs/test-cases/native-manual-device-session.sh",
  sessionPostSignalCheck:
    "NATIVE_SESSION_PHASE=post-signal-check RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
  sessionPrepare: "NATIVE_SESSION_PHASE=prepare RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
  sessionCapturePreflight:
    "NATIVE_SESSION_PHASE=capture-preflight RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
  sessionCaptureInteractive:
    "NATIVE_SESSION_PHASE=capture-interactive RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
  sessionCaptureContinuous:
    "NATIVE_SESSION_PHASE=capture-continuous RUN_NATIVE_SESSION=1 bash docs/test-cases/native-manual-device-session.sh",
  placeholderSessionFinalize: `NATIVE_SESSION_PHASE=finalize RUN_NATIVE_SESSION=1 MANUAL_NATIVE_RESULTS_PATH=${nativeManualResultArtifacts.completedCandidatePlaceholder} bash docs/test-cases/native-manual-device-session.sh`,
  placeholderSessionAllInOne: `NATIVE_SESSION_PHASE=all RUN_NATIVE_SESSION=1 RUN_NATIVE_SESSION_FINALIZE_AFTER_CAPTURE=1 MANUAL_NATIVE_RESULTS_PATH=${nativeManualResultArtifacts.completedCandidatePlaceholder} bash docs/test-cases/native-manual-device-session.sh`,
} as const;
