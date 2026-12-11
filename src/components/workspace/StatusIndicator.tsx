import { Stack, Typography } from '@mui/material';
import { Circle } from '@mui/icons-material';
import { getStatusColor, type WorkspaceStatus } from '../../utils';

interface StatusIndicatorProps {
  status: WorkspaceStatus;
  label: string;
  // Shown on hover: the condition's message, such as why a start failed.
  title?: string;
}

// End-to-end tests find the status by the test id.
export function StatusIndicator({ status, label, title }: StatusIndicatorProps) {
  const color = getStatusColor(status);
  return (
    <Stack direction="row" alignItems="center" gap={1} title={title} data-testid="workspace-status">
      <Circle sx={{ fontSize: 10, color: color === 'default' ? 'text.disabled' : `${color}.main` }} />
      <Typography variant="body2" fontWeight={500} component="span">
        {label}
      </Typography>
    </Stack>
  );
}
