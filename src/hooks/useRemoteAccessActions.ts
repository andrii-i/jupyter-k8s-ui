import { useState, useSyncExternalStore } from 'react';
import type { Workspace } from '../types';
import type { Editor } from '../constants';
import { useRemoteAccess, type RemoteAccess } from '../api';
import { remoteFolder, sshAlias } from '../utils';

// What the viewer can do with a workspace over SSH, and the dialog state the controls share.
export interface RemoteAccessActions extends RemoteAccess {
  // The alias the plugin routes, built from the cluster name and undefined without one.
  alias: string | undefined;
  // The folder the editor links open, where the workspace's storage is mounted.
  folder: string;
  // The setup dialog, and the editor it was last opened for (undefined from the setup entry); the editor outlives
  // the open flag so the dialog keeps its title through the closing transition.
  dialog: { open: boolean; editor: Editor | undefined };
  openDialog: (editor?: Editor) => void;
  closeDialog: () => void;
  // The viewer turned the setup dialog off for this cluster in this browser. An editor control then is the editor's
  // link; otherwise it opens the dialog, whose own button is that link.
  setupSkipped: boolean;
  skipSetup: () => void;
}

// The choice is kept in localStorage under the cluster's name: the dialog's steps set up one computer for one
// cluster's SSH entry. Every control on a page and every tab reads the same value.
const skippedKey = (clusterName: string) => `remote-setup-skipped:${clusterName}`;
const skippedListeners = new Set<() => void>();
function subscribeToSkipped(listener: () => void) {
  skippedListeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    skippedListeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

export function useRemoteAccessActions(workspace: Workspace): RemoteAccessActions {
  const remoteAccess = useRemoteAccess(workspace);
  const { clusterName } = remoteAccess;
  const [dialog, setDialog] = useState<{ open: boolean; editor: Editor | undefined }>({ open: false, editor: undefined });
  const alias = clusterName === undefined ? undefined : sshAlias(workspace, clusterName);
  const setupSkipped = useSyncExternalStore(subscribeToSkipped, () => clusterName !== undefined && localStorage.getItem(skippedKey(clusterName)) === 'true');
  // Closed when the SSH route goes away: the dialog unmounts without its onClose, and a flag left true would reopen
  // it by itself once the route is back.
  if (dialog.open && clusterName === undefined) setDialog({ ...dialog, open: false });
  return {
    ...remoteAccess,
    alias,
    folder: remoteFolder(workspace),
    dialog,
    openDialog: (editor) => setDialog({ open: true, editor }),
    closeDialog: () => setDialog((current) => ({ ...current, open: false })),
    setupSkipped,
    skipSetup: () => {
      if (clusterName === undefined) return;
      localStorage.setItem(skippedKey(clusterName), 'true');
      skippedListeners.forEach((listener) => listener());
    },
  };
}
