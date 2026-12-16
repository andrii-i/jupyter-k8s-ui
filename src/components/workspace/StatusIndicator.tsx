import { Typography } from '@mui/material';
import { Circle } from '@mui/icons-material';
import { getStatusColor, type WorkspaceStatus } from '../../utils';

interface StatusIndicatorProps {
  status: WorkspaceStatus;
  label: string;
  // Shown on hover: the condition's message, such as why a start failed.
  title?: string;
}

// End-to-end tests find the status by the test id. The dot is part of the label's first line, so it stays next to
// the word where the label wraps.
export function StatusIndicator({ status, label, title }: StatusIndicatorProps) {
  const color = getStatusColor(status);
  return (
    <Typography variant="body2" fontWeight={500} component="div" title={title} data-testid="workspace-status">
      <Circle sx={{ fontSize: 10, mr: 1, color: color === 'default' ? 'text.disabled' : `${color}.main` }} />
      {label}
    </Typography>
  );
}
