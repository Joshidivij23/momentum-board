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
              onOpen={() => onOpen(card)}
              onEdit={() => onEdit(card)}
              onDelete={() => onDelete(card.id)}
              onComplete={(rect, opts) => onComplete(card.id, rect, opts)}
              onCloseCard={() => onCloseCard(card.id)}
              onMove={(to) => onMove(card.id, to)}
              onAction={(id) => onAction(card, id)}
              onDismissSpotlight={onDismissSpotlight}
              onDragStart={() => onDragStart(card.id)}
              onDragEnd={onDragEnd}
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
