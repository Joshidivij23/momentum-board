const LABEL = {
  connecting: { dot: 'idle', text: 'Connecting…', tip: 'Looking for the board server' },
  saving: { dot: 'busy', text: 'Saving…', tip: 'Sending your change to the board server' },
  synced: { dot: 'ok', text: 'Synced', tip: 'Shared with your other devices' },
  offline: { dot: 'off', text: 'Offline', tip: 'Server unreachable: changes are saved on this device and sent when it is back' },
  'signed-out': { dot: 'off', text: 'Sign in again', tip: 'Changes are saved on this device and sent after you sign in (menu at the top right)' },
  'local-only': { dot: 'off', text: 'This device only', tip: 'Not syncing this session (you chose "Not now"). Reload to decide again.' },
  'needs-choice': { dot: 'busy', text: 'Waiting for you', tip: 'Choose how to combine this device with the shared board' },
};

/** Small header indicator: synced / saving / offline. */
export function SyncBadge({ sync }) {
  const l = LABEL[sync.status] ?? LABEL.connecting;
  const when = sync.lastSyncedAt
    ? ` · last synced ${new Date(sync.lastSyncedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
    : '';
  return (
    <span className="sync-badge" role="status" title={`${l.tip}${when}`}>
      <span className={`sync-dot ${l.dot}`} aria-hidden="true" />
      {l.text}
    </span>
  );
}

const line = (s) => `${s.cards} cards (${s.applied} applied), ${s.done} done, ${s.points} pts`;

/** Asked once when this browser already has its own board and the server holds a different one. */
export function SyncChoice({ choice, onChoose }) {
  return (
    <div className="modal-backdrop">
      <div className="modal sync-choice" role="dialog" aria-modal="true" aria-label="Combine boards">
        <h2>This device has its own board</h2>
        <p className="muted">
          The shared board on the server is different from the one saved in this browser. Nothing changes until you
          pick. Whatever you pick, this browser keeps a backup copy of its board.
        </p>
        <dl className="sync-compare">
          <dt>This device</dt>
          <dd>{line(choice.local)}</dd>
          <dt>Shared board</dt>
          <dd>{line(choice.server)}</dd>
        </dl>
        <div className="sync-options">
          <button className="btn btn-primary" onClick={() => onChoose('merge')}>
            Merge both (keeps every card from both)
          </button>
          <button className="btn" onClick={() => onChoose('shared')}>
            Use the shared board here
          </button>
          <button className="btn btn-quiet" onClick={() => onChoose('later')}>
            Not now (stay on this device only)
          </button>
        </div>
      </div>
    </div>
  );
}
