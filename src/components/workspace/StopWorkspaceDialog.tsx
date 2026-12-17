import type { Workspace } from '../../types';
import { useStopWorkspace } from '../../api';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { strings } from '../../constants';
import { mountedClaims, workspaceTitle } from '../../utils';

interface StopWorkspaceDialogProps {
  workspace: Workspace;
  open: boolean;
  onClose: () => void;
}

// The confirmation behind a Stop button; the stop request goes out on Confirm only. A request that fails leaves the
// dialog open with the reason, until the next try or until the dialog is left.
export function StopWorkspaceDialog({ workspace, open, onClose }: StopWorkspaceDialogProps) {
  const stopMutation = useStopWorkspace();
  const { metadata, spec } = workspace;
  // What the workspace writes outlasts its pod in its own storage and on claims it mounts read-write.
  const kept = { storage: spec.storage !== undefined, volumes: mountedClaims(spec).some((volume) => !volume.readOnly) };

  return (
    <ConfirmDialog
      open={open}
      title={strings.workspace.stopTitle}
      message={strings.workspace.stopMessage(workspaceTitle(workspace), metadata.namespace, kept)}
      confirmLabel={strings.workspace.stop}
      onConfirm={() => stopMutation.mutate(metadata.name, { onSuccess: onClose })}
      onCancel={() => {
        stopMutation.reset();
        onClose();
      }}
      isDestructive={!kept.storage && !kept.volumes}
      isLoading={stopMutation.isPending}
      error={stopMutation.error?.message}
    />
  );
}
