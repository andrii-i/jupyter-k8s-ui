import { describe, test, expect, mock, beforeEach, spyOn } from 'bun:test';
import { render, screen, cleanup, act, fireEvent, waitFor, within } from '@testing-library/react';
import { Routes, Route } from 'react-router-dom';
import { TestProviders, makeWorkspace, makeQueryClient, makeClusterAccess } from '../test-utils';
import { ApiError } from '../api/auth-interceptor';
import type { Workspace } from '../types';

const getClusterAccess = mock(async () => makeClusterAccess());
const stopWorkspace = mock(async (name: string) => ({ name }));

// Leaf-mock the API client, the pattern every suite here uses (see WorkspaceCard.test.tsx).
let workspace: Workspace;
mock.module('../api/client', () => ({
  apiClient: {
    getWorkspace: mock(async () => workspace),
    startWorkspace: mock(async () => ({})),
    stopWorkspace,
    getClusterAccess,
  },
}));

const { WorkspaceDetail } = await import('./WorkspaceDetail');
const { AuthProvider, authKeys } = await import('../context/AuthContext');

const alice = { displayUser: 'alice-raw-claim', k8sUser: 'alice' };

const sshWorkspace = () =>
  makeWorkspace({
    owner: 'alice',
    metadata: { namespace: 'team-b' },
    status: {
      accessURL: 'https://ws.example.com',
      conditions: [{ type: 'Available', status: 'True', reason: 'Ready', message: '' }],
      connectionTypes: ['web-ui', 'ssh-over-websocket'],
    },
  });

// viewerKnown false leaves the /me answer pending, as on a direct load of the page; a shared queryClient carries
// the cache from an earlier render.
async function renderDetail(ws: Workspace, { viewerKnown = true, queryClient = makeQueryClient() } = {}) {
  workspace = ws;
  if (viewerKnown) queryClient.setQueryData(authKeys.me, alice);
  await act(async () => {
    render(
      <TestProviders queryClient={queryClient} initialEntries={[`/workspace/${ws.metadata.name}`]}>
        <AuthProvider>
          <Routes>
            <Route path="/workspace/:name" element={<WorkspaceDetail />} />
          </Routes>
        </AuthProvider>
      </TestProviders>,
    );
    await new Promise((r) => setTimeout(r, 0));
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

beforeEach(() => {
  cleanup();
  localStorage.clear();
});

describe('WorkspaceDetail remote access row', () => {
  // The panel's editor controls in order, each with the link it carries, if any.
  const editorControls = () =>
    [...screen.queryAllByRole('button', { name: /^open in /i }), ...screen.queryAllByRole('link', { name: /^open in /i })].map((control) => [
      control.getAttribute('aria-label'),
      control.getAttribute('href'),
    ]);

  test('a browser app with the SSH route: Open workspace in the header; the Remote access panel has a button for every editor, the ssh command and the setup', async () => {
    await renderDetail(sshWorkspace());
    expect(await screen.findByRole('button', { name: /open workspace/i })).toBeDefined();
    expect(editorControls()).toEqual([
      ['Open in VS Code', null],
      ['Open in Cursor', null],
      ['Open in Kiro', null],
    ]);
    expect(screen.getByText('ssh test-ws.team-b.eks-demo.jk8s')).toBeDefined();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Setup instructions' }));
    });
    expect(screen.getByRole('heading', { name: 'Remote access setup' })).toBeDefined();
  });

  test("a click on one of the panel's editor buttons opens the dialog for that editor; with \"Don't show this again\" ticked there, the buttons become the editors' links and the one clicked has the focus again", async () => {
    await renderDetail(sshWorkspace());
    const control = await screen.findByRole('button', { name: 'Open in Cursor' });
    control.focus();
    await act(async () => {
      fireEvent.click(control);
    });
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Open in Cursor' })).toBeDefined();
    fireEvent.click(within(dialog).getByRole('checkbox', { name: "Don't show this again" }));
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('link', { name: 'Open in Cursor' }));
    });
    await waitFor(() => expect(screen.queryByRole('dialog') === null).toBe(true));
    expect(editorControls()).toEqual([
      ['Open in VS Code', 'vscode://vscode-remote/ssh-remote+test-ws.team-b.eks-demo.jk8s/home/jovyan?windowId=_blank'],
      ['Open in Cursor', 'cursor://vscode-remote/ssh-remote+test-ws.team-b.eks-demo.jk8s/home/jovyan?windowId=_blank'],
      ['Open in Kiro', 'kiro://vscode-remote/ssh-remote+test-ws.team-b.eks-demo.jk8s/home/jovyan?windowId=_blank'],
    ]);
    expect(document.activeElement === screen.getByRole('link', { name: 'Open in Cursor' })).toBe(true);
  });

  test('a VS Code workspace: the editor buttons and no Open workspace button', async () => {
    const ws = sshWorkspace();
    ws.spec.appType = 'vscode';
    await renderDetail(ws);
    expect((await screen.findAllByRole('button', { name: /^open in /i })).length).toBe(3);
    expect(screen.queryByRole('button', { name: /open workspace/i })).toBeNull();
  });

  test("while the viewer is unknown the page gives no reason, not the owner's own private workspace as another owner's", async () => {
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}));
    try {
      const ownVSCode = makeWorkspace({ owner: 'alice', spec: { accessType: 'OwnerOnly', appType: 'vscode' }, status: sshWorkspace().status });
      await renderDetail(ownVSCode, { viewerKnown: false });
      expect(await screen.findByText('Information')).toBeDefined();
      expect(screen.queryAllByText('Remote access')).toHaveLength(0);
      expect(screen.queryByText('Available to the owner only')).toBeNull();
      expect(editorControls()).toEqual([]);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  test('a cluster access answer that failed earlier shows nothing while its refetch is in flight', async () => {
    const queryClient = makeQueryClient();
    getClusterAccess.mockRejectedValueOnce(new ApiError('Invalid cluster name configuration', 500));
    await renderDetail(sshWorkspace(), { queryClient });
    expect(await screen.findByText('kubectl workspace open test-ws -n team-b')).toBeDefined();
    cleanup();
    getClusterAccess.mockImplementationOnce(() => new Promise(() => {}));
    await renderDetail(sshWorkspace(), { queryClient });
    expect(await screen.findByText('Information')).toBeDefined();
    expect(screen.queryByText('kubectl workspace open test-ws -n team-b')).toBeNull();
    expect(editorControls()).toEqual([]);
  });

  test('while the cluster access answer is pending the page shows neither the link nor the command', async () => {
    getClusterAccess.mockImplementationOnce(() => new Promise(() => {}));
    await renderDetail(sshWorkspace());
    expect(await screen.findByText('Information')).toBeDefined();
    expect(editorControls()).toEqual([]);
    expect(screen.queryByText('kubectl workspace open test-ws -n team-b')).toBeNull();
  });

  test.each([
    ['without the cluster access configuration', new ApiError('Cluster access configuration not available', 404)],
    ['when the cluster access request fails', new ApiError('Invalid cluster name configuration', 500)],
  ])('%s the panel carries the plugin command instead of the editor buttons and the setup link', async (_label, error) => {
    getClusterAccess.mockRejectedValueOnce(error);
    await renderDetail(sshWorkspace());
    expect(await screen.findByText('kubectl workspace open test-ws -n team-b')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Copy kubectl workspace open test-ws -n team-b' })).toBeDefined();
    expect(editorControls()).toEqual([]);
    expect(screen.queryAllByRole('button', { name: 'Setup instructions' })).toHaveLength(0);
  });

  // The reasons show on a workspace that has no browser UI to open instead, the vscode app type.
  test.each([
    ['a status without the field', 'Not enabled', makeWorkspace({ owner: 'alice', spec: { appType: 'vscode' } })],
    [
      'an editor type without the SSH route',
      "Through the platform's own tools",
      makeWorkspace({
        owner: 'alice',
        spec: { appType: 'vscode' },
        status: {
          accessURL: 'https://ws.example.com',
          conditions: [{ type: 'Available', status: 'True', reason: 'Ready', message: '' }],
          connectionTypes: ['web-ui', 'vscode-remote'],
        },
      }),
    ],
    [
      "another owner's private workspace",
      'Available to the owner only',
      makeWorkspace({
        owner: 'bob',
        spec: { accessType: 'OwnerOnly', appType: 'vscode' },
        status: {
          accessURL: 'https://ws.example.com',
          conditions: [{ type: 'Available', status: 'True', reason: 'Ready', message: '' }],
          connectionTypes: ['web-ui', 'ssh-over-websocket'],
        },
      }),
    ],
  ])('a running VS Code workspace with %s reads "%s" and offers no SSH control', async (_label, text, ws) => {
    getClusterAccess.mockClear();
    await renderDetail(ws);
    expect(await screen.findByText(text)).toBeDefined();
    expect(editorControls()).toEqual([]);
    expect(screen.queryByRole('button', { name: /copy ssh command/i })).toBeNull();
    expect(getClusterAccess).not.toHaveBeenCalled();
  });

  test.each([
    ['a browser app without the SSH route', makeWorkspace({ owner: 'alice' })],
    [
      'a stopped VS Code workspace',
      makeWorkspace({
        owner: 'alice',
        spec: { appType: 'vscode', desiredStatus: 'Stopped' },
        status: { conditions: [{ type: 'Stopped', status: 'True', reason: 'Stopped', message: '' }] },
      }),
    ],
  ])('%s has neither the panel nor a Remote access row', async (_label, ws) => {
    getClusterAccess.mockClear();
    await renderDetail(ws);
    expect(await screen.findByText('Information')).toBeDefined();
    expect(screen.queryAllByText('Remote access')).toHaveLength(0);
    expect(editorControls()).toEqual([]);
    expect(getClusterAccess).not.toHaveBeenCalled();
  });

  test("the panel's copy button puts the ssh command for the alias on the clipboard", async () => {
    await navigator.clipboard.writeText('');
    await renderDetail(sshWorkspace());
    const button = await screen.findByRole('button', { name: 'Copy ssh test-ws.team-b.eks-demo.jk8s' });
    await act(async () => {
      fireEvent.click(button);
    });
    expect(await navigator.clipboard.readText()).toBe('ssh test-ws.team-b.eks-demo.jk8s');
  });
});

describe('WorkspaceDetail status', () => {
  test('the Information table names the step the operator recorded and shows its message on hover', async () => {
    const message = 'Waiting for a node to run the pod';
    await renderDetail(
      makeWorkspace({
        owner: 'alice',
        status: { accessURL: '', conditions: [{ type: 'Progressing', status: 'True', reason: 'WaitingForNode', message }] },
      }),
    );
    expect((await screen.findByTitle(message)).textContent).toBe('Starting (provisioning node)');
  });
});

describe('WorkspaceDetail stop confirmation', () => {
  test('Stop asks first: Cancel sends no request and Confirm sends one', async () => {
    stopWorkspace.mockClear();
    await renderDetail(makeWorkspace({ owner: 'alice', spec: { storage: { size: '10Gi' } } }));
    const stop = await screen.findByRole('button', { name: 'Stop' });
    await act(async () => {
      fireEvent.click(stop);
    });
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('Stop workspace "Test WS" in the default namespace?');
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    });
    await waitFor(() => expect(screen.queryByRole('dialog') === null).toBe(true));
    expect(stopWorkspace).toHaveBeenCalledTimes(0);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    });
    await act(async () => {
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Stop' }));
      await new Promise((r) => setTimeout(r, 0));
    });
    await waitFor(() => expect(screen.queryByRole('dialog') === null).toBe(true));
    expect(stopWorkspace.mock.calls.map(([name]) => name)).toEqual(['test-ws']);
  });
});
