import { useEffect, useRef, useState } from 'react';
import { LINE_FORMAT, SAMPLE_NOTE, SAMPLE_REPLY, parseImport, photoPrompt } from '../deadlines.js';
import Icon from './Icon.jsx';

/** Copy that also works on a phone over plain http (where navigator.clipboard is missing). */
async function copyText(text, fallbackEl) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    if (!fallbackEl) return false;
    fallbackEl.focus();
    fallbackEl.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    }
  }
}

const GLOSSARY_KEY = 'momentum-board/photo-glossary';
const GLOSSARY_START = 'Courses: MGMT 520, CISC525';
const loadGlossary = () => {
  try {
    return localStorage.getItem(GLOSSARY_KEY) ?? GLOSSARY_START;
  } catch {
    return GLOSSARY_START;
  }
};

/** Shrink to at most 1568px on the long side as JPEG: cheaper, and well under the API's image limit. */
async function shrinkPhoto(url, max = 1568) {
  const img = new Image();
  img.src = url;
  await img.decode();
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; // transparent PNGs would otherwise turn black
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
}

const cents = (usd) => (usd == null ? '' : usd < 0.01 ? 'under 1 cent' : `about ${Math.round(usd * 100)} cent${Math.round(usd * 100) === 1 ? '' : 's'}`);

/** A drawing of handwritten notes, so the flow can be tried without a real photo. */
export function SampleNote() {
  return (
    <svg className="sample-note" viewBox="0 0 320 300" role="img" aria-label="Sample handwritten notes">
      <rect width="320" height="300" rx="8" fill="#fffdf4" />
      {SAMPLE_NOTE.map((_, i) => (
        <line key={i} x1="12" x2="308" y1={38 + i * 27} y2={38 + i * 27} stroke="#d9e3f2" strokeWidth="1" />
      ))}
      <line x1="36" x2="36" y1="0" y2="300" stroke="#f2c4c4" strokeWidth="1" />
      {SAMPLE_NOTE.map((line, i) => (
        <text
          key={line}
          x={line.startsWith('-') ? 50 : 42}
          y={34 + i * 27}
          fill="#27304a"
          fontSize={line.startsWith('-') ? 15 : 16}
          fontWeight={line.startsWith('-') ? 400 : 700}
          fontFamily="'Segoe Print', 'Bradley Hand', 'Comic Sans MS', cursive"
          transform={`rotate(${(i % 3) - 1} 160 ${34 + i * 27})`}
        >
          {line}
        </text>
      ))}
    </svg>
  );
}

/**
 * Phase 2: photo -> Claude chat -> paste the reply -> review. Nothing is uploaded from here: the photo you
 * pick is only shown on this page (kept in memory, gone on reload) so you can compare while reviewing.
 */
/* global __PUBLIC__ */
const PHOTO_API = __PUBLIC__ ? null : '/api/read-photo';

export default function PhotoImport({ photo, setPhoto, onRows }) {
  const [reply, setReply] = useState('');
  const [msg, setMsg] = useState('');
  const [copied, setCopied] = useState(false);
  const [drag, setDrag] = useState(false);
  const promptRef = useRef(null);
  const fileRef = useRef(null);
  const [glossary, setGlossaryRaw] = useState(loadGlossary);
  const setGlossary = (v) => {
    setGlossaryRaw(v);
    try {
      localStorage.setItem(GLOSSARY_KEY, v);
    } catch {
      /* not saved this time; still used for this session */
    }
  };
  const prompt = photoPrompt(glossary);

  // Phase 3: can the server read photos for us? (needs a key in .env, and only works on the PC itself)
  // The public build (GitHub Pages) has no server: only the copy-to-Claude-chat steps are shown there.
  const [reader, setReader] = useState(null);
  const [reading, setReading] = useState(false);
  useEffect(() => {
    let live = true;
    if (!PHOTO_API) return undefined;
    fetch(PHOTO_API, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => live && setReader(d))
      .catch(() => live && setReader(null));
    return () => {
      live = false;
    };
  }, []);

  const readForMe = async () => {
    if (!photo?.url || reading) return;
    setReading(true);
    setMsg('Reading your photo… this usually takes 10 to 40 seconds.');
    try {
      let image;
      try {
        image = await shrinkPhoto(photo.url);
      } catch {
        throw new Error('This browser could not open that photo (iPhone HEIC photos often cannot be read here). Try a JPEG or a screenshot of it.');
      }
      const r = await fetch(PHOTO_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image, mediaType: 'image/jpeg', glossary }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || `The server said ${r.status}.`);
      setReply(d.text);
      const parsed = parseImport(d.text);
      const n = parsed.rows.length;
      setMsg(
        [
          `Claude read ${n} item${n === 1 ? '' : 's'}${d.costUsd != null ? ` (cost ${cents(d.costUsd)})` : ''}. Look over the lines below, then press Import to review.`,
          parsed.photoNote ? `About the photo: ${parsed.photoNote}` : '',
          d.truncated ? 'The reply was cut off, so some items may be missing.' : '',
        ]
          .filter(Boolean)
          .join(' '),
      );
    } catch (e) {
      setMsg(`${e.message} You can still use steps 2 and 3.`);
    } finally {
      setReading(false);
    }
  };

  const pick = (file) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setMsg('That file is not an image.');
      return;
    }
    setMsg('');
    setPhoto({ url: URL.createObjectURL(file), name: file.name });
  };

  const importReply = () => {
    const r = parseImport(reply);
    if (r.error) return setMsg(r.error);
    if (!r.rows.length) return setMsg('No lines found. Paste the reply exactly as Claude gave it.');
    if (!r.rows.length && r.photoNote) return setMsg(`No items found. About the photo: ${r.photoNote}`);
    onRows(r.rows.map((row) => ({ ...row, source: 'image' })));
    setReply('');
    setMsg(r.format === 'lines' ? '' : 'The reply was not in the line format, so it was read as plain text. Check every row.');
  };

  return (
    <div className="dl-input photo">
      <ol className="photo-steps">
        <li>
          <strong>Your photo</strong> <span className="muted">(optional here: it stays on this page so you can compare)</span>
          <div
            className={`photo-drop ${drag ? 'is-drag' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              pick(e.dataTransfer.files?.[0]);
            }}
          >
            {photo ? (
              <>
                {photo.sample ? <SampleNote /> : <img src={photo.url} alt="Your notes" />}
                <button className="btn btn-quiet" onClick={() => setPhoto(null)}>
                  <Icon name="close" size={16} /> Remove photo
                </button>
              </>
            ) : (
              <>
                <Icon name="camera" size={28} />
                <button className="btn" onClick={() => fileRef.current?.click()}>
                  Choose or take a photo
                </button>
                <span className="muted">or drop it here</span>
              </>
            )}
            {photo && !photo.sample && reader?.ready && (
              <div className="photo-read">
                <button className="btn btn-primary" disabled={reading} onClick={readForMe}>
                  <Icon name="camera" size={16} /> {reading ? 'Reading…' : 'Read photo for me'}
                </button>
                <span className="muted dl-help">
                  Sends this photo to Claude through your own server{reader.estimate ? `: ${reader.estimate}` : ''}, charged to your API key. Not saved anywhere.
                </span>
              </div>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                pick(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </div>
        </li>

        <li>
          <strong>Send the photo to Claude chat with this message</strong>
          {photo && !photo.sample && reader?.ready && (
            <p className="muted dl-help">Or skip this step: use Read photo for me above.</p>
          )}
          <textarea ref={promptRef} className="photo-prompt" readOnly rows={6} value={prompt} aria-label="Message for Claude" />
          <div className="dl-input-foot">
            <button
              className="btn"
              onClick={async () => {
                const ok = await copyText(prompt, promptRef.current);
                setCopied(ok);
                if (!ok) setMsg('Copy did not work here: press and hold the message box to copy it.');
                setTimeout(() => setCopied(false), 2000);
              }}
            >
              <Icon name={copied ? 'check' : 'copy'} size={16} /> {copied ? 'Copied' : 'Copy message'}
            </button>
            <a className="btn btn-quiet" href="https://claude.ai/new" target="_blank" rel="noreferrer">
              Open Claude chat <Icon name="external" size={14} />
            </a>
          </div>
          <p className="muted dl-help">
            Attach your photo there and paste this message. You do the sending; this page sends nothing.
          </p>
          <details className="photo-glossary">
            <summary>Your shorthand (optional)</summary>
            <textarea
              rows={3}
              value={glossary}
              onChange={(e) => setGlossary(e.target.value)}
              placeholder={'e.g. "mgmt" = MGMT 520; my 1s look like 7s'}
              aria-label="Your handwriting and shorthand"
            />
            <p className="muted dl-help">Added to the message above (and to Read photo for me). Saved in this browser only.</p>
          </details>
        </li>

        <li>
          <strong>Paste Claude's reply</strong> <span className="muted">(lines like <code>{LINE_FORMAT}</code>)</span>
          <textarea
            className="photo-reply"
            rows={6}
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            placeholder={SAMPLE_REPLY.split('\n').slice(0, 2).join('\n')}
            aria-label="Claude's reply"
          />
          <div className="dl-input-foot">
            <button className="btn btn-primary" disabled={!reply.trim()} onClick={importReply}>
              Import to review
            </button>
            <button
              className="btn btn-quiet"
              onClick={() => {
                setPhoto({ sample: true });
                setReply(SAMPLE_REPLY);
                setMsg('Sample loaded: the drawing above stands in for a photo, and the box holds the reply Claude would give. Press Import to review.');
              }}
            >
              Try the sample
            </button>
          </div>
        </li>
      </ol>
      {msg && (
        <p className="dl-msg" role="status">
          {msg}
        </p>
      )}
    </div>
  );
}
