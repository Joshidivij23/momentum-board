import { PAGES } from '../pages.js';
import Icon from './Icon.jsx';

export default function Sidebar({ page, counts, onGo }) {
  return (
    <nav className="sidebar" aria-label="Pages">
      {PAGES.map((p) => (
        <button
          key={p.id}
          className={`nav-item ${page === p.id ? 'active' : ''}`}
          aria-current={page === p.id ? 'page' : undefined}
          onClick={() => onGo(p.id)}
        >
          <Icon name={p.id} size={18} weight={page === p.id ? 'fill' : 'regular'} />
          <span className="nav-title">{p.title}</span>
          {counts[p.id] != null && <span className="count">{counts[p.id]}</span>}
        </button>
      ))}
    </nav>
  );
}
