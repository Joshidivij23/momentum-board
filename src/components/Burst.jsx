import { useState } from 'react';

const PARTICLES = 18;

export default function Burst({ x, y, score }) {
  // Randomize once per burst so re-renders don't make particles jump.
  const [particles] = useState(() =>
    Array.from({ length: PARTICLES }, (_, i) => ({
      '--a': `${(360 / PARTICLES) * i + Math.random() * 12}deg`,
      '--d': `${50 + Math.random() * 50}px`,
      '--h': 160 + Math.round(Math.random() * 120),
    }))
  );

  return (
    <div className="burst" style={{ left: x, top: y }} aria-hidden="true">
      {particles.map((style, i) => (
        <span key={i} className="particle" style={style} />
      ))}
      <div className="burst-points">
        +{score.total}
        {(score.deadline > 0 || score.age > 0) && (
          <small>
            {score.deadline > 0 && 'deadline bonus '}
            {score.age > 0 && `+${score.age} patience`}
          </small>
        )}
      </div>
    </div>
  );
}
