import { Stack, Typography } from '@mui/material';
import { Circle } from '@mui/icons-material';
import { getStatusChipColor, type WorkspaceStatus } from '../../utils';

interface StatusIndicatorProps {
  status: WorkspaceStatus;
  label: string;
  // What a hover adds to the label, the reason behind a failed start for one.
  title?: string;
}

// A workspace's status as a colored dot and a word, the same on the card and on the detail page. End-to-end tests
// of a deployment find the status by the test id.
export function StatusIndicator({ status, label, title }: StatusIndicatorProps) {
  const color = getStatusChipColor(status);
  return (
    <Stack direction="row" alignItems="center" gap={1} title={title} data-testid="workspace-status">
      <Circle sx={{ fontSize: 10, color: color === 'default' ? 'text.disabled' : `${color}.main` }} aria-hidden="true" />
      <Typography variant="body2" fontWeight={500} component="span">
        {label}
      </Typography>
    </Stack>
  );
}
