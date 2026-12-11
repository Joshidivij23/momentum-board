import { createCloudRemote, parseSignIn } from './cloudRemote.js';
import { readLocal, removeLocal, writeLocal } from './localStore.js';
import { hasBoardData, mergeStates } from './syncMerge.js';

/**
 * Sign-in and cloud sync (Supabase, table in supabase/schema.sql). Off unless the build has VITE_SUPABASE_URL and
 * VITE_SUPABASE_KEY (.env here, Actions variables on GitHub). The key is the publishable one: it is public by
 * design, and row level security lets each person reach only their own board.
 *
 * Signing in or out changes ACCOUNT_KEY and reloads the page, so who you are is fixed while the board is open.
 */

const PROJECT_URL = import.meta.env.VITE_SUPABASE_URL;
const KEY = import.meta.env.VITE_SUPABASE_KEY;

const GUEST_BOARD = 'momentum-board/v1'; // the board used while signed out
const GUEST_OWNER = 'momentum-board/guest-owner'; // the account that board was moved to
const ACCOUNT_KEY = 'momentum-board/account';
const AUTH_KEY = 'momentum-board/auth'; // the Supabase session
const PENDING_KEY = 'momentum-board/sign-in'; // { email, at } of the sign-in email asked for here
const PENDING_MS = 60 * 60_000; // the emailed link lasts an hour
const TIMEOUT_MS = 15_000;

const boardKeyOf = (id) => `${GUEST_BOARD}:${id}`;

export const cloudOn = !!(PROJECT_URL && KEY);
const saved = cloudOn ? readLocal(ACCOUNT_KEY) : null;
/** Who is signed in on this device: { id, email, boardKey } or null. */
export const account = saved?.id ? { ...saved, boardKey: boardKeyOf(saved.id) } : null;

export class SignedOut extends Error {}

const pendingEmail = () => {
  const p = readLocal(PENDING_KEY);
  return p && Date.now() - p.at < PENDING_MS ? p.email : null;
};

// The page was opened from an emailed link (read now: the client clears the hash). Only honoured when this browser
// asked for the email, so nobody can send you a link that signs you into their account.
const returned = cloudOn && /[#&](access_token|error_code)=/.test(window.location.hash) ? window.location.hash : '';

let loading = null;
function client() {
  loading ??= import('@supabase/supabase-js').then(
    ({ createClient }) =>
      createClient(PROJECT_URL, KEY, {
        auth: { flowType: 'implicit', storageKey: AUTH_KEY, detectSessionInUrl: !!returned && !!pendingEmail() },
      }),
    (e) => {
      loading = null; // e.g. offline: try again next time
      throw e;
    }
  );
  return loading;
}

/* ---------- board ---------- */

async function signedIn() {
  const c = await client();
  const { data, error } = await c.auth.getSession();
  if (error) throw error;
  if (data.session?.user.id !== account.id) throw new SignedOut();
  return c;
}

const result = ({ data, error }) => {
  if (error) throw error;
  return data;
};

/** The signed-in person's board (see cloudRemote.js). */
export const cloud = createCloudRemote({
  async read(seenRev) {
    const c = await signedIn();
    let q = c.from('boards').select('state,rev').eq('user_id', account.id);
    if (seenRev !== null) q = q.neq('rev', seenRev);
    return result(await q.abortSignal(AbortSignal.timeout(TIMEOUT_MS)).maybeSingle());
  },
  async insert(state) {
    const c = await signedIn();
    const { error } = await c
      .from('boards')
      .insert({ user_id: account.id, state })
      .abortSignal(AbortSignal.timeout(TIMEOUT_MS));
    if (error && error.code !== '23505') throw error; // 23505: the row already exists
    return !error;
  },
  async update(state, rev) {
    const c = await signedIn();
    const row = result(
      await c
        .from('boards')
        .update({ state, rev: rev + 1, updated_at: new Date().toISOString() })
        .eq('user_id', account.id)
        .eq('rev', rev)
        .select('rev')
        .abortSignal(AbortSignal.timeout(TIMEOUT_MS))
        .maybeSingle()
    );
    return !!row;
  },
});

/* ---------- signing in and out ---------- */

const MESSAGES = {
  email_address_not_authorized: 'For now, sign-in emails only reach the project owner.',
  over_email_send_rate_limit: 'Too many sign-in emails. Wait a while, then try again.',
  otp_expired: 'That link or code has expired or was already used. Send a new one.',
};
const explain = (e) => new Error(MESSAGES[e?.code] ?? e?.message ?? 'Something went wrong. Try again.');

/** Emails a sign-in link to `email` (it creates the account the first time). */
export async function sendSignIn(email) {
  const c = await client();
  const { error } = await c.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: window.location.origin + window.location.pathname },
  });
  if (error) throw explain(error);
  writeLocal(PENDING_KEY, { email, at: Date.now() });
}

/** Finishes with what was pasted from the email: its link, or a code. Reloads the page when it works. */
export async function finishSignIn(email, pasted) {
  const found = parseSignIn(pasted, new URL(PROJECT_URL).host);
  if (!found) throw new Error('Paste the whole sign-in link from the email.');
  const c = await client();
  const { data, error } = await c.auth.verifyOtp(
    found.token ? { email, token: found.token, type: 'email' } : { token_hash: found.token_hash, type: 'email' }
  );
  if (error) throw explain(error);
  await enter(c, data.user, email);
}

/** If the page was opened from the emailed link, finishes signing in. Resolves to a message when it didn't work. */
export async function resumeSignIn() {
  if (!returned) return null;
  const email = pendingEmail();
  try {
    if (!email) throw new Error('Not signed in: ask for the email in this browser, then open its link here.');
    const code = new URLSearchParams(returned.slice(1)).get('error_code');
    if (code) throw explain({ code });
    const c = await client();
    const { data, error } = await c.auth.getSession();
    if (error || !data.session) throw explain(error);
    await enter(c, data.session.user, email);
    return null;
  } catch (e) {
    window.history.replaceState(null, '', window.location.pathname);
    return e.message;
  }
}

async function enter(c, user, email) {
  if (user?.email?.toLowerCase() !== email.toLowerCase()) {
    await c.auth.signOut({ scope: 'local' });
    throw new Error('Not signed in: that link is for a different email.');
  }
  // The board made while signed out goes to the first account used in this browser, and only to that one.
  const guest = readLocal(GUEST_BOARD);
  const owner = readLocal(GUEST_OWNER);
  let ok = true;
  if (hasBoardData(guest) && (!owner || owner === user.id)) {
    const key = boardKeyOf(user.id);
    ok = writeLocal(key, mergeStates(guest, readLocal(key))) && writeLocal(GUEST_OWNER, user.id);
  }
  if (!ok || !writeLocal(ACCOUNT_KEY, { id: user.id, email: user.email })) {
    throw new Error('Not signed in: this browser’s storage is full or blocked.');
  }
  removeLocal(PENDING_KEY);
  window.history.replaceState(null, '', window.location.pathname);
  window.location.reload();
}

/** Signs out on this device. Its copy of the board stays here, unsent changes included. */
export async function signOut() {
  try {
    await (await client()).auth.signOut({ scope: 'local' });
  } catch {
    /* offline: the session is dropped just below anyway */
  }
  removeLocal(AUTH_KEY);
  removeLocal(ACCOUNT_KEY);
  window.location.reload();
}
