import { describe, test, expect, mock, beforeEach, spyOn } from 'bun:test';
import { render, screen, cleanup, act, fireEvent, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import { TestProviders, makeWorkspace, makeQueryClient, makeClusterAccess } from '../../test-utils';

const getClusterAccess = mock(async () => makeClusterAccess());
const stopWorkspace = mock(async (name: string) => ({ name }));

// Leaf-mock the API client (the pattern every suite here uses) and run the real hooks
// against it. Mocking the ../../api or ../../context barrels instead leaks into every
// test file that runs after this one: bun module mocks are process-global and never
// restored, and file order varies by filesystem, so a barrel mock breaks other suites
// only on some machines.
mock.module('../../api/client', () => ({
  apiClient: {
    startWorkspace: mock(async () => ({})),
    stopWorkspace,
    deleteWorkspace: mock(async () => ({})),
    getClusterAccess,
  },
}));

const { WorkspaceCard } = await import('./WorkspaceCard');
const { AuthProvider, authKeys } = await import('../../context/AuthContext');

// The signed-in user. `displayUser` (raw OIDC claim, display-only) and `k8sUser` (the
// authoritative K8s username `created-by` holds) are deliberately different: ownership
// must compare against k8sUser, so the owner annotations in these tests use 'alice'
// (== k8sUser) while displayUser is a distinct claim. Comparing against displayUser
// instead would fail the owner-gating tests (#57).
const alice = { displayUser: 'alice-raw-claim', k8sUser: 'alice' };

function LocationProbe() {
  const { pathname, search } = useLocation();
  return <div data-testid="location">{pathname + search}</div>;
}

async function renderCard(
  ws: ReturnType<typeof makeWorkspace>,
  extra?: React.ReactNode,
  { viewer = alice }: { viewer?: { displayUser: string; k8sUser: string | null } } = {},
) {
  const queryClient = makeQueryClient();
  // Seed the me-query (fresh for its 5-minute staleTime), so AuthProvider resolves
  // without a fetch, the same trick TestProviders uses for the namespace bootstrap.
  queryClient.setQueryData(authKeys.me, viewer);
  const tree = (workspace: ReturnType<typeof makeWorkspace>) => (
    <TestProviders queryClient={queryClient}>
      <AuthProvider>
        <WorkspaceCard workspace={workspace} />
        {extra}
      </AuthProvider>
    </TestProviders>
  );
  let result!: ReturnType<typeof render>;
  // Render, then flush a second act() scope: react-query's batched notify lands after the
  // rendering act exits, so a single scope would leave that commit outside act.
  await act(async () => {
    result = render(tree(ws));
    await new Promise((r) => setTimeout(r, 0));
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  // The same card with the workspace as a later poll returns it.
  const rerenderCard = async (next: ReturnType<typeof makeWorkspace>) => {
    await act(async () => {
      result.rerender(tree(next));
      await new Promise((r) => setTimeout(r, 0));
    });
  };
  return { ...result, rerenderCard };
}

async function openKebab() {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /more options/i }));
  });
}

beforeEach(() => {
  cleanup();
});

describe('WorkspaceCard', () => {
  test('shows Running status when workspace is running + available', async () => {
    const ws = makeWorkspace({ owner: 'alice' });
    await renderCard(ws);
    expect(screen.getByTestId('workspace-status').textContent).toBe('Running');
  });

  test('shows Stopped status when desiredStatus is Stopped', async () => {
    const ws = makeWorkspace({
      owner: 'alice',
      spec: { desiredStatus: 'Stopped', displayName: 'Test', image: 'img', accessType: 'Public', ownershipType: 'OwnerOnly' },
      status: { accessURL: '', conditions: [] },
    });
    await renderCard(ws);
    expect(screen.getByText('Stopped')).toBeDefined();
  });

  test('shows Starting when running but not yet available', async () => {
    const ws = makeWorkspace({
      owner: 'alice',
      status: {
        accessURL: '',
        conditions: [{ type: 'Progressing', status: 'True', reason: '', message: '' }],
      },
    });
    await renderCard(ws);
    expect(screen.getByText('Starting')).toBeDefined();
  });

  test('shows displayName when set, falls back to name', async () => {
    const ws = makeWorkspace({
      owner: 'alice',
      spec: { displayName: 'My Display', image: 'i', desiredStatus: 'Running', accessType: 'Public', ownershipType: 'OwnerOnly' },
    });
    await renderCard(ws);
    expect(screen.getByText('My Display')).toBeDefined();
  });
});

describe('WorkspaceCard accelerator chip', () => {
  test('renders a count + friendly label chip when an accelerator limit is present', async () => {
    const ws = makeWorkspace({ owner: 'alice' });
    ws.spec.resources = { limits: { cpu: '2', memory: '4Gi', 'nvidia.com/gpu': '1' } };
    await renderCard(ws);
    expect(screen.getByText('1 GPU')).toBeDefined();
  });

  test('renders nothing accelerator-related without such a limit', async () => {
    const ws = makeWorkspace({ owner: 'alice' });
    ws.spec.resources = { limits: { cpu: '2', memory: '4Gi' } };
    await renderCard(ws);
    expect(screen.queryByText(/GPU/)).toBeNull();
  });

  test('stored quantities the sliders cannot produce round to 2 decimals', async () => {
    const ws = makeWorkspace({ owner: 'alice' });
    // "1G" is 10^9 bytes = 0.9313… Gi; "1500m" is 1.5 cores — both must not render raw floats.
    ws.spec.resources = { limits: { cpu: '1500m', memory: '1G' } };
    ws.spec.storage = { size: '2G' };
    await renderCard(ws);
    expect(screen.getByText('1.5 CPU')).toBeDefined();
    expect(screen.getByText(/^0\.93 GiB$/)).toBeDefined();
    expect(screen.getByText(/^1\.86 GiB$/)).toBeDefined();
  });

  test('ephemeral-storage limits never render as accelerator chips (unprefixed keys are built-ins)', async () => {
    const ws = makeWorkspace({ owner: 'alice' });
    ws.spec.resources = { limits: { cpu: '2', memory: '4Gi', 'ephemeral-storage': '1073741824' } };
    await renderCard(ws);
    expect(screen.queryByText(/ephemeral-storage/)).toBeNull();
  });

  test('a tiny nonzero quantity renders as <0.01, never as 0', async () => {
    const ws = makeWorkspace({ owner: 'alice' });
    ws.spec.resources = { limits: { cpu: '1m', memory: '4Gi' } };
    await renderCard(ws);
    expect(screen.getByText('<0.01 CPU')).toBeDefined();
  });
});

describe('WorkspaceCard status detail', () => {
  test('a Starting card names the recorded step and shows the message on hover', async () => {
    const message = 'Waiting for a node to run the pod';
    const ws = makeWorkspace({
      owner: 'alice',
      status: { accessURL: '', conditions: [{ type: 'Progressing', status: 'True', reason: 'WaitingForNode', message }] },
    });
    await renderCard(ws);
    expect(screen.getByTitle(message).textContent).toBe('Starting (provisioning node)');
    expect(screen.getByLabelText('Test WS workspace, Starting (provisioning node)')).toBeDefined();
  });

  test('without a reason the status has no hover text and the accessible name is the bare word', async () => {
    const ws = makeWorkspace({
      owner: 'alice',
      status: { accessURL: '', conditions: [{ type: 'Progressing', status: 'True', reason: '', message: '' }] },
    });
    await renderCard(ws);
    expect(screen.getByText('Starting').closest('[title]')).toBeNull();
    expect(screen.getByLabelText('Test WS workspace, Starting')).toBeDefined();
  });
});

describe('WorkspaceCard title', () => {
  test('a workspace stored with an empty display name goes by its resource name: in the title link, the card label and the stop and delete confirmations', async () => {
    await renderCard(makeWorkspace({ owner: 'alice', spec: { displayName: '' } }));
    expect(screen.getByRole('link', { name: 'test-ws' }).getAttribute('href')).toBe('/workspace/test-ws?namespace=default');
    expect(screen.getByLabelText('test-ws workspace, Running')).toBeDefined();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^stop$/i }));
    });
    expect(screen.getByRole('dialog').textContent).toContain('Stop workspace "test-ws" in the default namespace?');
    await act(async () => {
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    });
    await waitFor(() => expect(screen.queryByRole('dialog') === null).toBe(true));
    await openKebab();
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: /delete/i }));
    });
    expect(screen.getByRole('dialog').textContent).toContain('Are you sure you want to delete "test-ws" in the default namespace?');
  });
});

describe('WorkspaceCard navigation', () => {
  // A bare /workspace/<name> would resolve the detail fetch against the cookie's
  // namespace, 404ing when this list was reached via a ?namespace= deep link.
  test.each([
    ['the title', async () => fireEvent.click(screen.getByRole('link', { name: 'Test WS' }))],
    [
      'View details in the menu',
      async () => {
        await openKebab();
        fireEvent.click(screen.getByRole('menuitem', { name: 'View details' }));
      },
    ],
  ])('%s leads to the detail page, carrying the workspace namespace', async (_label, go) => {
    const ws = makeWorkspace({ owner: 'alice', metadata: { namespace: 'team-b' } });
    await renderCard(ws, <LocationProbe />);
    await act(go);
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/workspace/test-ws?namespace=team-b'));
  });
});

// An existing claim a workspace mounts besides its own storage, as a template's default volumes put it into the spec.
const TEAM_VOLUME = { name: 'team', mountPath: '/home/jovyan/shared', persistentVolumeClaimName: 'team' };

describe('WorkspaceCard delete confirmation', () => {
  async function openDeleteDialog(ws: ReturnType<typeof makeWorkspace>) {
    await renderCard(ws);
    await openKebab();
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: /delete/i }));
    });
    return screen.getByRole('dialog');
  }

  test.each([
    ['storage of a stated size', { storage: { size: '10Gi' } }, 'Its 10 GiB of storage and all files in it are deleted with it. '],
    // The operator records an unstated size as "0" and gives the workspace a volume of its default size.
    ['storage of an unstated size', { storage: { size: '0', mountPath: '/data' } }, 'Its storage and all files in it are deleted with it. '],
    ['no storage', {}, ''],
    ['only an emptyDir volume', { volumes: [{ name: 'scratch', mountPath: '/scratch', emptyDir: {} }] }, ''],
    [
      'storage and a mounted claim',
      { storage: { size: '10Gi' }, volumes: [TEAM_VOLUME] },
      'Its 10 GiB of storage and all files in it are deleted with it. Files on the persistent volumes it mounts are kept. ',
    ],
  ])('names the workspace and its namespace and says what goes with it: %s', async (_label, spec, consequence) => {
    const dialog = await openDeleteDialog(makeWorkspace({ owner: 'alice', spec }));
    expect(dialog.textContent).toContain(`Are you sure you want to delete "Test WS" in the default namespace? ${consequence}This action cannot be undone.`);
  });
});

describe('WorkspaceCard stop confirmation', () => {
  async function openStopDialog(ws: ReturnType<typeof makeWorkspace>) {
    await renderCard(ws);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^stop$/i }));
    });
    return screen.getByRole('dialog');
  }
  const stopRequests = () => stopWorkspace.mock.calls.map(([name]) => name);

  beforeEach(() => {
    stopWorkspace.mockClear();
  });

  test('Stop asks first, saying what ends and that the storage is kept, and Cancel sends no request', async () => {
    const dialog = await openStopDialog(makeWorkspace({ owner: 'alice', spec: { storage: { size: '10Gi' } } }));
    expect(dialog.textContent).toContain(
      'Stop workspace "Test WS" in the default namespace? All processes running in it will be terminated, including kernels and terminals. Only files in its storage are kept.',
    );
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    });
    await waitFor(() => expect(screen.queryByRole('dialog') === null).toBe(true));
    expect(stopRequests()).toEqual([]);
  });

  test.each([
    [
      'storage and a mounted claim',
      { storage: { size: '10Gi' }, volumes: [TEAM_VOLUME] },
      'Only files in its storage and on the persistent volumes it mounts are kept.',
    ],
    ['a mounted claim only', { volumes: [TEAM_VOLUME] }, 'Only files on the persistent volumes it mounts are kept.'],
    ['only a claim mounted read-only', { volumes: [{ ...TEAM_VOLUME, readOnly: true }] }, 'It has no storage, so its files will be lost.'],
    ['only an emptyDir volume', { volumes: [{ name: 'scratch', mountPath: '/scratch', emptyDir: {} }] }, 'It has no storage, so its files will be lost.'],
    ['neither storage nor volumes', {}, 'It has no storage, so its files will be lost.'],
  ])('a workspace with %s is told what is kept', async (_label, spec, sentence) => {
    const dialog = await openStopDialog(makeWorkspace({ owner: 'alice', spec }));
    expect(dialog.textContent).toContain(`including kernels and terminals. ${sentence}`);
  });

  test("the dialog's Stop has the color of the delete dialog's Delete for a workspace that keeps no files, and for no other", async () => {
    const color = (button: HTMLElement) => getComputedStyle(button).backgroundColor;
    await renderCard(makeWorkspace({ owner: 'alice' }));
    await openKebab();
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: /delete/i }));
    });
    const destructive = color(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    const sameAsDelete: boolean[] = [];
    for (const spec of [{ storage: { size: '10Gi' } }, { volumes: [TEAM_VOLUME] }, { volumes: [{ ...TEAM_VOLUME, readOnly: true }] }, {}]) {
      cleanup();
      const dialog = await openStopDialog(makeWorkspace({ owner: 'alice', spec }));
      sameAsDelete.push(color(within(dialog).getByRole('button', { name: 'Stop' })) === destructive);
    }
    expect(sameAsDelete).toEqual([false, false, true, true]);
  });

  test('a stop request that fails leaves the dialog open with the reason, and Cancel clears it for the next opening', async () => {
    stopWorkspace.mockRejectedValueOnce(new Error('workspaces "test-ws" is forbidden'));
    const dialog = await openStopDialog(makeWorkspace({ owner: 'alice' }));
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Stop' }));
    });
    expect((await within(dialog).findByRole('alert')).textContent).toBe('workspaces "test-ws" is forbidden');
    // Longer than the dialog's exit, so a dialog that closed on the failure would be gone by now.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 300));
    });
    expect(dialog.isConnected).toBe(true);
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    });
    await waitFor(() => expect(screen.queryByRole('dialog') === null).toBe(true));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^stop$/i }));
    });
    expect(within(screen.getByRole('dialog')).queryByRole('alert') === null).toBe(true);
    expect(stopRequests()).toEqual(['test-ws']);
  });

  test('Confirm sends one stop request: until the answer the dialog stays open and disabled and Escape closes nothing, and a click while it closes sends nothing', async () => {
    let answer!: () => void;
    stopWorkspace.mockImplementationOnce(
      (name: string) =>
        new Promise((resolve) => {
          answer = () => resolve({ name });
        }),
    );
    const dialog = await openStopDialog(makeWorkspace({ owner: 'alice' }));
    const confirm = within(dialog).getByRole('button', { name: 'Stop' }) as HTMLButtonElement;
    await act(async () => {
      fireEvent.click(confirm);
      await new Promise((r) => setTimeout(r, 0));
    });
    await act(async () => {
      fireEvent.keyDown(dialog, { key: 'Escape' });
      // Longer than the dialog's exit, so a dialog that closed on the click or on Escape would be gone by now.
      await new Promise((r) => setTimeout(r, 300));
    });
    expect(confirm.isConnected && confirm.disabled).toBe(true);
    await act(async () => {
      answer();
      await new Promise((r) => setTimeout(r, 0));
    });
    // The answered dialog is still fading out, so its button takes the click.
    expect(confirm.isConnected && !confirm.disabled).toBe(true);
    fireEvent.click(confirm);
    await waitFor(() => expect(screen.queryByRole('dialog') === null).toBe(true));
    expect(stopRequests()).toEqual(['test-ws']);
  });
});

describe('WorkspaceCard open controls', () => {
  const VSCODE = 'vscode://vscode-remote/ssh-remote+test-ws.default.eks-demo.jk8s/home/jovyan?windowId=_blank';
  const CURSOR = 'cursor://vscode-remote/ssh-remote+test-ws.default.eks-demo.jk8s/home/jovyan?windowId=_blank';
  const KIRO = 'kiro://vscode-remote/ssh-remote+test-ws.default.eks-demo.jk8s/home/jovyan?windowId=_blank';

  const sshWorkspace = (overrides: Parameters<typeof makeWorkspace>[0] = {}) =>
    makeWorkspace({
      owner: 'alice',
      status: {
        accessURL: 'https://ws.example.com',
        conditions: [{ type: 'Available', status: 'True', reason: 'Ready', message: '' }],
        connectionTypes: ['web-ui', 'ssh-over-websocket'],
      },
      ...overrides,
    });
  const vscodeWorkspace = (overrides: Parameters<typeof makeWorkspace>[0] = {}) => sshWorkspace({ spec: { appType: 'vscode' }, ...overrides });

  // The menu's entries in order.
  const menuEntries = () => screen.getAllByRole('menuitem').map((item) => item.textContent);
  async function openOtherEditors() {
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Other editors' }));
    });
  }
  // The card's ways into an editor in order, each with its address if it is a link: the control, then the entries
  // under its arrow.
  async function editorWays() {
    const button = screen.queryByRole('link', { name: /^open in /i }) ?? screen.getByRole('button', { name: /^open in /i });
    await openOtherEditors();
    const ways = [button, ...screen.getAllByRole('menuitem')].map((way) => [way.textContent, way.tagName === 'A' ? way.getAttribute('href') : null]);
    await act(async () => {
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    });
    await waitFor(() => expect(screen.queryByRole('menu') === null).toBe(true));
    return ways;
  }
  const noPrimary = () => {
    expect(screen.queryByRole('button', { name: /^open$/i }) === null).toBe(true);
    expect(screen.queryByText(/^Open in /) === null).toBe(true);
  };
  // A click on the card's VS Code control, which opens its setup dialog.
  async function openVSCodeDialog() {
    const control = await screen.findByRole('button', { name: 'Open in VS Code' });
    await act(async () => {
      fireEvent.click(control);
    });
    return screen.getByRole('dialog');
  }
  // The same click, then the dialog's own Open button, with "Don't show this again" ticked or not.
  async function openThroughDialog({ tick }: { tick: boolean }) {
    const dialog = await openVSCodeDialog();
    const box = within(dialog).getByRole('checkbox', { name: "Don't show this again" }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    if (tick) fireEvent.click(box);
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('link', { name: 'Open in VS Code' }));
    });
    await waitFor(() => expect(screen.queryByRole('dialog') === null).toBe(true));
  }
  const NO_LINKS = [
    ['Open in VS Code', null],
    ['Open in Cursor', null],
    ['Open in Kiro', null],
  ];

  beforeEach(() => {
    getClusterAccess.mockClear();
    localStorage.clear();
  });

  // The card's controls in keyboard order, by accessible name: the title, the menu button, then the footer's.
  const controls = () =>
    Array.from(
      screen.getByLabelText(/^Test WS workspace,/).querySelectorAll('a, button'),
      (control) => control.getAttribute('aria-label') ?? control.textContent,
    );

  test.each([
    ['the owner of a running browser app', makeWorkspace({ owner: 'alice' }), ['Stop', 'Open']],
    ['the owner of a running VS Code workspace', vscodeWorkspace(), ['Stop', 'Open in VS Code', 'Other editors']],
    ['the owner of a browser app with the SSH route', sshWorkspace(), ['Stop', 'Open', 'Open in VS Code', 'Other editors']],
    // An address alone does not make a workspace openable; it has to be available.
    [
      'the owner of a workspace that is not available yet',
      makeWorkspace({
        owner: 'alice',
        status: { accessURL: 'https://ws.example.com', conditions: [{ type: 'Progressing', status: 'True', reason: 'PullingImage', message: '' }] },
      }),
      ['Stop'],
    ],
    [
      'the owner of a stopped workspace',
      makeWorkspace({
        owner: 'alice',
        spec: { desiredStatus: 'Stopped' },
        status: { accessURL: '', conditions: [{ type: 'Stopped', status: 'True', reason: 'Stopped', message: '' }] },
      }),
      ['Start', 'Edit'],
    ],
    ['a visitor of a Public browser app', makeWorkspace({ owner: 'bob' }), ['Open']],
    ['a visitor of a Public VS Code workspace', vscodeWorkspace({ owner: 'bob' }), ['Open in VS Code', 'Other editors']],
    ["a visitor of another owner's private workspace", makeWorkspace({ owner: 'bob', spec: { accessType: 'OwnerOnly' } }), []],
  ])('%s gets Start or Stop first and the open controls last, or "View only" in a footer without a control', async (_label, ws, footer) => {
    await renderCard(ws);
    await waitFor(() => expect(controls()).toEqual(['Test WS', 'More options', ...footer]));
    expect(screen.queryByText('View only') !== null).toBe(footer.length === 0);
  });

  // The detail page gives such a visitor a way in: the plugin's open command, or the note about the platform's tools.
  test.each([
    [
      'whose cluster name the server does not give',
      vscodeWorkspace({ owner: 'bob' }),
      () => getClusterAccess.mockRejectedValueOnce(new Error('cluster access is not configured')),
    ],
    [
      "reached through a platform's own tools",
      vscodeWorkspace({ owner: 'bob', status: { ...vscodeWorkspace().status, connectionTypes: ['web-ui', 'vscode-remote'] } }),
      () => {},
    ],
  ])('a visitor of a Public VS Code workspace %s gets a footer without a control and without "View only"', async (_label, ws, arrange) => {
    arrange();
    await renderCard(ws);
    expect(controls()).toEqual(['Test WS', 'More options']);
    expect(screen.queryByText('View only') === null).toBe(true);
  });

  test('a viewer whose Kubernetes username the server could not resolve reads no "View only" on what may be their own workspace', async () => {
    await renderCard(makeWorkspace({ owner: 'alice', spec: { accessType: 'OwnerOnly' } }), undefined, { viewer: { ...alice, k8sUser: null } });
    expect(controls()).toEqual(['Test WS', 'More options']);
    expect(screen.queryByText('View only') === null).toBe(true);
  });

  test("a browser app with the SSH route: the web Open, the default editor's button with the other editors under its arrow, none of them a link, and a menu with the copy and the setup entries before Delete", async () => {
    await renderCard(sshWorkspace());
    expect(screen.getByRole('button', { name: /^open$/i })).toBeDefined();
    expect(await editorWays()).toEqual(NO_LINKS);
    await openKebab();
    expect(screen.getByText('Remote access')).toBeDefined();
    expect(menuEntries()).toEqual(['View details', 'Copy SSH command', 'Setup instructions', 'Delete']);
  });

  test('a click on the VS Code button opens its dialog, whose open command names the context and no editor and whose button is the link', async () => {
    await renderCard(vscodeWorkspace());
    const dialog = await openVSCodeDialog();
    expect(within(dialog).getByRole('heading', { name: 'Open in VS Code' })).toBeDefined();
    expect(within(dialog).getByText('If the editor cannot connect, this command signs you in and opens it:')).toBeDefined();
    expect(within(dialog).getByText('kubectl workspace open test-ws -n default --context eks-demo')).toBeDefined();
    expect(within(dialog).getByRole('link', { name: 'Open in VS Code' }).getAttribute('href')).toBe(VSCODE);
  });

  test('Open in the dialog closes it and leaves the controls as they are; with "Don\'t show this again" ticked they become the editors\' links, which open no dialog and close the menu', async () => {
    await renderCard(vscodeWorkspace());
    expect((await screen.findByRole('button', { name: 'Open in VS Code' })).getAttribute('aria-haspopup')).toBe('dialog');
    await openThroughDialog({ tick: false });
    expect(await editorWays()).toEqual(NO_LINKS);
    await openThroughDialog({ tick: true });
    expect(await editorWays()).toEqual([
      ['Open in VS Code', VSCODE],
      ['Open in Cursor', CURSOR],
      ['Open in Kiro', KIRO],
    ]);
    expect(screen.getByRole('link', { name: 'Open in VS Code' }).getAttribute('aria-haspopup')).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole('link', { name: 'Open in VS Code' }));
    });
    await openOtherEditors();
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: 'Open in Cursor' }));
    });
    await waitFor(() => expect(screen.queryByRole('menu') === null).toBe(true));
    expect(screen.queryByRole('dialog') === null).toBe(true);
  });

  test('the control that opened the dialog has the keyboard focus again once the dialog has turned it into a link', async () => {
    await renderCard(vscodeWorkspace());
    (await screen.findByRole('button', { name: 'Open in VS Code' })).focus();
    await openThroughDialog({ tick: true });
    expect(document.activeElement === screen.getByRole('link', { name: 'Open in VS Code' })).toBe(true);
  });

  test("a second click on the dialog's Open while the dialog closes follows no link", async () => {
    await renderCard(vscodeWorkspace());
    const open = within(await openVSCodeDialog()).getByRole('link', { name: 'Open in VS Code' });
    // fireEvent returns false for an event whose default action was prevented.
    const followed: boolean[] = [];
    await act(async () => {
      followed.push(fireEvent.click(open));
    });
    await act(async () => {
      followed.push(fireEvent.click(open));
    });
    expect(followed).toEqual([true, false]);
  });

  test('Close drops a tick: the next opening has the box unticked and the controls stay as they are', async () => {
    await renderCard(vscodeWorkspace());
    const dialog = await openVSCodeDialog();
    fireEvent.click(within(dialog).getByRole('checkbox', { name: "Don't show this again" }));
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    });
    await waitFor(() => expect(screen.queryByRole('dialog') === null).toBe(true));
    await openThroughDialog({ tick: false });
    expect(await editorWays()).toEqual(NO_LINKS);
  });

  test('the choice reaches the other cards on the page and a page loaded later, and no card of another cluster', async () => {
    const other = vscodeWorkspace({ name: 'other-ws', spec: { appType: 'vscode', displayName: 'Other WS' } });
    await renderCard(vscodeWorkspace(), <WorkspaceCard workspace={other} />);
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Open in VS Code' })).toHaveLength(2));
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Open in VS Code' })[0]);
    });
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('checkbox', { name: "Don't show this again" }));
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('link', { name: 'Open in VS Code' }));
    });
    await waitFor(() => expect(screen.getAllByRole('link', { name: 'Open in VS Code' })).toHaveLength(2));

    cleanup();
    await renderCard(vscodeWorkspace());
    expect(await screen.findByRole('link', { name: 'Open in VS Code' })).toBeDefined();

    cleanup();
    getClusterAccess.mockImplementationOnce(async () => makeClusterAccess({ clusterName: 'eks-other' }));
    await renderCard(vscodeWorkspace());
    expect(await screen.findByRole('button', { name: 'Open in VS Code' })).toBeDefined();
  });

  test('a change of the choice in another tab reaches a card already on screen', async () => {
    await renderCard(vscodeWorkspace());
    await openThroughDialog({ tick: true });
    expect(screen.getByRole('link', { name: 'Open in VS Code' })).toBeDefined();
    // Another tab's change reaches this one as a storage event; here the other tab clears the stored choice.
    await act(async () => {
      localStorage.clear();
      window.dispatchEvent(new StorageEvent('storage'));
    });
    expect(screen.getByRole('button', { name: 'Open in VS Code' })).toBeDefined();
  });

  test("storage mounted at /data: the dialog's open command names that folder, and its button and the card's links open it", async () => {
    await renderCard(vscodeWorkspace({ spec: { appType: 'vscode', storage: { size: '10Gi', mountPath: '/data' } } }));
    const atData = (link: string) => link.replace('/home/jovyan', '/data');
    const dialog = await openVSCodeDialog();
    expect(within(dialog).getByText('kubectl workspace open test-ws -n default --context eks-demo --remote-path /data')).toBeDefined();
    expect(within(dialog).getByRole('link', { name: 'Open in VS Code' }).getAttribute('href')).toBe(atData(VSCODE));
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    });
    await waitFor(() => expect(screen.queryByRole('dialog') === null).toBe(true));
    await openThroughDialog({ tick: true });
    expect((await editorWays()).map(([, href]) => href)).toEqual([VSCODE, CURSOR, KIRO].map(atData));
  });

  test.each([
    ['by a click', (entry: HTMLElement) => fireEvent.click(entry)],
    ['by Enter, which reaches the entry without a click event', (entry: HTMLElement) => fireEvent.keyDown(entry, { key: 'Enter' })],
  ])('the arrow says whether its menu is open, and choosing an editor closes the menu: %s', async (_way, choose) => {
    await renderCard(vscodeWorkspace());
    const arrow = await screen.findByRole('button', { name: 'Other editors' });
    expect(arrow.getAttribute('aria-expanded')).toBe('false');
    await openOtherEditors();
    expect(arrow.getAttribute('aria-expanded')).toBe('true');
    await act(async () => {
      choose(screen.getByRole('menuitem', { name: 'Open in Cursor' }));
    });
    // The setup dialog now hides everything else from role queries, an open menu included.
    await waitFor(() => expect(screen.queryByRole('menu', { hidden: true }) === null).toBe(true));
    expect(arrow.getAttribute('aria-expanded')).toBe('false');
  });

  test("an editor under the arrow opens the dialog named after it, with that editor's download link and Remote-SSH extension and no other editor's", async () => {
    await renderCard(vscodeWorkspace());
    await screen.findByRole('button', { name: 'Open in VS Code' });
    await openOtherEditors();
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: 'Open in Kiro' }));
    });
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Open in Kiro' })).toBeDefined();
    const links = within(dialog)
      .getAllByRole('link')
      .map((link) => [link.textContent, link.getAttribute('href')]);
    expect(links.slice(0, 2)).toEqual([
      ['Kiro', 'https://kiro.dev/'],
      ['jeanp413.open-remote-ssh', 'kiro:extension/jeanp413.open-remote-ssh'],
    ]);
    expect(links.map(([text]) => text).filter((text) => /VS Code|Cursor|remote-ssh$/.test(text ?? ''))).toEqual(['jeanp413.open-remote-ssh']);
    expect(within(dialog).getByRole('link', { name: 'install instructions' }).getAttribute('href')).toBe(
      'https://github.com/jupyter-infra/kubectl-workspace#install',
    );
    expect(within(dialog).getByRole('link', { name: 'Open in Kiro' }).getAttribute('href')).toBe(KIRO);
    expect(within(dialog).getByText('kubectl workspace ssh-config --write --context eks-demo --cluster-name eks-demo')).toBeDefined();
    expect(within(dialog).getByText('ssh test-ws.default.eks-demo.jk8s')).toBeDefined();
    expect(within(dialog).getByText('kubectl workspace open test-ws -n default --context eks-demo --editor kiro')).toBeDefined();
  });

  test("the setup entry closes the menu and opens the dialog under its own title; it ends with every editor's button and a click on one leaves it as it is", async () => {
    await renderCard(sshWorkspace());
    await openKebab();
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: 'Setup instructions' }));
    });
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Remote access setup' })).toBeDefined();
    const links = within(dialog)
      .getAllByRole('link')
      .map((link) => [link.textContent, link.getAttribute('href')]);
    expect(links.slice(0, 6)).toEqual([
      ['VS Code', 'https://code.visualstudio.com/'],
      ['Cursor', 'https://cursor.com/'],
      ['Kiro', 'https://kiro.dev/'],
      ['ms-vscode-remote.remote-ssh', 'vscode:extension/ms-vscode-remote.remote-ssh'],
      ['anysphere.remote-ssh', 'cursor:extension/anysphere.remote-ssh'],
      ['jeanp413.open-remote-ssh', 'kiro:extension/jeanp413.open-remote-ssh'],
    ]);
    expect(within(dialog).queryByRole('checkbox') === null).toBe(true);
    // No editor is chosen here, so the caption names the one the command opens and the flags for the others.
    expect(
      within(dialog).getByText(
        'If the editor cannot connect, this command signs you in and opens VS Code. Add --editor cursor or --editor kiro for another editor:',
      ),
    ).toBeDefined();
    expect(
      within(dialog)
        .getAllByRole('link', { name: /^open in /i })
        .map((link) => link.getAttribute('href')),
    ).toEqual([VSCODE, CURSOR, KIRO]);
    await waitFor(() => expect(screen.queryByRole('menu', { hidden: true }) === null).toBe(true));
    // A dialog that rebuilt itself for the clicked editor would drop the button, and the keyboard focus with it.
    const cursor = within(dialog).getByRole('link', { name: 'Open in Cursor' });
    cursor.focus();
    await act(async () => {
      fireEvent.click(cursor);
    });
    expect(within(screen.getByRole('dialog')).getByRole('heading', { name: 'Remote access setup' })).toBeDefined();
    expect(document.activeElement === cursor && cursor.isConnected).toBe(true);
  });

  test('a dialog open while the workspace stops stays closed once the workspace runs again', async () => {
    const { rerenderCard } = await renderCard(sshWorkspace());
    await openKebab();
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: 'Setup instructions' }));
    });
    expect(screen.getByRole('dialog')).toBeDefined();
    await rerenderCard(
      sshWorkspace({
        spec: { desiredStatus: 'Stopped' },
        status: { conditions: [{ type: 'Stopped', status: 'True', reason: 'Stopped', message: '' }] },
      }),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    await rerenderCard(sshWorkspace());
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('a status without connectionTypes keeps the browser Open alone, a menu without the section, and asks nothing of the server', async () => {
    await renderCard(makeWorkspace({ owner: 'alice' }));
    expect(screen.getByRole('button', { name: /^open$/i })).toBeDefined();
    expect(screen.queryByText(/^Open in /) === null).toBe(true);
    await openKebab();
    expect(screen.queryByText('Remote access')).toBeNull();
    expect(menuEntries()).toEqual(['View details', 'Delete']);
    expect(getClusterAccess).not.toHaveBeenCalled();
  });

  test.each([
    ["another owner's private workspace", vscodeWorkspace({ owner: 'bob', spec: { appType: 'vscode', accessType: 'OwnerOnly' } })],
    [
      'a stopped workspace',
      vscodeWorkspace({
        spec: { appType: 'vscode', desiredStatus: 'Stopped' },
        status: { conditions: [{ type: 'Stopped', status: 'True', reason: 'Stopped', message: '' }] },
      }),
    ],
  ])('%s offers no way in', async (_label, ws) => {
    await renderCard(ws);
    expect(screen.getByRole('link', { name: 'Test WS' })).toBeDefined();
    noPrimary();
    await openKebab();
    expect(screen.queryByText('Remote access')).toBeNull();
  });

  test('Copy SSH command puts the ssh command for the alias on the clipboard and says so in the toast', async () => {
    await navigator.clipboard.writeText('');
    await renderCard(sshWorkspace({ metadata: { namespace: 'team-b' } }));
    await openKebab();
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: 'Copy SSH command' }));
    });
    expect(await navigator.clipboard.readText()).toBe('ssh test-ws.team-b.eks-demo.jk8s');
    expect(screen.getByRole('status').textContent).toBe('SSH command copied');
  });

  test('a copy the clipboard refuses is reported as failed in the toast', async () => {
    const writeText = spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'));
    await renderCard(sshWorkspace());
    await openKebab();
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: 'Copy SSH command' }));
    });
    expect(screen.getByRole('status').textContent).toBe('Could not copy the SSH command');
    writeText.mockRestore();
  });
});
