import React, { useMemo, useRef, useState } from 'react';
import AgentDashboard from './components/AgentDashboard';
import TaskQueue from './components/TaskQueue';
import MemoryViewer from './components/MemoryViewer';
import LearningProgress from './components/LearningProgress';
import {
  loadState,
  saveState,
  resetState,
  executeTask,
  addTask,
  getStatus,
  getMemoryStats,
  getLearningStats,
} from './engine/agent';
import './App.css';

const SUGGESTIONS = [
  'Remember that my project demo is on Friday',
  'What do you remember about the demo?',
  'Calculate (128 + 64) * 3 / 8',
  'Plan learning FastAPI in two weeks',
  'Summarize your memory state',
];

const PRESETS = [
  {
    id: 'local',
    name: 'Local engine (no key needed)',
    model: '',
    baseUrl: '',
    portalUrl: '',
    keyPlaceholder: 'No key — runs entirely in your browser',
    desc: 'Plans, uses its memory and tools, scores itself and learns. Open-ended questions get an honest scaffold instead of a made-up answer.',
  },
  {
    id: 'groq',
    name: 'Groq (free tier, very fast)',
    model: 'openai/gpt-oss-120b',
    baseUrl: 'https://api.groq.com/openai/v1',
    portalUrl: 'https://console.groq.com/keys',
    keyPlaceholder: 'gsk_…',
    desc: 'Free key from Groq console. The agent sends your task plus relevant memory; scoring and learning still happen here.',
  },
  {
    id: 'gemini',
    name: 'Google Gemini (free tier)',
    model: 'gemini-2.0-flash',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/',
    portalUrl: 'https://aistudio.google.com/app/apikey',
    keyPlaceholder: 'AIzaSy…',
    desc: 'Free key from Google AI Studio, no card needed.',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter (free models)',
    model: 'meta-llama/llama-3.3-70b-instruct:free',
    baseUrl: 'https://openrouter.ai/api/v1',
    portalUrl: 'https://openrouter.ai/keys',
    keyPlaceholder: 'sk-or-v1-…',
    desc: 'Free open models through one key.',
  },
  {
    id: 'custom',
    name: 'Any OpenAI-compatible API',
    model: '',
    baseUrl: '',
    portalUrl: '',
    keyPlaceholder: 'Your API key',
    desc: 'Point it at any endpoint that speaks the OpenAI chat format.',
  },
];

function App() {
  const stateRef = useRef(null);
  if (!stateRef.current) stateRef.current = loadState();
  const [, setVersion] = useState(0);
  const bump = () => {
    saveState(stateRef.current);
    setVersion((v) => v + 1);
  };

  const [prompt, setPrompt] = useState('');
  const [running, setRunning] = useState(false);
  const [queueRunning, setQueueRunning] = useState(false);
  const [result, setResult] = useState(null);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsPreset, setSettingsPreset] = useState(null);
  const [bannerDismissed, setBannerDismissed] = useState(false);

  const openSettings = (preset) => {
    setSettingsPreset(preset || null);
    setShowSettings(true);
  };

  const state = stateRef.current;
  const status = useMemo(() => getStatus(state), [state, result, queueRunning]);
  const memoryStats = useMemo(() => getMemoryStats(state), [state, result, queueRunning]);
  const learningStats = useMemo(() => getLearningStats(state), [state, result, queueRunning]);

  const modelLabel = state.config.apiKey
    ? state.config.model || 'your model'
    : 'Local engine, no key';

  const runTask = async (text) => {
    const query = (text ?? prompt).trim();
    if (!query || running) return;
    setRunning(true);
    setResult(null);
    try {
      const outcome = await executeTask(stateRef.current, query);
      setResult(outcome);
      setPrompt('');
    } finally {
      setRunning(false);
      bump();
    }
  };

  const handleAddTask = (text) => {
    addTask(stateRef.current, text);
    bump();
  };

  const handleRunQueue = async () => {
    if (queueRunning) return;
    setQueueRunning(true);
    try {
      // Oldest waiting first.
      const waiting = [...stateRef.current.tasks]
        .reverse()
        .filter((t) => t.status === 'pending');
      for (const task of waiting) {
        task.status = 'running';
        bump();
        const outcome = await executeTask(stateRef.current, task.text);
        task.status = outcome.success ? 'completed' : 'failed';
        task.score = outcome.learning.score;
        setResult(outcome);
        bump();
      }
    } finally {
      setQueueRunning(false);
      bump();
    }
  };

  const handleReset = () => {
    if (!window.confirm('Clear everything this agent has learned and remembered?')) return;
    stateRef.current = resetState();
    setResult(null);
    bump();
  };

  return (
    <div className="page">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M4 19c4-1 5-4 5-8V5" />
              <path d="M9 5c3 0 5 2 5 5" />
              <path d="M14 10c3 0 6 1 6 4" />
              <circle cx="4" cy="19" r="1.6" fill="currentColor" stroke="none" />
              <circle cx="20" cy="14" r="1.6" fill="currentColor" stroke="none" />
            </svg>
          </span>
          <div>
            <h1>Self-Learning Agent</h1>
            <p>Give it a task. It plans, does the work, scores itself, and remembers what worked.</p>
          </div>
        </div>
        <div className="topbar-actions">
          <button className="btn btn-ghost" onClick={() => openSettings()}>
            Model: {modelLabel}
          </button>
          <button className="btn btn-ghost btn-danger-ghost" onClick={handleReset}>
            Start over
          </button>
        </div>
      </header>

      {!state.config.apiKey && !bannerDismissed && (
        <div className="key-banner" role="note">
          <p>
            <strong>Want real model answers?</strong> Add a free Groq key —
            copy it in Groq console, then paste it here. Takes 20 seconds,
            stays in your browser.
          </p>
          <div className="key-banner-actions">
            <button className="btn btn-primary btn-small" onClick={() => openSettings('groq')}>
              Add Groq key
            </button>
            <button
              className="btn btn-ghost btn-small"
              onClick={() => setBannerDismissed(true)}
            >
              Not now
            </button>
          </div>
        </div>
      )}

      {showSettings && (
        <SettingsModal
          config={state.config}
          initialPreset={settingsPreset}
          onClose={() => setShowSettings(false)}
          onSave={(config) => {
            stateRef.current.config = config;
            setShowSettings(false);
            bump();
          }}
        />
      )}

      <main className="layout">
        <section className="card card-task" aria-label="Give it a task">
          <div className="card-head">
            <h2>Give it a task</h2>
            <span className="head-note">Ctrl + Enter to run</span>
          </div>

          <div className="chips">
            {SUGGESTIONS.map((s) => (
              <button key={s} className="chip" onClick={() => runTask(s)} disabled={running}>
                {s}
              </button>
            ))}
          </div>

          <div className="prompt-row">
            <textarea
              rows="2"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) runTask();
              }}
              placeholder="Try: remember that…, what do you remember about…, calculate…, plan…, analyze… (paste a paragraph)"
              aria-label="Task for the agent"
            />
            <button className="btn btn-primary" onClick={() => runTask()} disabled={running || !prompt.trim()}>
              {running ? 'Working…' : 'Run task'}
            </button>
          </div>

          {result && (
            <article className="result" aria-live="polite">
              <div className="result-head">
                <div>
                  <span className="result-task">{result.task}</span>
                  <span className="result-kind">
                    read as a {result.intent} task · approach: {result.learning.strategy_used}
                  </span>
                </div>
                <span className={`score-stamp ${result.success ? 'score-good' : 'score-bad'}`}>
                  {Math.round(result.learning.score * 100)}/100
                </span>
              </div>

              <ol className="steps">
                {result.steps.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>

              <div className="result-body">{result.result}</div>
              <p className="result-feedback">{result.learning.feedback}</p>
            </article>
          )}
        </section>

        <div className="grid">
          <LearningProgress learningStats={learningStats} />
          <MemoryViewer memoryStats={memoryStats} />
          <TaskQueue
            tasks={state.tasks}
            onAddTask={handleAddTask}
            onRunQueue={handleRunQueue}
            queueRunning={queueRunning}
          />
          <AgentDashboard agentStatus={status} modelLabel={modelLabel} />
        </div>
      </main>

      <footer className="footer">
        <div className="footer-grid">
          <div>
            <p className="footer-brand">Self-Learning Agent</p>
            <p>
              Plans, does the work, scores itself, and remembers what worked —
              so the next task starts a little smarter than the last.
            </p>
          </div>
          <div>
            <h3>Links</h3>
            <ul className="footer-links">
              <li>
                <a
                  href="https://github.com/Prachethsingh/self-learning-AI-agent"
                  target="_blank"
                  rel="noreferrer"
                >
                  GitHub repo
                </a>
              </li>
              <li>
                <a
                  href="https://github.com/Prachethsingh/self-learning-AI-agent/tree/main/api"
                  target="_blank"
                  rel="noreferrer"
                >
                  Python backend (FastAPI)
                </a>
              </li>
              <li>
                <a href="https://console.groq.com/keys" target="_blank" rel="noreferrer">
                  Get a free Groq key
                </a>
              </li>
            </ul>
          </div>
          <div>
            <h3>How this page works</h3>
            <p>
              The whole loop runs in your browser. Memory and your API key
              stay in local storage on this device — nothing is sent anywhere
              unless you add a model key, and then only to that provider. The
              server version (FastAPI, PostgreSQL, Redis, Qdrant) lives in the
              repo and runs with Docker.
            </p>
          </div>
        </div>
        <div className="footer-bottom">
          <span>Built by Pracheth Singh</span>
          <span>Planner · Executor · Evaluator · Learner</span>
        </div>
      </footer>
    </div>
  );
}

function SettingsModal({ config, initialPreset, onClose, onSave }) {
  const startPreset = initialPreset || config.preset || 'local';
  const startDef = PRESETS.find((p) => p.id === startPreset) || PRESETS[0];
  const [presetId, setPresetId] = useState(startPreset);
  const [model, setModel] = useState(config.model || startDef.model || '');
  const [baseUrl, setBaseUrl] = useState(config.baseUrl || startDef.baseUrl || '');
  const [apiKey, setApiKey] = useState(config.apiKey || '');
  const [pasteNote, setPasteNote] = useState('');

  const preset = PRESETS.find((p) => p.id === presetId) || PRESETS[0];

  const choosePreset = (id) => {
    setPresetId(id);
    const p = PRESETS.find((x) => x.id === id);
    if (p && id !== 'custom') {
      setModel(p.model);
      setBaseUrl(p.baseUrl);
    }
    if (id === 'local') setApiKey('');
  };

  const save = (e) => {
    e.preventDefault();
    onSave({
      preset: presetId,
      provider: 'openai',
      model: model.trim(),
      baseUrl: baseUrl.trim(),
      apiKey: presetId === 'local' ? '' : apiKey.trim(),
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label="Model settings"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="card-head">
          <h2>Which model should it think with?</h2>
          <button className="btn btn-ghost btn-small" onClick={onClose} aria-label="Close settings">
            Close
          </button>
        </div>

        <form onSubmit={save} className="settings-form">
          <label>
            Engine
            <select value={presetId} onChange={(e) => choosePreset(e.target.value)}>
              {PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <p className="settings-desc">
            {preset.desc}{' '}
            {preset.portalUrl && (
              <a href={preset.portalUrl} target="_blank" rel="noreferrer">
                Get a free key
              </a>
            )}
          </p>

          {presetId !== 'local' && (
            <>
              <label>
                Model name
                <input
                  type="text"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder="model identifier"
                />
              </label>
              <label>
                API base URL
                <input
                  type="text"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="https://…/v1"
                />
              </label>
              <label>
                API key
                <span className="key-field-row">
                  <input
                    type="password"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={preset.keyPlaceholder}
                    autoComplete="off"
                    autoFocus={!config.apiKey}
                  />
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    onClick={async () => {
                      try {
                        const text = await navigator.clipboard.readText();
                        if (text && text.trim()) {
                          setApiKey(text.trim());
                          setPasteNote('Pasted from clipboard. Hit Save.');
                        } else {
                          setPasteNote('Clipboard looks empty — copy the key first.');
                        }
                      } catch {
                        setPasteNote('Browser blocked clipboard access — paste manually.');
                      }
                    }}
                  >
                    Paste
                  </button>
                </span>
              </label>
              {pasteNote && <p className="settings-desc">{pasteNote}</p>}
              <p className="settings-desc">
                The key stays in this browser's local storage and is sent only
                to the provider you picked.
              </p>
            </>
          )}

          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              Save
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default App;
