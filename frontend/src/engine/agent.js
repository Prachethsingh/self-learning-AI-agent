// In-browser agent engine.
//
// The deployed demo has no server behind it (the FastAPI backend in this
// repo runs locally / in Docker), so the loop runs here instead:
// planner -> executor -> evaluator -> learner, with three memory tiers
// persisted in localStorage. If the user adds their own LLM API key,
// the "brain" step calls that provider directly from the browser and
// the rest of the loop (memory, scoring, learning) stays the same.

const STORAGE_KEY = 'sla.state.v1';

const uid = () =>
  Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);

const now = () => new Date().toISOString();

function seedState() {
  return {
    version: 1,
    // short-term: this session's working log
    session: [],
    // long-term: facts and notes worth keeping
    notes: [
      {
        id: uid(),
        ts: now(),
        text: 'This agent learns from every task it runs: each result is scored, and the strategies that score well get picked more often next time.',
        tags: ['about'],
        starter: true,
      },
      {
        id: uid(),
        ts: now(),
        text: 'Memory has three tiers here — a session log, long-term notes, and an experience record of past tasks with their scores.',
        tags: ['about', 'memory'],
        starter: true,
      },
      {
        id: uid(),
        ts: now(),
        text: 'The full Python system (FastAPI, PostgreSQL, Redis, Qdrant) lives in this repo and runs with Docker. This page runs the same loop in the browser so the demo works with no server.',
        tags: ['about', 'setup'],
        starter: true,
      },
    ],
    // experience record ("vector" tier in the Python system)
    experiences: [],
    // learned strategy stats: { intent: { strategy: { runs, totalScore } } }
    strategies: {},
    tasks: [],
    config: { preset: 'local', provider: 'openai', model: '', baseUrl: '', apiKey: '' },
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return seedState();
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.version !== 1) return seedState();
    return { ...seedState(), ...parsed };
  } catch {
    return seedState();
  }
}

export function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // storage full or unavailable — the demo still works for the session
  }
}

export function resetState() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
  return seedState();
}

// ---------------------------------------------------------------------------
// Memory helpers
// ---------------------------------------------------------------------------

const STOPWORDS = new Set(
  'the a an and or of to in is it for on with as at by from that this be are was were i you he she we they my your our me him her us them what when where who how why can could should would do does did have has had not no yes if then than so such into about over under more most other some any only own same too very just'.split(' ')
);

function keywords(text) {
  return (text.toLowerCase().match(/[a-z0-9][a-z0-9'-]*/g) || []).filter(
    (w) => w.length > 2 && !STOPWORDS.has(w)
  );
}

function searchMemory(state, query, limit = 5) {
  const terms = new Set(keywords(query));
  if (!terms.size) return [];
  const scored = [];
  for (const note of state.notes) {
    const words = new Set(keywords(note.text + ' ' + (note.tags || []).join(' ')));
    let hits = 0;
    terms.forEach((t) => {
      if (words.has(t)) hits += 1;
    });
    if (hits > 0) scored.push({ kind: 'note', text: note.text, ts: note.ts, hits });
  }
  for (const exp of state.experiences) {
    const words = new Set(keywords(exp.task + ' ' + (exp.resultPreview || '')));
    let hits = 0;
    terms.forEach((t) => {
      if (words.has(t)) hits += 1;
    });
    if (hits > 0)
      scored.push({ kind: 'experience', text: exp.task, ts: exp.ts, hits, score: exp.score });
  }
  return scored.sort((a, b) => b.hits - a.hits).slice(0, limit);
}

// ---------------------------------------------------------------------------
// Planner: work out what kind of task this is, pick a strategy
// ---------------------------------------------------------------------------

const STRATEGIES = {
  remember: ['tagged note', 'plain note'],
  recall: ['keyword search', 'recent first'],
  calculate: ['direct evaluation'],
  analyze: ['key terms', 'readability'],
  plan: ['checklist', 'phases'],
  memory: ['tier summary'],
  general: ['memory-grounded', 'structured breakdown'],
};

function classify(task) {
  const t = task.trim().toLowerCase();
  if (/^(remember|note down|save|store|keep in mind)\b/.test(t) || /\bremember that\b/.test(t))
    return 'remember';
  // "What do you remember about X?" is a search; only a bare memory
  // question (no topic) gets the tier summary.
  if (
    /\b(memory state|summari[sz]e.*memory|your memory)\b/.test(t) ||
    /^what do you remember\??$/.test(t)
  )
    return 'memory';
  if (
    /^(what|when|who|where|which|recall|find|search)\b/.test(t) &&
    /\b(remember|note|saved|stored|know|told you)\b/.test(t)
  )
    return 'recall';
  if (/^(calculate|compute|solve|evaluate)\b/.test(t) || /[\d)]\s*[-+*/^%]\s*\(?\d/.test(t))
    return 'calculate';
  if (/^(analy[sz]e|count|summari[sz]e|review)\b/.test(t) || task.trim().length > 400)
    return 'analyze';
  if (/^(plan|how do i|how to|steps? (to|for)|roadmap)\b/.test(t)) return 'plan';
  return 'general';
}

function pickStrategy(state, intent) {
  const options = STRATEGIES[intent] || STRATEGIES.general;
  if (options.length === 1) return options[0];
  const stats = state.strategies[intent] || {};
  // Explore occasionally so a strategy that started badly can recover.
  if (Math.random() < 0.15) return options[Math.floor(Math.random() * options.length)];
  let best = options[0];
  let bestAvg = -1;
  for (const opt of options) {
    const s = stats[opt];
    // Untried strategies get a neutral prior so they get a fair first run.
    const avg = s && s.runs ? s.totalScore / s.runs : 0.6;
    if (avg > bestAvg) {
      bestAvg = avg;
      best = opt;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Executor tools (real work, done in the browser)
// ---------------------------------------------------------------------------

function toolRemember(state, task, strategy) {
  const text = task
    .replace(/^(please\s+)?(remember|note down|save|store|keep in mind)\s*(that\s+)?/i, '')
    .trim();
  if (!text) return { ok: false, result: 'There was nothing after "remember" to save.', usedMemory: 0 };
  const tags = strategy === 'tagged note' ? keywords(text).slice(0, 4) : [];
  state.notes.unshift({ id: uid(), ts: now(), text, tags });
  return {
    ok: true,
    result: `Saved to long-term memory${tags.length ? ` with tags: ${tags.join(', ')}` : ''}.\n\n“${text}”\n\nAsk me about it later and I will pull it back up.`,
    usedMemory: 0,
  };
}

function toolRecall(state, task, strategy) {
  let hits = searchMemory(state, task, 6);
  if (strategy === 'recent first') {
    hits = [...hits].sort((a, b) => new Date(b.ts) - new Date(a.ts));
  }
  if (!hits.length) {
    return {
      ok: false,
      result:
        'I searched my notes and past tasks and found nothing that matches. Tell me to remember something first, then ask again.',
      usedMemory: 0,
    };
  }
  const lines = hits.map((h) =>
    h.kind === 'note'
      ? `• Note: ${h.text}`
      : `• Past task (scored ${Math.round(h.score * 100)}%): ${h.text}`
  );
  return {
    ok: true,
    result: `Here is what I have on that:\n\n${lines.join('\n')}`,
    usedMemory: hits.length,
  };
}

function toolCalculate(task) {
  const expr = (task.match(/[-+*/().\d\s^%]+/g) || [])
    .join(' ')
    .replace(/\^/g, '**')
    .trim();
  if (!expr || !/\d/.test(expr) || !/[-+*/%]/.test(expr)) {
    return { ok: false, result: 'I could not find an arithmetic expression in that.', usedMemory: 0 };
  }
  // Only digits, operators, dots, parens and spaces reach this point.
  if (!/^[-+*/().\d\s]+$/.test(expr)) {
    return { ok: false, result: 'That expression has characters I will not evaluate.', usedMemory: 0 };
  }
  try {
    // eslint-disable-next-line no-new-func
    const value = Function(`"use strict"; return (${expr});`)();
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('not finite');
    const pretty = Number.isInteger(value) ? String(value) : String(Math.round(value * 1e6) / 1e6);
    return { ok: true, result: `${expr.replace(/\*\*/g, '^')} = ${pretty}`, usedMemory: 0 };
  } catch {
    return { ok: false, result: `I could not evaluate “${expr}”. Check the brackets and operators.`, usedMemory: 0 };
  }
}

function toolAnalyze(task, strategy) {
  const text = task.replace(/^(analy[sz]e|count|summari[sz]e|review)\s*[:\-]?\s*/i, '').trim();
  if (text.length < 20) {
    return {
      ok: false,
      result: 'Paste a longer piece of text after "analyze" and I will break it down.',
      usedMemory: 0,
    };
  }
  const words = text.split(/\s+/).filter(Boolean);
  const sentences = text.split(/[.!?]+/).filter((s) => s.trim().length > 0);
  const freq = {};
  keywords(text).forEach((w) => {
    freq[w] = (freq[w] || 0) + 1;
  });
  const top = Object.entries(freq)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([w, c]) => `${w} (${c})`)
    .join(', ');
  const readingMins = Math.max(1, Math.round(words.length / 200));
  if (strategy === 'readability') {
    const avgSentence = sentences.length ? (words.length / sentences.length).toFixed(1) : '0';
    const longWords = words.filter((w) => w.replace(/[^a-z]/gi, '').length > 7).length;
    return {
      ok: true,
      result:
        `${words.length} words, ${sentences.length} sentences, about ${readingMins} min to read.\n` +
        `Average sentence: ${avgSentence} words. Long words (8+ letters): ${longWords} ` +
        `(${Math.round((longWords / words.length) * 100)}%).\n` +
        (Number(avgSentence) > 22
          ? 'Sentences run long — splitting a few would make it easier to follow.'
          : 'Sentence length looks comfortable to read.'),
      usedMemory: 0,
    };
  }
  return {
    ok: true,
    result:
      `${words.length} words, ${sentences.length} sentences, about ${readingMins} min to read.\n` +
      `Key terms: ${top || 'none stood out'}.\n` +
      `Opens with: “${sentences[0].trim().slice(0, 140)}${sentences[0].length > 140 ? '…' : ''}”`,
    usedMemory: 0,
  };
}

function toolPlan(task, strategy) {
  const goal = task
    .replace(/^(plan|how do i|how to|steps? (to|for)|roadmap( for)?)\s*/i, '')
    .replace(/[?.]$/, '')
    .trim();
  if (!goal) return { ok: false, result: 'Tell me what you want to plan and I will break it down.', usedMemory: 0 };
  if (strategy === 'phases') {
    return {
      ok: true,
      result:
        `A simple way to approach “${goal}”:\n\n` +
        `Phase 1 — Understand: write down what done looks like, and what could get in the way.\n` +
        `Phase 2 — Prepare: gather what you need (time, tools, information) before starting.\n` +
        `Phase 3 — Do the smallest useful version first, then check it against the goal.\n` +
        `Phase 4 — Improve: fix the weakest part, repeat until it holds up.\n` +
        `Phase 5 — Wrap up: note what worked so the next run starts ahead.`,
      usedMemory: 0,
    };
  }
  return {
    ok: true,
    result:
      `Checklist for “${goal}”:\n\n` +
      `[ ] Write the goal in one sentence\n` +
      `[ ] List what you already have (skills, tools, time)\n` +
      `[ ] Break it into pieces that each take under an hour\n` +
      `[ ] Do the first piece today, however small\n` +
      `[ ] Check the result, adjust the list\n` +
      `[ ] Finish, then write down what you learned`,
    usedMemory: 0,
  };
}

function toolMemorySummary(state) {
  const exp = state.experiences;
  const avg = exp.length ? exp.reduce((s, e) => s + e.score, 0) / exp.length : 0;
  return {
    ok: true,
    result:
      `Session log: ${state.session.length} entries this visit.\n` +
      `Long-term notes: ${state.notes.length}.\n` +
      `Past tasks on record: ${exp.length}` +
      (exp.length ? `, average score ${Math.round(avg * 100)}%.` : '.') +
      (state.notes[0] ? `\n\nMost recent note: “${state.notes[0].text}”` : ''),
    usedMemory: state.notes.length,
  };
}

function toolGeneral(state, task, strategy) {
  const hits = searchMemory(state, task, 3);
  if (strategy === 'memory-grounded' && hits.length) {
    return {
      ok: true,
      result:
        `Working from what I already know:\n\n` +
        hits.map((h) => `• ${h.text}`).join('\n') +
        `\n\nThat is the relevant context I have. Add a model key in Settings if you want a full language-model answer built on top of it.`,
      usedMemory: hits.length,
    };
  }
  if (strategy === 'structured breakdown') {
    const terms = keywords(task).slice(0, 5);
    return {
      ok: true,
      result:
        `Breaking “${task.trim()}” down:\n\n` +
        `What it hinges on: ${terms.length ? terms.join(', ') : 'the details you give me'}.\n` +
        `First move: pin down the exact outcome you want.\n` +
        `Then: gather facts, try the smallest version, check, adjust.\n\n` +
        `I am running the local engine right now, so this is a scaffold, not a researched answer. ` +
        `Add a free model key (Groq, Gemini, OpenRouter) in Settings and I will answer properly.`,
      usedMemory: hits.length,
    };
  }
  return {
    ok: hits.length > 0,
    result: hits.length
      ? `From memory:\n\n${hits.map((h) => `• ${h.text}`).join('\n')}`
      : 'I do not have anything in memory about that yet, and I am running the local engine (no model key). ' +
        'Try "remember …", "analyze …", "plan …", a calculation, or add a free model key in Settings for open-ended questions.',
    usedMemory: 0,
  };
}

// ---------------------------------------------------------------------------
// Optional LLM brain (user's own key, called directly from the browser)
// ---------------------------------------------------------------------------

async function callLLM(state, task) {
  const { apiKey, baseUrl, model } = state.config;
  const hits = searchMemory(state, task, 4);
  const context = hits.length
    ? `\n\nRelevant memory:\n${hits.map((h) => `- ${h.text}`).join('\n')}`
    : '';
  const res = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: 'system',
          content:
            'You are a self-learning agent. Answer plainly and concretely. ' +
            'Use the provided memory when it is relevant and say so.' + context,
        },
        { role: 'user', content: task },
      ],
      temperature: 0.4,
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Model provider returned ${res.status}. ${body.slice(0, 160)}`);
  }
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error('The model returned an empty answer.');
  return { ok: true, result: text, usedMemory: hits.length, viaLLM: true };
}

// ---------------------------------------------------------------------------
// Evaluator + learner
// ---------------------------------------------------------------------------

function evaluate(intent, outcome) {
  let score = outcome.ok ? 0.62 : 0.25;
  if (outcome.usedMemory > 0) score += Math.min(0.18, outcome.usedMemory * 0.05);
  const len = (outcome.result || '').length;
  if (outcome.ok && len > 220) score += 0.1;
  else if (outcome.ok && len > 90) score += 0.05;
  if (outcome.viaLLM && outcome.ok) score += 0.08;
  if (intent === 'calculate' && outcome.ok) score = 0.97;
  if (intent === 'remember' && outcome.ok) score = 0.95;
  score = Math.max(0.05, Math.min(0.98, score));

  let feedback;
  if (!outcome.ok) feedback = 'That did not land. The strategy gets marked down and I will try another way next time.';
  else if (score >= 0.85) feedback = 'Clean run. This strategy earns a stronger vote for similar tasks.';
  else if (score >= 0.65) feedback = 'Solid result. Kept in memory with a good score.';
  else feedback = 'Workable, but thin. I will favour other strategies for this kind of task.';
  return { score, feedback };
}

function learn(state, intent, strategy, score) {
  if (!state.strategies[intent]) state.strategies[intent] = {};
  const s = state.strategies[intent][strategy] || { runs: 0, totalScore: 0 };
  s.runs += 1;
  s.totalScore += score;
  state.strategies[intent][strategy] = s;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export async function executeTask(state, taskText) {
  const task = taskText.trim();
  const intent = classify(task);
  const strategy = pickStrategy(state, intent);
  const steps = [
    `Read the task as a “${intent}” job.`,
    `Picked the “${strategy}” strategy${state.strategies[intent]?.[strategy] ? ' (it has scored well before)' : ''}.`,
  ];

  let outcome;
  const wantsLLM =
    state.config.apiKey && state.config.baseUrl && state.config.model && intent === 'general';
  if (wantsLLM) {
    try {
      outcome = await callLLM(state, task);
      steps.push(`Asked ${state.config.model} with memory context attached.`);
    } catch (err) {
      steps.push(`Model call failed (${err.message}) — fell back to the local engine.`);
      outcome = toolGeneral(state, task, strategy);
    }
  } else {
    switch (intent) {
      case 'remember':
        outcome = toolRemember(state, task, strategy);
        steps.push('Wrote to long-term memory.');
        break;
      case 'recall':
        outcome = toolRecall(state, task, strategy);
        steps.push('Searched notes and past tasks.');
        break;
      case 'calculate':
        outcome = toolCalculate(task);
        steps.push('Evaluated the expression directly.');
        break;
      case 'analyze':
        outcome = toolAnalyze(task, strategy);
        steps.push('Measured the text and pulled out its key terms.');
        break;
      case 'plan':
        outcome = toolPlan(task, strategy);
        steps.push('Broke the goal into ordered steps.');
        break;
      case 'memory':
        outcome = toolMemorySummary(state);
        steps.push('Counted all three memory tiers.');
        break;
      default:
        outcome = toolGeneral(state, task, strategy);
        steps.push(
          outcome.usedMemory
            ? 'Answered from memory.'
            : 'No memory matched, so I said so plainly instead of making something up.'
        );
    }
  }

  const { score, feedback } = evaluate(intent, outcome);
  steps.push(`Scored the result ${Math.round(score * 100)}/100 and stored the lesson.`);

  learn(state, intent, strategy, score);
  state.experiences.unshift({
    id: uid(),
    ts: now(),
    task,
    intent,
    strategy,
    score,
    feedback,
    ok: outcome.ok,
    resultPreview: (outcome.result || '').slice(0, 160),
  });
  state.session.push(
    { id: uid(), ts: now(), role: 'task', text: task },
    { id: uid(), ts: now(), role: 'result', text: (outcome.result || '').slice(0, 200) }
  );
  if (state.session.length > 60) state.session = state.session.slice(-60);
  if (state.experiences.length > 200) state.experiences = state.experiences.slice(0, 200);

  return {
    success: outcome.ok,
    status: outcome.ok ? 'Done' : 'Needs another approach',
    task,
    intent,
    result: outcome.result,
    steps,
    learning: { score, strategy_used: strategy, feedback },
  };
}

export function addTask(state, text) {
  const task = { id: uid(), ts: now(), text: text.trim(), status: 'pending' };
  state.tasks.unshift(task);
  return task;
}

export function getStatus(state) {
  return {
    status: 'running',
    components: {
      planner: 'ok',
      executor: 'ok',
      evaluator: 'ok',
      learner: 'ok',
      session_memory: 'ok',
      long_term_memory: 'ok',
      experience_record: 'ok',
      model: state.config.apiKey ? 'ok' : 'local',
    },
  };
}

export function getMemoryStats(state) {
  return {
    short_term_memory: { entries: state.session.length },
    long_term_memory: { entries: state.notes.length, recent: state.notes.slice(0, 4) },
    vector_memory: { entries: state.experiences.length },
  };
}

export function getLearningStats(state) {
  const exp = state.experiences;
  const successful = exp.filter((e) => e.ok).length;
  const unique = new Set(exp.map((e) => e.task.toLowerCase())).size;
  const strategyRows = [];
  Object.entries(state.strategies).forEach(([intent, byStrategy]) => {
    Object.entries(byStrategy).forEach(([name, s]) => {
      strategyRows.push({
        intent,
        name,
        runs: s.runs,
        avg: s.runs ? s.totalScore / s.runs : 0,
      });
    });
  });
  return {
    total_experiences: exp.length,
    successful_experiences: successful,
    success_rate: exp.length ? successful / exp.length : 0,
    unique_tasks: unique,
    strategies_learned: strategyRows.length,
    score_history: [...exp].reverse().slice(-24).map((e) => e.score),
    strategy_rows: strategyRows.sort((a, b) => b.avg - a.avg),
    recent: exp.slice(0, 4),
  };
}
