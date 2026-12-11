import { config } from '../config.js';

/**
 * Home's opening card: a greeting over your level, streak and today's count (`children`).
 * Your name comes from momentum.config.json (displayName), so the public build never has one.
 */
const greeting = (hour) => (hour >= 5 && hour < 12 ? 'Good morning' : hour >= 12 && hour < 17 ? 'Good afternoon' : 'Good evening');

export default function Hero({ now, children }) {
  const date = new Date(now);
  const hello = greeting(date.getHours());
  return (
    <section className="hero" aria-label="Welcome">
      <p className="hero-date">{date.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}</p>
      <h2 className="hero-hello">
        {config.displayName ? (
          <>
            {hello} <strong>{config.displayName}!</strong>
          </>
        ) : (
          <strong>{hello}!</strong>
        )}
      </h2>
      {children}
    </section>
  );
}

/** Every other page's opening card: big title, one line about the page, and how many items it holds. */
export function PageHero({ page, count }) {
  return (
    <section className="hero page-hero">
      <div>
        <h2 className="hero-hello">
          <strong>{page.title}</strong>
        </h2>
        <p className="hero-sub">{page.sub}</p>
      </div>
      {count != null && <span className="hero-count">{count}</span>}
    </section>
  );
}
