import { Alert, Dialog, DialogTitle, DialogContent, DialogContentText, DialogActions, Button } from '@mui/material';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  isDestructive?: boolean;
  isLoading?: boolean;
  loadingLabel?: string;
  // Why the confirmed action failed, for a caller that keeps the dialog open after a failure.
  error?: string;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
  isDestructive = false,
  isLoading = false,
  loadingLabel = 'Processing...',
  error,
}: ConfirmDialogProps) {
  // While the action runs, Escape and a click outside close nothing, like the disabled Cancel.
  return (
    <Dialog open={open} onClose={isLoading ? undefined : onCancel} aria-labelledby="confirm-dialog-title" aria-describedby="confirm-dialog-description">
      <DialogTitle id="confirm-dialog-title">{title}</DialogTitle>
      <DialogContent>
        <DialogContentText id="confirm-dialog-description">{message}</DialogContentText>
        {error && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {error}
          </Alert>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onCancel} variant="outlined" disabled={isLoading}>
          {cancelLabel}
        </Button>
        {/* The dialog stays clickable while it fades out; a click then confirms nothing. */}
        <Button onClick={open ? onConfirm : undefined} variant="contained" color={isDestructive ? 'error' : 'primary'} disabled={isLoading}>
          {isLoading ? loadingLabel : confirmLabel}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
