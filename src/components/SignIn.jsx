import { useState } from 'react';
import { account, finishSignIn, sendSignIn } from '../cloud.js';

/**
 * Sign in to sync: enter an email, then open the emailed link, or paste it here. Pasting is for the iPhone Home
 * Screen app: a tapped link opens Safari, which can't sign the app in.
 */
export default function SignIn({ onClose }) {
  const [email, setEmail] = useState(account?.email ?? '');
  const [sent, setSent] = useState(false);
  const [pasted, setPasted] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (sent) await finishSignIn(email.trim(), pasted);
      else {
        await sendSignIn(email.trim());
        setSent(true);
      }
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };

  return (
    <div className="modal-backdrop">
      <form className="modal" role="dialog" aria-modal="true" aria-label="Sign in to sync" onSubmit={submit}>
        <h2>Sign in to sync</h2>
        {sent ? (
          <>
            <p className="muted">
              Email sent to {email.trim()}. In a browser, just open its link. In the Home Screen app, copy the link
              instead of opening it (it works only once), then paste it here.
            </p>
            <label key="link">
              Sign-in link
              <input autoFocus required autoComplete="one-time-code" value={pasted} onChange={(e) => setPasted(e.target.value)} />
            </label>
          </>
        ) : (
          <>
            <p className="muted">
              Your board syncs to every device you sign in on. No password: you get a link by email. The project
              owner can technically see stored boards.
            </p>
            <label key="email">
              Email
              <input autoFocus required type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
          </>
        )}
        {error && (
          <p className="add-posting-error" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="btn btn-quiet" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'One moment…' : sent ? 'Sign in' : 'Email me a link'}
          </button>
        </div>
      </form>
    </div>
  );
}
