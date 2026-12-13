export default defineBackground(() => {
  // Spike only: save a blob URL from the offscreen/extension page and report the outcome.
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type !== 'spike:download') return false;
    chrome.downloads
      .download({
        url: msg.url,
        filename: msg.filename,
        saveAs: false,
        conflictAction: 'uniquify',
      })
      .then((downloadId) => {
        const listener = async (d: chrome.downloads.DownloadDelta) => {
          if (d.id !== downloadId || !d.state) return;
          if (d.state.current === 'complete' || d.state.current === 'interrupted') {
            chrome.downloads.onChanged.removeListener(listener);
            const [item] = await chrome.downloads.search({ id: downloadId });
            sendResponse({
              state: d.state.current,
              bytes: item?.fileSize ?? 0,
              filename: item?.filename ?? '',
              error: item?.error,
            });
          }
        };
        chrome.downloads.onChanged.addListener(listener);
      })
      .catch((e) => sendResponse({ state: 'error', bytes: 0, filename: '', error: String(e) }));
    return true;
  });
});
