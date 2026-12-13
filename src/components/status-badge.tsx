import { Badge } from '@/components/ui/badge';
import type { RecordingStatus } from '@/lib/types';

const LABELS: Record<RecordingStatus, string> = {
  recording: 'Recording',
  interrupted: 'Interrupted',
  saving: 'Saving',
  saved: 'Saved to Downloads',
  failed: 'Save failed',
  'no-space': 'Not enough space',
};

export function StatusBadge({ status }: { status: RecordingStatus }) {
  const variant =
    status === 'failed' || status === 'no-space' || status === 'interrupted'
      ? 'destructive'
      : status === 'saved'
        ? 'default'
        : 'secondary';
  return <Badge variant={variant}>{LABELS[status]}</Badge>;
}
