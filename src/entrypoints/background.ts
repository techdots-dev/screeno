import { listenBackground } from '@/lib/messages';
import { installErrorLog } from '@/lib/diagnostics';
import { onTranscribeDone, onTranscribeUpdate, requestTranscript } from '@/background/transcribe';
import { getSession } from '@/lib/storage';
import { openPanel } from '@/background/panel';
import {
  dismissMeetPrompt,
  onMeetSetting,
  refreshMeetPrompts,
  stopIfMeetingLeft,
  startMeeting,
  updateMeetPrompt,
} from '@/background/meet-prompt';
import { setCameraBubble } from '@/background/camera-bubble';
import {
  onMicState,
  onTabRemoved,
  onTick,
  pauseRecording,
  resumeRecording,
  startRecording,
  stopRecording,
  switchRecordingByPicker,
  switchRecordingTab,
  updateTabCue,
  toggleFromHotkey,
  togglePause,
} from '@/background/recording';
import {
  cleanupSaved,
  deleteAllFiles,
  deleteAllHeld,
  deleteRecording,
  onDownloadChanged,
  reconcileOnBrowserStart,
  removeFromHistory,
  saveRecording,
  renameRecording,
  showInFolder,
} from '@/background/saving';

// Orchestration only. The active session lives in chrome.storage.session, the recorder runs in
// the offscreen document, so this worker can be stopped at any time without losing a recording.
export default defineBackground({
  type: 'module',
  main() {
    installErrorLog('background');
    listenBackground({
      start: (m) => startRecording(m),
      stop: () => stopRecording(),
      'switch-tab': (m) => switchRecordingTab(m.tabId),
      'switch-picker': (m) => switchRecordingByPicker(m.tabId),
      'meet-mic-answered': async (_m, sender) => ({ ok: await startMeeting(sender.tab, true) }),
      'meet-dismiss': async (_m, sender) => {
        await dismissMeetPrompt(sender.tab?.url);
        return { ok: true };
      },
      pause: () => pauseRecording(),
      resume: () => resumeRecording(),
      'save-recording': (m) => saveRecording(m.id),
      'delete-recording': async (m) => {
        await deleteRecording(m.id);
        return { ok: true };
      },
      'camera-bubble': async (m) => ({ ok: await setCameraBubble(m.show) }),
      'rename-recording': (m) => renameRecording(m.id, m.name),
      'show-in-folder': async (m) => {
        await showInFolder(m.id);
        return { ok: true };
      },
      'delete-all-files': async () => ({ ok: true, deleted: await deleteAllFiles() }),
      'delete-all-held': async () => ({ ok: true, deleted: await deleteAllHeld() }),
      'remove-history': async (m) => {
        await removeFromHistory(m.id, m.deleteFile);
        return { ok: true };
      },
      'transcribe-update': async (m) => {
        await onTranscribeUpdate(m.id, m.progress, m.segments, m.etaSeconds);
        return { ok: true };
      },
      'transcribe-done': async (m) => {
        await onTranscribeDone(m.id, m.segments, m.error);
        return { ok: true };
      },
      'transcribe-request': async (m) => ({ ok: await requestTranscript(m.id) }),
      tick: async (m) => {
        await onTick(m.id, m.elapsedMs, m.bytes);
        return { ok: true };
      },
      'mic-state': async (m) => {
        await onMicState(m.id, m.ok);
        return { ok: true };
      },
      'recorder-ended': async (m) => {
        await stopRecording(m.id);
        return { ok: true };
      },
    });

    // While recording, the toolbar button stops and opens the recording page. On another tab during
    // a tab recording it opens the panel instead, which offers to record that tab.
    chrome.action.onClicked.addListener(async (tab) => {
      const s = await getSession();
      const elsewhere =
        s?.mode === 'tab' &&
        s.status !== 'starting' &&
        s.status !== 'stopping' &&
        tab.id !== undefined &&
        s.tabId !== tab.id;
      if (elsewhere) await openPanel(tab);
      else if (s && s.status !== 'starting') await stopRecording();
      else if (!s && !(await startMeeting(tab))) await openPanel(tab);
    });
    // A cue on tabs other than the recorded one, so there is a way to move the recording there.
    chrome.tabs.onActivated.addListener((a) => void updateTabCue(a.tabId));
    // A page load wipes the banner and the per-tab icon, so put the cue back.
    chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
      if (info.status === 'complete') void updateTabCue(tabId);
      // Meet opens a meeting without loading a new page, so a changed address counts too.
      if (info.status === 'complete' || info.url) {
        void stopIfMeetingLeft(tabId, tab.url);
        void updateMeetPrompt(tabId, tab.url);
      }
    });
    chrome.windows.onFocusChanged.addListener(async (windowId) => {
      if (windowId === chrome.windows.WINDOW_ID_NONE) return;
      const [t] = await chrome.tabs.query({ active: true, windowId });
      if (t?.id !== undefined) await updateTabCue(t.id);
    });
    chrome.storage.local.onChanged.addListener((c) => {
      if (c.offerMeet) void onMeetSetting(c.offerMeet.newValue === true);
    });
    chrome.commands.onCommand.addListener((c) => {
      if (c === 'toggle-recording') void toggleFromHotkey();
      if (c === 'toggle-pause') void togglePause();
    });
    chrome.tabs.onRemoved.addListener((tabId) => {
      void onTabRemoved(tabId);
      void cleanupSaved(tabId);
    });
    chrome.downloads.onChanged.addListener((d) => void onDownloadChanged(d));
    chrome.runtime.onInstalled.addListener(() => void refreshMeetPrompts());
    chrome.runtime.onStartup.addListener(() => void reconcileOnBrowserStart());
    // A worker restart is not a browser restart: only reconcile when nothing is recording.
    void getSession().then((s) => (s ? undefined : reconcileOnBrowserStart()));
  },
});
