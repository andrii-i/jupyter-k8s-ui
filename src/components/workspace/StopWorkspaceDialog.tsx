import type { Workspace } from '../../types';
import { useStopWorkspace } from '../../api';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { strings } from '../../constants';
import { keepsFilesWhenStopped } from '../../utils';

interface StopWorkspaceDialogProps {
  workspace: Workspace;
  open: boolean;
  onClose: () => void;
}

// The confirmation behind a Stop button. The stop request goes out on Confirm only, and the dialog stays open with
// Confirm disabled until the request is answered.
export function StopWorkspaceDialog({ workspace, open, onClose }: StopWorkspaceDialogProps) {
  const stopMutation = useStopWorkspace();
  const { metadata, spec } = workspace;

  return (
    <ConfirmDialog
      open={open}
      title={strings.workspace.stopTitle}
      message={strings.workspace.stopMessage(spec.displayName ?? metadata.name, metadata.namespace, keepsFilesWhenStopped(spec))}
      confirmLabel={strings.workspace.stop}
      onConfirm={() => stopMutation.mutate(metadata.name, { onSettled: onClose })}
      onCancel={onClose}
      isLoading={stopMutation.isPending}
    />
  );
}
