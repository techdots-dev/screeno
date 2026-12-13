/** Opens a saved file in a browser tab, where the browser's own player plays it. */
export async function previewFile(downloadId: number): Promise<boolean> {
  const [item] = await chrome.downloads.search({ id: downloadId });
  if (!item?.exists) return false;
  const path = item.filename.replace(/\\/g, '/');
  await chrome.tabs.create({ url: `file://${path.startsWith('/') ? '' : '/'}${encodeURI(path)}` });
  return true;
}
