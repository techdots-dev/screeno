import { listenBackground } from '@/lib/messages';
import { getSession } from '@/lib/storage';
import {
  onTabRemoved,
  onTick,
  onWarning,
  pauseRecording,
  resumeRecording,
  startRecording,
  stopRecording,
  toggleFromHotkey,
} from '@/background/recording';
import {
  cleanupSaved,
  deleteRecording,
  onDownloadChanged,
  reconcileOnBrowserStart,
  removeFromHistory,
  saveRecording,
  showInFolder,
} from '@/background/saving';

// Orchestration only. The active session lives in chrome.storage.session, the recorder runs in
// the offscreen document, so this worker can be stopped at any time without losing a recording.
export default defineBackground({
  type: 'module',
  main() {
    listenBackground({
      start: (m) => startRecording(m),
      'start-screen': (m) =>
        startRecording(
          { mode: 'screen', micDeviceId: m.micDeviceId },
          { streamId: m.streamId, canAudio: m.canAudio },
        ),
      stop: () => stopRecording(),
      pause: () => pauseRecording(),
      resume: () => resumeRecording(),
      'save-recording': (m) => saveRecording(m.id),
      'delete-recording': async (m) => {
        await deleteRecording(m.id);
        return { ok: true };
      },
      'show-in-folder': async (m) => {
        await showInFolder(m.id);
        return { ok: true };
      },
      'remove-history': async (m) => {
        await removeFromHistory(m.id, m.deleteFile);
        return { ok: true };
      },
      tick: async (m) => {
        await onTick(m.id, m.elapsedMs, m.bytes);
        return { ok: true };
      },
      'recorder-ended': async (m) => {
        await stopRecording();
        void m.reason;
        return { ok: true };
      },
      'recorder-warning': async (m) => {
        await onWarning(m.id, m.warning);
        return { ok: true };
      },
    });

    chrome.commands.onCommand.addListener((c) => {
      if (c === 'toggle-recording') void toggleFromHotkey();
    });
    chrome.tabs.onRemoved.addListener((tabId) => {
      void onTabRemoved(tabId);
      void cleanupSaved(tabId);
    });
    chrome.downloads.onChanged.addListener((d) => void onDownloadChanged(d));
    chrome.runtime.onStartup.addListener(() => void reconcileOnBrowserStart());
    // A worker restart is not a browser restart: only reconcile when nothing is recording.
    void getSession().then((s) => (s ? undefined : reconcileOnBrowserStart()));
  },
});
