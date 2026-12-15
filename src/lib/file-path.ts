import { toast } from 'sonner';

/** Copies the full path of a saved download, for pasting into a chat or a file picker. */
export async function copyFilePath(downloadId: number | undefined): Promise<void> {
  if (downloadId === undefined) return;
  const [item] = await chrome.downloads.search({ id: downloadId });
  if (!item?.exists || !item.filename) {
    toast.error('The file is no longer in Downloads.');
    return;
  }
  try {
    await navigator.clipboard.writeText(item.filename);
    toast.success('File path copied');
  } catch {
    toast.error('Could not copy. Use Show in folder instead.');
  }
}
