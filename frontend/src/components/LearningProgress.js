import React from 'react';

function ScoreLine({ history }) {
  if (!history || history.length < 2) {
    return (
      <p className="empty-note">
        Run a few tasks and the score line will show up here — that is the
        learning, made visible.
      </p>
    );
  }
  const w = 320;
  const h = 72;
  const pad = 6;
  const points = history
    .map((s, i) => {
      const x = pad + (i / (history.length - 1)) * (w - pad * 2);
      const y = h - pad - s * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const last = history[history.length - 1];
  const lastX = w - pad;
  const lastY = h - pad - last * (h - pad * 2);
  return (
    <figure className="score-line">
      <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Score of each task over time">
        <line x1={pad} y1={h - pad} x2={w - pad} y2={h - pad} className="axis" />
        <polyline points={points} className="line" fill="none" />
        <circle cx={lastX} cy={lastY} r="3.5" className="line-dot" />
      </svg>
      <figcaption>
        Score per task, oldest to newest. Latest: {Math.round(last * 100)}/100.
      </figcaption>
    </figure>
  );
}

const LearningProgress = ({ learningStats }) => {
  const s = learningStats || {};
  const total = s.total_experiences || 0;
  const rate = Math.round((s.success_rate || 0) * 100);
  const rows = s.strategy_rows || [];

  return (
    <section className="card" aria-label="How it is doing">
      <div className="card-head">
        <h2>How it's doing</h2>
      </div>

      <div className="stat-row">
        <div className="stat">
          <span className="stat-num">{total}</span>
          <span className="stat-name">tasks run</span>
        </div>
        <div className="stat">
          <span className="stat-num">{s.successful_experiences || 0}</span>
          <span className="stat-name">landed well</span>
        </div>
        <div className="stat">
          <span className="stat-num">{total ? `${rate}%` : '—'}</span>
          <span className="stat-name">success rate</span>
        </div>
        <div className="stat">
          <span className="stat-num">{s.strategies_learned || 0}</span>
          <span className="stat-name">strategies tried</span>
        </div>
      </div>

      <ScoreLine history={s.score_history} />

      {rows.length > 0 && (
        <>
          <h3 className="subhead">What it has learned to prefer</h3>
          <table className="strategy-table">
            <thead>
              <tr>
                <th>Task kind</th>
                <th>Approach</th>
                <th>Runs</th>
                <th>Avg score</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 6).map((r) => (
                <tr key={`${r.intent}-${r.name}`}>
                  <td>{r.intent}</td>
                  <td>{r.name}</td>
                  <td>{r.runs}</td>
                  <td>
                    <span className="score-bar" aria-hidden="true">
                      <span style={{ width: `${Math.round(r.avg * 100)}%` }} />
                    </span>
                    {Math.round(r.avg * 100)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
};

export default LearningProgress;
