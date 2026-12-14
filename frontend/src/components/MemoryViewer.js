import React from 'react';

const MemoryViewer = ({ memoryStats }) => {
  const session = memoryStats?.short_term_memory?.entries ?? 0;
  const notes = memoryStats?.long_term_memory?.entries ?? 0;
  const recent = memoryStats?.long_term_memory?.recent || [];
  const experiences = memoryStats?.vector_memory?.entries ?? 0;

  return (
    <section className="card" aria-label="What it remembers">
      <div className="card-head">
        <h2>What it remembers</h2>
      </div>

      <div className="tier-row">
        <div className="tier">
          <span className="tier-count">{session}</span>
          <span className="tier-name">session log</span>
          <span className="tier-desc">this visit, in order</span>
        </div>
        <div className="tier">
          <span className="tier-count">{notes}</span>
          <span className="tier-name">long-term notes</span>
          <span className="tier-desc">facts worth keeping</span>
        </div>
        <div className="tier">
          <span className="tier-count">{experiences}</span>
          <span className="tier-name">past tasks</span>
          <span className="tier-desc">with scores attached</span>
        </div>
      </div>

      {recent.length > 0 ? (
        <>
          <h3 className="subhead">Latest notes</h3>
          <ul className="note-list">
            {recent.map((note) => (
              <li key={note.id}>
                <span>{note.text}</span>
                {note.tags?.length > 0 && (
                  <span className="note-tags">{note.tags.join(' · ')}</span>
                )}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="empty-note">
          No notes yet. Try: “remember that the demo runs in the browser”.
        </p>
      )}
    </section>
  );
};

export default MemoryViewer;
