import React, { useState } from 'react';

const STATUS_LABEL = {
  pending: 'waiting',
  running: 'working on it',
  completed: 'done',
  failed: 'did not land',
};

const TaskQueue = ({ tasks, onAddTask, onRunQueue, queueRunning }) => {
  const [draft, setDraft] = useState('');
  const pending = tasks.filter((t) => t.status === 'pending').length;

  const submit = (e) => {
    e.preventDefault();
    if (!draft.trim()) return;
    onAddTask(draft.trim());
    setDraft('');
  };

  return (
    <section className="card" aria-label="Task queue">
      <div className="card-head">
        <h2>Task queue</h2>
        {pending > 0 && (
          <button className="btn btn-small" onClick={onRunQueue} disabled={queueRunning}>
            {queueRunning ? 'Running…' : `Run ${pending} waiting`}
          </button>
        )}
      </div>

      <form className="queue-form" onSubmit={submit}>
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Queue a task, e.g. remember my exam is on Friday"
          aria-label="New queued task"
        />
        <button type="submit" className="btn btn-small btn-ghost" disabled={!draft.trim()}>
          Add
        </button>
      </form>

      {tasks.length === 0 ? (
        <p className="empty-note">
          Nothing queued. Add a few tasks here and run them in one go — each one
          gets scored and remembered, same as running them by hand.
        </p>
      ) : (
        <ul className="task-list">
          {tasks.slice(0, 8).map((task) => (
            <li key={task.id}>
              <span className={`stamp stamp-${task.status}`}>
                {STATUS_LABEL[task.status] || task.status}
              </span>
              <span className="task-text">{task.text}</span>
              {typeof task.score === 'number' && (
                <span className="task-score">{Math.round(task.score * 100)}/100</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

export default TaskQueue;
