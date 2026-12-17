import { useState } from 'react';
import {
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Link,
  ListItemIcon,
  Menu,
  MenuItem,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import type { Theme } from '@mui/material/styles';
import { KeyboardArrowDown } from '@mui/icons-material';
import type { Workspace } from '../../types';
import { strings, EDITORS, EDITOR_INFO } from '../../constants';
import type { Editor } from '../../constants';
import {
  DEFAULT_OPEN_EDITOR,
  OTHER_EDITORS,
  editorExtensionLink,
  editorRemoteLink,
  kubectlOpenCommand,
  otherEditorFlags,
  sshCommand,
  sshConfigCommand,
} from '../../utils';
import type { RemoteAccessActions } from '../../hooks';
import { editorIcon } from '../icons/editorIcon';
import { NamespacedLink } from '../ui/NamespacedLink';
import { CopyIconButton } from '../ui/CopyButton';
import styles from './RemoteAccess.module.css';

// The setup dialog behind a set of controls, rendered once next to them; nothing without an alias to set up.
export function RemoteAccessDialog({ workspace, actions }: { workspace: Workspace; actions: RemoteAccessActions }) {
  const { clusterName, alias } = actions;
  if (clusterName === undefined || alias === undefined) return null;
  return <SetupDialog workspace={workspace} clusterName={clusterName} alias={alias} actions={actions} />;
}

const EDITOR_BUTTON_SX = {
  minWidth: 0,
  backgroundColor: 'background.paper',
  color: 'text.primary',
  borderColor: 'divider',
  '& .MuiButton-startIcon': { mr: 0.75 },
  '&:hover': { borderColor: 'text.secondary', backgroundColor: 'action.hover' },
} as const;

// An editor control opens the setup dialog for its editor, since a page cannot tell whether the computer is set up;
// once the viewer turned the dialog off it is the editor's link, which the browser hands to the desktop app. It is
// an anchor in both states, so the element that opened the dialog can take the keyboard focus back as the link.
const editorControl = (actions: RemoteAccessActions, editor: Editor, alias: string, before?: () => void) =>
  actions.setupSkipped
    ? { href: editorRemoteLink(editor, alias, actions.folder), onClick: before }
    : {
        'aria-haspopup': 'dialog' as const,
        onClick: () => {
          before?.();
          actions.openDialog(editor);
        },
      };

interface EditorButtonsProps {
  actions: RemoteAccessActions;
  alias: string;
  // Every button is its editor's link, as in the setup dialog's own footer.
  asLinks?: boolean;
}

// A button for every editor.
function EditorButtons({ actions, alias, asLinks = false }: EditorButtonsProps) {
  return (
    <>
      {EDITORS.map((editor) => (
        <Button
          key={editor}
          component="a"
          {...(asLinks ? { href: editorRemoteLink(editor, alias, actions.folder) } : editorControl(actions, editor, alias))}
          aria-label={strings.remote.openIn(EDITOR_INFO[editor].name)}
          size="medium"
          variant="outlined"
          color="inherit"
          startIcon={editorIcon(editor, 18)}
          sx={EDITOR_BUTTON_SX}
        >
          {EDITOR_INFO[editor].name}
        </Button>
      ))}
    </>
  );
}

const tint = (factor: number) => (theme: Theme) => alpha(theme.palette.primary.main, theme.palette.action.hoverOpacity * factor);

// The label and the arrow are two text buttons with a 1px seam. A pointer over either tints both and the one under it
// more, so the two targets show before a click; the arrow stays tinted while its menu is open.
const SPLIT_SX = {
  display: 'inline-flex',
  alignItems: 'stretch',
  '&:hover > .MuiButton-root, &:has(> button[aria-expanded="true"]) > a': { backgroundColor: tint(1) },
  '& > .MuiButton-root:hover, & > button[aria-expanded="true"]': { backgroundColor: tint(2.5) },
  '& > a': { paddingRight: '2px', borderTopRightRadius: 0, borderBottomRightRadius: 0 },
  '& > button': { minWidth: 24, paddingLeft: 0, paddingRight: 0, marginLeft: '1px', borderTopLeftRadius: 0, borderBottomLeftRadius: 0 },
} as const;

// MUI draws the start icon of a small button at 18px. The logo sits in a box of that size, so the label starts where
// the labels of the footer's other buttons do.
const START_ICON_BOX_SX = { width: 18, height: 18, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' } as const;

// A menu entry is padded by 16px and the button's logo starts 5px in. The menu starts the difference left of the
// control, so the logos and labels of its entries line up with the button's.
const MENU_OVERHANG = 11;
const MENU_ENTRY_SX = { '& .MuiListItemIcon-root': { minWidth: 24 } } as const;

// MUI moves a menu that does not fit under its anchor over the anchor, so with too little room below the menu opens
// above the control. The room it needs: MUI's tallest entry, 48px, for each entry, plus 36px for the list's padding,
// the gap to the control and MUI's margin to the window's edge.
const fitsBelow = (anchor: HTMLElement, entries: number) => window.innerHeight - anchor.getBoundingClientRect().bottom >= entries * 48 + 36;

// The editors as one control for the card footer: a text button like the footer's others for the editor the plugin
// opens by default, and an arrow next to it that lists the rest. The button and the list's entries do what an editor
// button does.
export function EditorSplitButton({ actions, alias }: { actions: RemoteAccessActions; alias: string }) {
  // The anchor and the side outlive the open flag, so the menu keeps its place and width while it closes.
  const [menu, setMenu] = useState<{ anchor: HTMLElement; above: boolean } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const main = DEFAULT_OPEN_EDITOR;
  const closeMenu = () => setMenuOpen(false);
  return (
    <>
      <Box component="span" sx={SPLIT_SX}>
        <Button
          component="a"
          size="small"
          color="primary"
          {...editorControl(actions, main, alias)}
          startIcon={
            <Box component="span" sx={START_ICON_BOX_SX}>
              {editorIcon(main, 14)}
            </Box>
          }
        >
          {strings.remote.openIn(EDITOR_INFO[main].name)}
        </Button>
        <Tooltip title={strings.remote.otherEditors} placement="top">
          <Button
            size="small"
            color="primary"
            aria-label={strings.remote.otherEditors}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={(event) => {
              const anchor = event.currentTarget.parentElement ?? event.currentTarget;
              setMenu({ anchor, above: !fitsBelow(anchor, OTHER_EDITORS.length) });
              setMenuOpen(true);
            }}
          >
            <KeyboardArrowDown sx={{ fontSize: 18 }} />
          </Button>
        </Tooltip>
      </Box>
      <Menu
        anchorEl={menu?.anchor}
        open={menuOpen}
        onClose={closeMenu}
        anchorOrigin={{ vertical: menu?.above ? 'top' : 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: menu?.above ? 'bottom' : 'top', horizontal: MENU_OVERHANG }}
        slotProps={{ paper: { sx: { minWidth: (menu?.anchor.offsetWidth ?? 0) + MENU_OVERHANG, mt: menu?.above ? '-4px' : '4px' } } }}
      >
        {OTHER_EDITORS.map((editor) => (
          <MenuItem key={editor} component="a" {...editorControl(actions, editor, alias, closeMenu)} sx={MENU_ENTRY_SX}>
            <ListItemIcon>{editorIcon(editor, 14)}</ListItemIcon>
            <Typography variant="body2">{strings.remote.openIn(EDITOR_INFO[editor].name)}</Typography>
          </MenuItem>
        ))}
      </Menu>
    </>
  );
}

// The editors after their caption on one line, for the setup dialog's footer.
function OpenInEditors({ actions, alias }: EditorButtonsProps) {
  return (
    <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
      <WayCaption>{strings.remote.openInCaption}</WayCaption>
      <EditorButtons actions={actions} alias={alias} asLinks />
    </Stack>
  );
}

// The detail page's Remote access panel. Without an alias the plugin command stands in, since the page cannot
// build the alias, and the setup dialog has none to show.
export function RemoteAccessControls({ workspace, actions }: { workspace: Workspace; actions: RemoteAccessActions }) {
  const { alias } = actions;
  return (
    <div className={styles.ways}>
      {alias !== undefined && (
        <>
          <WayCaption>{strings.remote.openInCaption}</WayCaption>
          <Stack direction="row" gap={1} flexWrap="wrap">
            <EditorButtons actions={actions} alias={alias} />
          </Stack>
        </>
      )}
      <WayCaption>{strings.remote.terminalCaption}</WayCaption>
      <CommandBlock command={alias !== undefined ? sshCommand(alias) : kubectlOpenCommand(workspace)} />
      {alias !== undefined && (
        <Link component="button" variant="caption" onClick={() => actions.openDialog()} className={styles.setupLink}>
          {strings.remote.setup}
        </Link>
      )}
    </div>
  );
}

function WayCaption({ children }: { children: string }) {
  return (
    <Typography variant="caption" color="text.secondary" component="span">
      {children}
    </Typography>
  );
}

function CommandBlock({ command }: { command: string }) {
  return (
    <Stack direction="row" alignItems="center" gap={1} className={styles.command}>
      <code className={styles.code}>{command}</code>
      <CopyIconButton text={command} label={strings.common.copyCommand(command)} />
    </Stack>
  );
}

interface SetupDialogProps {
  workspace: Workspace;
  // The label of the viewer's SSH entry, the cluster name the Kubectl Access page is configured with.
  clusterName: string;
  alias: string;
  actions: RemoteAccessActions;
}

// The footer's two sides sit at its ends. In a window too narrow for both on one line they take two, the second
// still at the right.
const DIALOG_ACTIONS_SX = { px: 3, pb: 2, justifyContent: 'space-between', flexWrap: 'wrap', rowGap: 1, '& > :last-child': { ml: 'auto' } } as const;

// The setup steps a page cannot check. Opened for an editor, the dialog names that editor only and ends with the
// button that opens it; opened from the setup entry, it names every editor and ends with every editor's button.
function SetupDialog({ workspace, clusterName, alias, actions }: SetupDialogProps) {
  const { open, editor } = actions.dialog;
  const editorName = editor && EDITOR_INFO[editor].name;
  return (
    <Dialog open={open} onClose={actions.closeDialog} maxWidth="sm" fullWidth>
      <DialogTitle>{editorName ? strings.remote.openIn(editorName) : strings.remote.setupTitle}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" sx={{ mb: 2 }}>
          {editorName ? strings.remote.dialogIntro(editorName) : strings.remote.setupIntro}
        </Typography>
        <ol className={styles.steps}>
          <li>
            <Typography variant="body2">
              {strings.remote.stepEditorBefore}{' '}
              {editor ? (
                <>
                  <EditorLink editor={editor} />. {strings.remote.stepExtensionOne} <ExtensionLink editor={editor} />.
                </>
              ) : (
                <>
                  {EDITORS.map((id, index) => (
                    <EditorMention key={id} editor={id} last={index === EDITORS.length - 1} />
                  ))}{' '}
                  {strings.remote.stepExtensionBefore}{' '}
                  {EDITORS.map((id, index) => (
                    <ExtensionMention key={id} editor={id} last={index === EDITORS.length - 1} />
                  ))}
                </>
              )}
            </Typography>
          </li>
          <li>
            <Typography variant="body2">
              {strings.remote.stepKubectlBefore}{' '}
              <Link component={NamespacedLink} to="/kubectl">
                {strings.remote.stepKubectlLink}
              </Link>
              .
            </Typography>
          </li>
          <li>
            <Typography variant="body2">
              {strings.remote.stepPluginBefore}{' '}
              <Link href={strings.remote.pluginInstallUrl} target="_blank" rel="noopener">
                {strings.remote.stepPluginLink}
              </Link>
              {strings.remote.stepPluginAfter}
            </Typography>
          </li>
          <li>
            <Typography variant="body2" sx={{ mb: 0.75 }}>
              {strings.remote.stepSshConfig}
            </Typography>
            <CommandBlock command={sshConfigCommand(clusterName)} />
          </li>
          <li>
            <Typography variant="body2" sx={{ mb: 0.75 }}>
              {strings.remote.stepConnect(editorName)}
            </Typography>
            <CommandBlock command={sshCommand(alias)} />
            <Typography variant="body2" sx={{ mt: 1.5, mb: 0.75 }}>
              {editor ? strings.remote.stepOpenCommand : strings.remote.stepOpenCommandAnyEditor(EDITOR_INFO[DEFAULT_OPEN_EDITOR].name, otherEditorFlags())}
            </Typography>
            <CommandBlock command={kubectlOpenCommand(workspace, { editor, context: clusterName })} />
          </li>
        </ol>
      </DialogContent>
      {editor ? (
        <OpenEditorActions actions={actions} editor={editor} alias={alias} />
      ) : (
        <DialogActions sx={DIALOG_ACTIONS_SX}>
          <Button onClick={actions.closeDialog} variant="outlined">
            {strings.common.close}
          </Button>
          <OpenInEditors actions={actions} alias={alias} />
        </DialogActions>
      )}
    </Dialog>
  );
}

// The footer of a dialog opened for an editor: the button that opens the editor, and the choice to skip the dialog
// from then on, which that button puts into effect. It mounts with the dialog, so the box is unticked at every opening.
function OpenEditorActions({ actions, editor, alias }: { actions: RemoteAccessActions; editor: Editor; alias: string }) {
  const [skip, setSkip] = useState(false);
  return (
    <DialogActions sx={DIALOG_ACTIONS_SX}>
      <FormControlLabel
        control={<Checkbox size="small" checked={skip} onChange={(event) => setSkip(event.target.checked)} />}
        label={<Typography variant="body2">{strings.remote.dontShowAgain}</Typography>}
      />
      <Stack direction="row" gap={1}>
        <Button onClick={actions.closeDialog} variant="outlined">
          {strings.common.close}
        </Button>
        <Button
          href={editorRemoteLink(editor, alias, actions.folder)}
          variant="contained"
          onClick={(event) => {
            // The dialog stays clickable while it fades out; a click then opens nothing.
            if (!actions.dialog.open) {
              event.preventDefault();
              return;
            }
            if (skip) actions.skipSetup();
            actions.closeDialog();
          }}
        >
          {strings.remote.openIn(EDITOR_INFO[editor].name)}
        </Button>
      </Stack>
    </DialogActions>
  );
}

// An editor's name as the link to its download page.
function EditorLink({ editor }: { editor: Editor }) {
  const { name, downloadUrl } = EDITOR_INFO[editor];
  return (
    <Link href={downloadUrl} target="_blank" rel="noopener">
      {name}
    </Link>
  );
}

// An editor's Remote-SSH extension: its identifier, linked to its page inside the editor. The link is handed to the
// desktop app like an editor's own, so it opens no browser tab.
function ExtensionLink({ editor }: { editor: Editor }) {
  return (
    <Link href={editorExtensionLink(editor)}>
      <code className={styles.inlineCode}>{EDITOR_INFO[editor].extensionId}</code>
    </Link>
  );
}

// One editor in the sentence that lists them all, with the separator after it ("VS Code, Cursor, or Kiro.").
function EditorMention({ editor, last }: { editor: Editor; last: boolean }) {
  return (
    <>
      {last && `${strings.remote.stepEditorLast} `}
      <EditorLink editor={editor} />
      {last ? '.' : ', '}
    </>
  );
}

// One editor's extension in the sentence that lists them all, named after its editor.
function ExtensionMention({ editor, last }: { editor: Editor; last: boolean }) {
  return (
    <>
      <ExtensionLink editor={editor} />
      {` ${strings.remote.stepExtensionFor} ${EDITOR_INFO[editor].name}`}
      {last ? '.' : ', '}
    </>
  );
}
