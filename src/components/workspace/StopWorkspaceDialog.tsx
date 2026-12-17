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

// The confirmation behind a Stop button; the stop request goes out on Confirm only.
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
      onConfirm={() => stopMutation.mutate(metadata.name, { onSettled: onClose })}
      onCancel={onClose}
      isDestructive={!kept.storage && !kept.volumes}
      isLoading={stopMutation.isPending}
    />
  );
}
