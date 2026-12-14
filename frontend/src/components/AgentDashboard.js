import React from 'react';

const PARTS = [
  ['planner', 'Planner', 'Works out what kind of task you gave it'],
  ['executor', 'Executor', 'Does the actual work'],
  ['evaluator', 'Evaluator', 'Scores every result, honestly'],
  ['learner', 'Learner', 'Remembers which approaches work'],
  ['session_memory', 'Session memory', 'This visit, kept in order'],
  ['long_term_memory', 'Long-term notes', 'Facts worth keeping'],
  ['experience_record', 'Experience record', 'Past tasks and their scores'],
  ['model', 'Model', 'Local engine, or your own API key'],
];

const AgentDashboard = ({ agentStatus, modelLabel }) => {
  const components = agentStatus?.components || {};
  return (
    <section className="card" aria-label="Under the hood">
      <div className="card-head">
        <h2>Under the hood</h2>
        <span className="stamp stamp-sage">running</span>
      </div>
      <ul className="parts-list">
        {PARTS.map(([key, name, desc]) => {
          const status = components[key] || 'ok';
          const isLocal = key === 'model' && status === 'local';
          return (
            <li key={key}>
              <span className={`dot ${isLocal ? 'dot-local' : 'dot-ok'}`} aria-hidden="true" />
              <div className="part-text">
                <span className="part-name">{name}</span>
                <span className="part-desc">
                  {key === 'model' && modelLabel ? modelLabel : desc}
                </span>
              </div>
              <span className="part-status">{isLocal ? 'local' : 'working'}</span>
            </li>
          );
        })}
      </ul>
      <p className="card-note">
        Everything on this page runs in your browser. The Python system in the
        repo (FastAPI, PostgreSQL, Redis, Qdrant) is the same loop, built to
        run on a server.
      </p>
    </section>
  );
};

export default AgentDashboard;
