import { flushSync } from 'react-dom';

export const flushSyncForPlatform = (callback: () => void) => {
  flushSync(callback);
};
