/** Opens a saved file in a browser tab, where the browser's own player plays it. */
export async function previewFile(downloadId: number): Promise<boolean> {
  const [item] = await chrome.downloads.search({ id: downloadId });
  if (!item?.exists) return false;
  const path = item.filename.replace(/\\/g, '/');
  // Encode each segment, because encodeURI leaves # and ? alone and they would cut the path.
  const encoded = path
    .split('/')
    .map((seg) => (/^[A-Za-z]:$/.test(seg) ? seg : encodeURIComponent(seg)))
    .join('/');
  try {
    await chrome.tabs.create({ url: `file://${path.startsWith('/') ? '' : '/'}${encoded}` });
    return true;
  } catch {
    return false;
  }
}
