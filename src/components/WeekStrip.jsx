import { useState } from 'react';
import { HOME_ZONE, WEEKDAYS, addDays, cardOccurrences, dateIn, occDay, occurrences, shortDate, weekdayOf } from '../deadlines.js';
import { splitTitle } from './Card.jsx';
import Icon from './Icon.jsx';

/**
 * Home: this week (Mon–Sun) at a glance. Deadlines (planner + board cards with a date), applications you
 * sent each day, and interviews in progress. Tap a day to see what's on it.
 */
export default function WeekStrip({ deadlines, cards, now, onGo }) {
  const today = dateIn(now, HOME_ZONE);
  const monday = addDays(today, -((weekdayOf(today) + 6) % 7));
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const [picked, setPicked] = useState(today);
  const day = days.includes(picked) ? picked : today;

  const occ = [
    ...occurrences(deadlines, { now, days: 8, lookbackDays: 7 }),
    ...cardOccurrences(cards, now),
  ].filter((o) => days.includes(occDay(o)));
  const applied = cards.filter((c) => c.appliedAt && days.includes(c.appliedAt));
  const interviewing = cards.filter((c) => c.column === 'interviewing');

  const itemsOn = (d) => [
    ...occ.filter((o) => occDay(o) === d).map((o) => ({ kind: 'due', key: o.key, o })),
    ...applied.filter((c) => c.appliedAt === d).map((c) => ({ kind: 'applied', key: `a:${c.id}`, c })),
  ];
  const openLeft = occ.filter((o) => !o.done && occDay(o) >= today).length;
  const list = itemsOn(day);

  return (
    <section className="home-section home-panel week" aria-label="This week">
      <div className="home-head">
        <h2>
          <span className="head-icon">
            <Icon name="calendar" size={18} weight="fill" />
          </span>
          This week
        </h2>
        <button className="link-btn" onClick={() => onGo('deadlines')}>
          Open Deadlines
        </button>
      </div>
      <p className="week-sum muted">
        {openLeft} deadline{openLeft === 1 ? '' : 's'} left · {applied.length} application{applied.length === 1 ? '' : 's'} sent
        {interviewing.length > 0 && (
          <>
            {' · '}
            <button className="link-btn" onClick={() => onGo('interviewing')}>
              {interviewing.length} interviewing
            </button>
          </>
        )}
      </p>
      <div className="week-days" role="tablist" aria-label="Days this week">
        {days.map((d) => {
          const items = itemsOn(d);
          const due = items.filter((i) => i.kind === 'due');
          const open = due.filter((i) => !i.o.done).length;
          return (
            <button
              key={d}
              role="tab"
              aria-selected={d === day}
              className={`week-day ${d === today ? 'is-today' : ''} ${d < today ? 'is-past' : ''}`}
              onClick={() => setPicked(d)}
              aria-label={`${WEEKDAYS[weekdayOf(d)]} ${shortDate(d)}: ${due.length} due, ${items.length - due.length} applied`}
            >
              <span className="week-wd">{WEEKDAYS[weekdayOf(d)]}</span>
              <span className="week-num">{+d.slice(8)}</span>
              <span className="week-dots" aria-hidden="true">
                {due.slice(0, 3).map((i) => (
                  <i key={i.key} className={`dot dot-due ${i.o.done ? 'is-done' : ''}`} />
                ))}
                {items
                  .filter((i) => i.kind === 'applied')
                  .slice(0, 2)
                  .map((i) => (
                    <i key={i.key} className="dot dot-applied" />
                  ))}
              </span>
              {open > 0 && <span className="week-count">{open}</span>}
            </button>
          );
        })}
      </div>
      <div className="week-list" role="tabpanel">
        <p className="week-list-head">
          {day === today ? 'Today' : `${WEEKDAYS[weekdayOf(day)]} ${shortDate(day)}`}
        </p>
        {list.length === 0 ? (
          <p className="muted">{day < today ? 'Nothing logged.' : 'Nothing due. A calm one.'}</p>
        ) : (
          <ul>
            {list.map((i) =>
              i.kind === 'due' ? (
                <li key={i.key} className={i.o.done ? 'is-done' : ''}>
                  <Icon name={i.o.done ? 'today' : 'deadlines'} size={14} weight={i.o.done ? 'fill' : 'regular'} />
                  <span className="week-item-title">{i.o.deadline.title}</span>
                  {i.o.deadline.course && <span className="muted">{i.o.deadline.course}</span>}
                </li>
              ) : (
                <li key={i.key}>
                  <Icon name="applied" size={14} />
                  <span className="week-item-title">Applied: {splitTitle(i.c).role}</span>
                  {splitTitle(i.c).company && <span className="muted">{splitTitle(i.c).company}</span>}
                </li>
              )
            )}
          </ul>
        )}
      </div>
    </section>
  );
}
