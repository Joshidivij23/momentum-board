import { useRef } from 'react';
import Card from './Card.jsx';
import Icon from './Icon.jsx';

export default function Column({
  column,
  cards,
  now,
  spotlightId,
  completingIds,
  draggingId,
  dropHint,
  onAdd,
  onOpen,
  onEdit,
  onDelete,
  onComplete,
  onCloseCard,
  onMove,
  onAction,
  onDismissSpotlight,
  onDragStart,
  onDragEnd,
  onDragHint,
  onDrop,
}) {
  const listRef = useRef(null);
  // Cards aren't redrawn on every change (see Card.jsx), so their handlers look up the current ones here.
  const live = useRef();
  live.current = { onOpen, onEdit, onDelete, onComplete, onCloseCard, onMove, onAction, onDismissSpotlight, onDragStart, onDragEnd };
  const isTarget = dropHint?.column === column.id;

  // The first card whose vertical midpoint is below the cursor is the one we insert before.
  const beforeIdAt = (y) => {
    const els = listRef.current?.querySelectorAll('[data-card-id]') ?? [];
    for (const el of els) {
      if (el.dataset.cardId === draggingId) continue;
      const r = el.getBoundingClientRect();
      if (y < r.top + r.height / 2) return el.dataset.cardId;
    }
    return null;
  };

  const indicator = <div className="drop-indicator" />;

  return (
    <div
      className={`column ${isTarget ? 'drop-target' : ''}`}
      onDragOver={(e) => {
        if (!draggingId) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        onDragHint({ column: column.id, beforeId: beforeIdAt(e.clientY) });
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) onDragHint(null);
      }}
      onDrop={(e) => {
        e.preventDefault();
        onDrop(e.dataTransfer.getData('text/plain'), column.id, beforeIdAt(e.clientY));
      }}
    >
      <div className="column-head">
        <h2>
          <Icon name={column.id === 'ideas' ? 'queue' : column.id} size={18} /> {column.title}
        </h2>
        <span className="count">{cards.length}</span>
      </div>

      <div className="card-list" ref={listRef}>
        {cards.map((card) => (
          <div key={card.id} className="card-slot">
            {isTarget && dropHint.beforeId === card.id && indicator}
            <Card
              card={card}
              now={now}
              spotlight={spotlightId === card.id}
              completing={completingIds.includes(card.id)}
              dragging={draggingId === card.id}
              onOpen={() => live.current.onOpen(card)}
              onEdit={() => live.current.onEdit(card)}
              onDelete={() => live.current.onDelete(card.id)}
              onComplete={(rect, opts) => live.current.onComplete(card.id, rect, opts)}
              onCloseCard={() => live.current.onCloseCard(card.id)}
              onMove={(to) => live.current.onMove(card.id, to)}
              onAction={(id) => live.current.onAction(card, id)}
              onDismissSpotlight={() => live.current.onDismissSpotlight()}
              onDragStart={() => live.current.onDragStart(card.id)}
              onDragEnd={() => live.current.onDragEnd()}
            />
          </div>
        ))}
        {isTarget && !dropHint.beforeId && indicator}
        {cards.length === 0 && !isTarget && <p className="empty">Nothing here yet. Drag a card in, or add one.</p>}
      </div>

      <button className="add-card" onClick={onAdd}>
        <Icon name="plus" size={16} />
        Add card
      </button>
    </div>
  );
}
