import React, { useState, useRef, useEffect, useCallback } from 'react';

// ─── Types ────────────────────────────────────────────────────────────────────

type TestMode = 'words' | 'punctuation' | 'numbers';
type TimeLimitSecs = 15 | 30 | 60 | 120;
type TestPhase = 'idle' | 'generating' | 'ready' | 'typing' | 'finished';

interface LiveStats {
  wpm: number;
  rawWpm: number;
  accuracy: number;
  correctChars: number;
  incorrectChars: number;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const TIME_OPTIONS: TimeLimitSecs[] = [15, 30, 60, 120];

const MODE_LABELS: Record<TestMode, string> = {
  words: 'Words',
  punctuation: 'Punctuation',
  numbers: 'Numbers',
};

const FALLBACK_TEXT =
  'the quick brown fox jumps over the lazy dog and runs through the forest ' +
  'with great speed and agility while avoiding all obstacles on the path near ' +
  'the river under the bridge across the open field where many animals roam ' +
  'freely every single day without any fear of the world around them the sun ' +
  'shines bright above the rolling hills and gentle winds carry the scent of ' +
  'fresh pine trees through the cool morning air as birds sing their songs ' +
  'from high branches swaying softly in the breeze making everything feel ' +
  'calm and peaceful in this quiet place far from the busy city streets';

// In production (served by FastAPI) use relative URL; in dev use full URL
const BACKEND_URL = process.env.NODE_ENV === 'production' ? '/generate' : 'http://localhost:8000/generate';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function buildPrompt(mode: TestMode, theme: string): string {
  const t = theme.trim() || 'everyday life';

  const base: Record<TestMode, string> = {
    words:
      `Write a short continuous story about ${t}. ` +
      `Output ONLY lowercase words with no punctuation of any kind, no capitals, no numbers. ` +
      `Every word flows naturally as part of a story. ` +
      `Do not add quotes, dashes, commas, periods or any other punctuation marks whatsoever. ` +
      `Just plain lowercase words separated by single spaces. About 120 words.`,
    punctuation:
      `Write a short continuous story about ${t}. ` +
      `Use rich punctuation throughout — include commas, periods, semicolons, exclamation marks, and question marks. ` +
      `Capitalize the first word of every sentence and proper nouns. No numbers at all. ` +
      `Example style: "The old knight rode swiftly; his armor gleamed in the moonlight. ` +
      `Castles loomed ahead, dark and foreboding. Would he make it in time?" ` +
      `Output ONLY the story itself, about 120 words.`,
    numbers:
      `Write a short continuous story about ${t} that naturally includes numbers (dates, counts, ages, distances, times). ` +
      `Use proper punctuation and capitalization. No extra labels or commentary. ` +
      `Output ONLY the story, about 120 words.`,
  };

  return base[mode];
}

function computeStats(
  typed: string,
  target: string,
  elapsedMs: number,
  totalKeystrokes: number,
  totalErrors: number,
): LiveStats {
  const elapsedMin = elapsedMs / 60_000;

  // Count correct chars at current cursor positions (for display)
  let correctChars = 0;
  let incorrectChars = 0;
  for (let i = 0; i < typed.length; i++) {
    if (typed[i] === target[i]) correctChars++;
    else incorrectChars++;
  }

  // Net WPM: only fully correct words count
  const targetWords = target.split(' ');
  const typedWords = typed.split(' ');
  const correctWords = typedWords.filter(
    (word, i) => word === (targetWords[i] ?? '')
  ).length;

  const wpm = elapsedMin > 0 ? Math.round(correctWords / elapsedMin) : 0;
  const rawWpm = elapsedMin > 0 ? Math.round(typed.length / 5 / elapsedMin) : 0;

  // True accuracy: based on total keypresses ever made (backspace can't inflate it)
  const accuracy = totalKeystrokes > 0
    ? Math.round(((totalKeystrokes - totalErrors) / totalKeystrokes) * 100)
    : 100;

  return { wpm, rawWpm, accuracy, correctChars, incorrectChars };
}

// ─── Sub-components ───────────────────────────────────────────────────────────

interface StatPillProps {
  label: string;
  value: string | number;
  sub?: string;
  accent?: boolean;
}

function StatPill({ label, value, sub, accent = false }: StatPillProps) {
  return (
    <div style={styles.statPill}>
      <div style={styles.statLabel}>{label}</div>
      <div style={{ ...styles.statValue, color: accent ? GH.blue : GH.text }}>{value}</div>
      {sub && <div style={styles.statSub}>{sub}</div>}
    </div>
  );
}

interface CharProps {
  char: string;
  typed: string | undefined;
  isCaret: boolean;
  caretRef: ((el: HTMLSpanElement | null) => void) | null;
}

function Char({ char, typed, isCaret, caretRef }: CharProps) {
  let color = GH.muted;
  if (typed !== undefined) {
    color = typed === char ? GH.text : GH.red;
  }

  return (
    <span
      ref={caretRef ?? undefined}
      style={{ color, position: 'relative', background: typed !== undefined && typed !== char ? 'rgba(248,81,73,0.12)' : undefined }}
    >
      {isCaret && <span style={styles.caret} />}
      {char}
    </span>
  );
}

// ─── GitHub colour palette ────────────────────────────────────────────────────

const GH = {
  bg: '#0d1117',
  surface: '#161b22',
  border: '#30363d',
  muted: '#484f58',
  subtle: '#6e7681',
  text: '#e6edf3',
  blue: '#58a6ff',
  green: '#3fb950',
  red: '#f85149',
  yellow: '#d29922',
  orange: '#db6d28',
};

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles: Record<string, React.CSSProperties> = {
  page: {
    minHeight: '100vh',
    background: GH.bg,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    padding: '48px 16px',
    fontFamily: "'Fira Code', monospace",
    color: GH.text,
  },
  container: {
    width: '100%',
    maxWidth: 780,
  },

  // Header
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 40,
    paddingBottom: 20,
    borderBottom: `1px solid ${GH.border}`,
  },
  logoMark: {
    fontSize: 22,
    fontWeight: 700,
    color: GH.text,
    letterSpacing: '-0.03em',
  },
  logoAccent: { color: GH.blue },

  // Cards
  card: {
    background: GH.surface,
    border: `1px solid ${GH.border}`,
    borderRadius: 8,
    padding: '16px 20px',
    marginBottom: 16,
  },
  cardTitle: {
    fontSize: 11,
    fontWeight: 600,
    textTransform: 'uppercase',
    letterSpacing: '0.08em',
    color: GH.subtle,
    marginBottom: 12,
  },

  // Pill buttons (time + mode)
  pillRow: { display: 'flex', gap: 6, flexWrap: 'wrap' },
  pill: {
    background: 'transparent',
    border: `1px solid ${GH.border}`,
    borderRadius: 6,
    padding: '5px 14px',
    fontFamily: 'inherit',
    fontSize: 13,
    cursor: 'pointer',
    transition: 'all 0.15s',
    color: GH.subtle,
  },
  pillActive: {
    background: GH.blue,
    borderColor: GH.blue,
    color: '#fff',
  },

  // Theme input
  themeRow: { display: 'flex', gap: 8, alignItems: 'center' },
  themeInput: {
    flex: 1,
    background: GH.bg,
    border: `1px solid ${GH.border}`,
    borderRadius: 6,
    padding: '7px 12px',
    fontFamily: 'inherit',
    fontSize: 13,
    color: GH.text,
    outline: 'none',
    transition: 'border-color 0.15s',
  },
  generateBtn: {
    background: GH.green,
    border: 'none',
    borderRadius: 6,
    padding: '7px 18px',
    fontFamily: 'inherit',
    fontSize: 13,
    fontWeight: 600,
    color: '#fff',
    cursor: 'pointer',
    transition: 'opacity 0.15s',
  },

  // Timer
  timerSection: { marginBottom: 16 },
  timerValue: { fontSize: 42, fontWeight: 700, lineHeight: 1, marginBottom: 8 },
  timerTrack: {
    height: 2,
    background: GH.border,
    borderRadius: 2,
    overflow: 'hidden',
  },

  // Live stats row
  liveStatsRow: {
    display: 'flex',
    gap: 24,
    marginBottom: 12,
    paddingLeft: 2,
  },
  liveStat: { fontSize: 12, color: GH.subtle },
  liveStatVal: { color: GH.text, fontWeight: 600 },

  // Typing area
  typingCard: {
    background: GH.surface,
    border: `1px solid ${GH.border}`,
    borderRadius: 8,
    padding: '24px',
    position: 'relative',
    marginBottom: 16,
    cursor: 'text',
  },
  wordDisplay: {
    height: 148,
    overflow: 'hidden',
    fontSize: 20,
    lineHeight: '2rem',
    letterSpacing: '0.02em',
    userSelect: 'none',
    maskImage: 'linear-gradient(to bottom, transparent 0%, black 12%, black 82%, transparent 100%)',
    WebkitMaskImage: 'linear-gradient(to bottom, transparent 0%, black 12%, black 82%, transparent 100%)',
  },
  hiddenInput: {
    position: 'absolute',
    opacity: 0,
    inset: 0,
    width: '100%',
    height: '100%',
    cursor: 'text',
  },
  hint: {
    fontSize: 12,
    color: GH.muted,
    textAlign: 'center',
    marginTop: 12,
  },
  caret: {
    position: 'absolute',
    left: -1,
    top: '5%',
    width: 2,
    height: '90%',
    background: GH.blue,
    borderRadius: 1,
    animation: 'caretBlink 1s step-end infinite',
  },

  // Results
  resultsCard: {
    background: GH.surface,
    border: `1px solid ${GH.border}`,
    borderRadius: 8,
    padding: '32px 40px',
    marginTop: 16,
    animation: 'fadeUp 0.3s ease forwards',
  },
  resultsTitle: {
    fontSize: 12,
    fontWeight: 600,
    textTransform: 'uppercase',
    letterSpacing: '0.08em',
    color: GH.subtle,
    marginBottom: 24,
  },
  statGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(4, 1fr)',
    gap: 16,
    marginBottom: 28,
  },
  statPill: { textAlign: 'center' },
  statLabel: { fontSize: 11, color: GH.subtle, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 4 },
  statValue: { fontSize: 40, fontWeight: 700, lineHeight: 1 },
  statSub: { fontSize: 11, color: GH.muted, marginTop: 4 },
  btnRow: { display: 'flex', gap: 10, justifyContent: 'center' },
  btnPrimary: {
    background: GH.blue,
    border: 'none',
    borderRadius: 6,
    padding: '9px 24px',
    fontFamily: 'inherit',
    fontSize: 13,
    fontWeight: 600,
    color: '#fff',
    cursor: 'pointer',
  },
  btnGhost: {
    background: 'transparent',
    border: `1px solid ${GH.border}`,
    borderRadius: 6,
    padding: '9px 24px',
    fontFamily: 'inherit',
    fontSize: 13,
    fontWeight: 600,
    color: GH.subtle,
    cursor: 'pointer',
  },
  kbd: {
    background: GH.border,
    color: GH.subtle,
    padding: '1px 6px',
    borderRadius: 4,
    fontSize: 11,
  },

  // Spinner
  spinner: {
    width: 28,
    height: 28,
    border: `3px solid ${GH.border}`,
    borderTopColor: GH.blue,
    borderRadius: '50%',
    animation: 'spin 0.7s linear infinite',
    margin: '0 auto 12px',
  },
};

// ─── Main component ───────────────────────────────────────────────────────────

export default function TypingTest() {
  // Config state
  const [mode, setMode] = useState<TestMode>('words');
  const [timeLimit, setTimeLimit] = useState<TimeLimitSecs>(30);
  const [theme, setTheme] = useState<string>('');

  // Test state
  const [phase, setPhase] = useState<TestPhase>('idle');
  const [targetText, setTargetText] = useState<string>('');
  const [typed, setTyped] = useState<string>('');
  const [startTime, setStartTime] = useState<number | null>(null);
  const [timeLeft, setTimeLeft] = useState<number>(timeLimit);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [stats, setStats] = useState<LiveStats>({
    wpm: 0, rawWpm: 0, accuracy: 100, correctChars: 0, incorrectChars: 0,
  });
  // Track total keypresses ever (not just current typed string) for true accuracy
  const totalKeypressesRef = useRef<number>(0);
  const totalErrorsRef = useRef<number>(0);
  const [errCount, setErrCount] = useState<number>(0); // mirrors totalErrorsRef for re-render

  // Refs
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const caretElRef = useRef<HTMLSpanElement | null>(null);
  const caretRef = (el: HTMLSpanElement | null) => { caretElRef.current = el; };
  const clockRef = useRef<NodeJS.Timeout | null>(null);
  const statsRef = useRef<NodeJS.Timeout | null>(null);

  // ── Clock tick (timer + live WPM update) ──────────────────────────────────

  const stopTimers = useCallback(() => {
    if (clockRef.current) clearInterval(clockRef.current);
    if (statsRef.current) clearInterval(statsRef.current);
  }, []);

  const startTimers = useCallback((start: number, limit: number, getText: () => string, getTyped: () => string) => {
    stopTimers();

    // Update timer every 100ms
    clockRef.current = setInterval(() => {
      const elapsed = Date.now() - start;
      const remaining = Math.max(0, limit - Math.floor(elapsed / 1000));
      setTimeLeft(remaining);
      if (remaining === 0) {
        stopTimers();
        setPhase('finished');
      }
    }, 100);

    // Update WPM/stats every 250ms (so it decays when user stops typing)
    statsRef.current = setInterval(() => {
      const elapsed = Date.now() - start;
      setStats(computeStats(getTyped(), getText(), elapsed, totalKeypressesRef.current, totalErrorsRef.current));
    }, 250);
  }, [stopTimers]);

  // ── Generate text ─────────────────────────────────────────────────────────

  const generate = useCallback(async (overrideMode?: TestMode, overrideTheme?: string) => {
    stopTimers();
    setPhase('generating');
    setTyped('');
    setStartTime(null);
    setTimeLeft(timeLimit);
    setStats({ wpm: 0, rawWpm: 0, accuracy: 100, correctChars: 0, incorrectChars: 0 });
    totalKeypressesRef.current = 0;
    totalErrorsRef.current = 0;
    setErrCount(0);
    setBackendError(null);

    const activeMode = overrideMode ?? mode;
    const activeTheme = overrideTheme ?? theme;
    const prompt = buildPrompt(activeMode, activeTheme);

    try {
      const res = await fetch(BACKEND_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, mode: activeMode }),
      });
      if (!res.ok) throw new Error(`Backend returned ${res.status}`);
      const data = await res.json();
      const text = data.text?.trim();
      if (!text) throw new Error('Empty response from backend');
      setTargetText(text);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      setBackendError(`Backend error: ${msg}. Using fallback text.`);
      setTargetText(FALLBACK_TEXT);
    }

    setPhase('ready');
    setTimeout(() => inputRef.current?.focus(), 80);
  }, [mode, theme, timeLimit, stopTimers]);

  // ── Handle keystroke ──────────────────────────────────────────────────────

  // Use refs to give stable callbacks to intervals
  const typedRef = useRef(typed);
  const targetRef = useRef(targetText);
  useEffect(() => { typedRef.current = typed; }, [typed]);
  useEffect(() => { targetRef.current = targetText; }, [targetText]);

  const handleInput = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    if (phase === 'finished') return;
    const val = e.target.value;
    if (val.length > targetText.length) return;

    // First keystroke → start timers
    if (phase === 'ready' && val.length > 0) {
      const now = Date.now();
      setStartTime(now);
      setPhase('typing');
      startTimers(now, timeLimit, () => targetRef.current, () => typedRef.current);
    }

    // Track every new keypress (not deletions) for true accuracy
    if (val.length > typed.length) {
      totalKeypressesRef.current++;
      const i = val.length - 1;
      if (val[i] !== targetText[i]) {
        totalErrorsRef.current++;
        setErrCount(totalErrorsRef.current);
      }
    }

    setTyped(val);

    // Finished typing all characters
    if (val.length >= targetText.length) {
      stopTimers();
      setPhase('finished');
    }
  }, [phase, targetText, timeLimit, startTimers, stopTimers]);

  // ── Reset (keeps current text) ────────────────────────────────────────────

  const reset = useCallback(() => {
    stopTimers();
    setTyped('');
    setStartTime(null);
    setTimeLeft(timeLimit);
    setStats({ wpm: 0, rawWpm: 0, accuracy: 100, correctChars: 0, incorrectChars: 0 });
    totalKeypressesRef.current = 0;
    totalErrorsRef.current = 0;
    setErrCount(0);
    setPhase(targetText ? 'ready' : 'idle');
    setTimeout(() => inputRef.current?.focus(), 50);
  }, [stopTimers, timeLimit, targetText]);

  // ── Tab = reset ───────────────────────────────────────────────────────────

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab') { e.preventDefault(); reset(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [reset]);

  // ── Scroll caret into view ────────────────────────────────────────────────

  useEffect(() => {
    if (!caretElRef.current || !containerRef.current) return;
    const c = containerRef.current;
    const el = caretElRef.current;
    if (el.offsetTop < c.scrollTop + 30) c.scrollTop = el.offsetTop - 30;
    else if (el.offsetTop + el.offsetHeight > c.scrollTop + c.clientHeight - 30)
      c.scrollTop = el.offsetTop - c.clientHeight + 60;
  }, [typed]);

  // ── Cleanup on unmount ────────────────────────────────────────────────────

  useEffect(() => () => stopTimers(), [stopTimers]);

  // ── Derived values ────────────────────────────────────────────────────────

  const timerPercent = (timeLeft / timeLimit) * 100;
  const isLowTime = timeLeft <= 5 && phase === 'typing';
  const timerColor = isLowTime ? GH.red : GH.blue;
  const finalStats = startTime
    ? computeStats(typed, targetText, (phase === 'finished' ? (timeLimit - timeLeft) * 1000 : Date.now() - startTime), totalKeypressesRef.current, totalErrorsRef.current)
    : stats;

  // ── Render helpers ────────────────────────────────────────────────────────

  function renderText() {
    return targetText.split('').map((char, i) => (
      <Char
        key={i}
        char={char}
        typed={typed[i]}
        isCaret={i === typed.length}
        caretRef={i === typed.length ? caretRef : null}
      />
    ));
  }

  // ── JSX ───────────────────────────────────────────────────────────────────

  return (
    <div style={styles.page} onClick={() => inputRef.current?.focus()}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Fira+Code:wght@300;400;500;600;700&display=swap');
        @keyframes caretBlink { 0%,100%{opacity:1} 50%{opacity:0} }
        @keyframes fadeUp { from{opacity:0;transform:translateY(8px)} to{opacity:1;transform:translateY(0)} }
        @keyframes spin { to{transform:rotate(360deg)} }
        input:focus { border-color: ${GH.blue} !important; }
        button:hover { opacity: 0.85; }
      `}</style>

      <div style={styles.container}>

        {/* ── Header ── */}
        <header style={styles.header}>
          <div style={styles.logoMark}>
            ⌨ type<span style={styles.logoAccent}>forge</span>
          </div>
          <div style={{ fontSize: 12, color: GH.muted }}>
            ai-powered typing test
          </div>
        </header>

        {/* ── Backend error notice ── */}
        {backendError && (
          <div style={{ background: 'rgba(248,81,73,0.08)', border: `1px solid ${GH.red}`, borderRadius: 8, padding: '10px 16px', marginBottom: 16, fontSize: 12, color: GH.red, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>⚠</span>
            <span>{backendError}</span>
          </div>
        )}

        {/* ── Config row ── */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>

          {/* Time */}
          <div style={styles.card}>
            <div style={styles.cardTitle}>Duration</div>
            <div style={styles.pillRow}>
              {TIME_OPTIONS.map(t => (
                <button
                  key={t}
                  onClick={(e) => { e.stopPropagation(); setTimeLimit(t); reset(); }}
                  style={{ ...styles.pill, ...(timeLimit === t ? styles.pillActive : {}) }}
                >
                  {t}s
                </button>
              ))}
            </div>
          </div>

          {/* Mode */}
          <div style={styles.card}>
            <div style={styles.cardTitle}>Mode</div>
            <div style={styles.pillRow}>
              {(Object.keys(MODE_LABELS) as TestMode[]).map(m => (
                <button
                  key={m}
                  onClick={(e) => { e.stopPropagation(); setMode(m); }}
                  style={{ ...styles.pill, ...(mode === m ? styles.pillActive : {}) }}
                >
                  {MODE_LABELS[m]}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* ── AI Theme input ── */}
        <div style={styles.card}>
          <div style={styles.cardTitle}>✦ AI Theme — describe what you want to type about</div>
          <div style={styles.themeRow}>
            <input
              style={styles.themeInput}
              placeholder='e.g. "medieval fantasy", "space exploration", "cooking recipes", "cyberpunk city"…'
              value={theme}
              onChange={e => setTheme(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.stopPropagation(); generate(); } }}
              onClick={e => e.stopPropagation()}
            />
            <button
              style={{ ...styles.generateBtn, opacity: phase === 'generating' ? 0.6 : 1 }}
              disabled={phase === 'generating'}
              onClick={(e) => { e.stopPropagation(); generate(); }}
            >
              {phase === 'generating' ? 'Generating…' : 'Generate ✦'}
            </button>
          </div>
          <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {['medieval fantasy', 'space exploration', 'ocean life', 'cyberpunk city', 'ancient history'].map(s => (
              <button
                key={s}
                onClick={(e) => { e.stopPropagation(); setTheme(s); generate(undefined, s); }}
                style={{ ...styles.pill, fontSize: 11, padding: '3px 10px' }}
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        {/* ── Timer ── */}
        {phase !== 'idle' && (
          <div style={styles.timerSection}>
            <div style={{ ...styles.timerValue, color: timerColor, transition: 'color 0.3s' }}>
              {timeLeft}
              <span style={{ fontSize: 16, color: GH.muted, marginLeft: 4 }}>s</span>
            </div>
            <div style={styles.timerTrack}>
              <div style={{ height: '100%', width: `${timerPercent}%`, background: timerColor, borderRadius: 2, transition: 'width 0.1s linear, background 0.3s' }} />
            </div>
          </div>
        )}

        {/* ── Live stats ── */}
        {(phase === 'typing' || phase === 'ready') && (
          <div style={styles.liveStatsRow}>
            {[
              { label: 'wpm', value: stats.wpm, color: GH.blue },
              { label: 'raw', value: stats.rawWpm, color: GH.text },
              { label: 'acc', value: `${stats.accuracy}%`, color: stats.accuracy >= 95 ? GH.green : stats.accuracy >= 80 ? GH.yellow : GH.red },
              // totalErrorsRef never decrements — backspace can't erase past mistakes
              { label: 'errors', value: errCount, color: errCount === 0 ? GH.green : GH.red },
            ].map(({ label, value, color }) => (
              <span key={label} style={styles.liveStat}>
                {label} <span style={{ ...styles.liveStatVal, color }}>{value}</span>
              </span>
            ))}
          </div>
        )}

        {/* ── Typing area ── */}
        <div style={styles.typingCard}>
          {phase === 'generating' ? (
            <div style={{ textAlign: 'center', padding: '32px 0' }}>
              <div style={styles.spinner} />
              <div style={{ fontSize: 13, color: GH.muted }}>generating text with ai…</div>
            </div>
          ) : phase === 'idle' ? (
            <div style={{ textAlign: 'center', padding: '40px 0', color: GH.muted, fontSize: 14 }}>
              describe a theme and click <strong style={{ color: GH.green }}>Generate</strong> to begin
            </div>
          ) : (
            <>
              <div ref={containerRef} style={styles.wordDisplay}>
                {renderText()}
              </div>
              <input
                ref={inputRef}
                value={typed}
                onChange={handleInput}
                disabled={(['finished', 'generating'] as TestPhase[]).includes(phase)}
                style={styles.hiddenInput}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
              />
              {phase === 'ready' && (
                <div style={styles.hint}>
                  click here and start typing —{' '}
                  <kbd style={styles.kbd}>tab</kbd> to reset
                </div>
              )}
            </>
          )}
        </div>

        {/* ── Results ── */}
        {phase === 'finished' && (
          <div style={styles.resultsCard}>
            <div style={styles.resultsTitle}>Results</div>
            <div style={styles.statGrid}>
              <StatPill label="wpm" value={finalStats.wpm} sub={`raw ${finalStats.rawWpm}`} accent />
              <StatPill label="accuracy" value={`${finalStats.accuracy}%`} />
              <StatPill label="correct" value={finalStats.correctChars} />
              <StatPill label="errors" value={finalStats.incorrectChars} />
            </div>
            <div style={styles.btnRow}>
              <button style={styles.btnPrimary} onClick={(e) => { e.stopPropagation(); reset(); }}>
                ↺ Try Again
              </button>
              <button style={styles.btnGhost} onClick={(e) => { e.stopPropagation(); generate(); }}>
                New Text
              </button>
            </div>
            <div style={{ ...styles.hint, marginTop: 14 }}>
              <kbd style={styles.kbd}>tab</kbd> to restart instantly
            </div>
          </div>
        )}

      </div>
    </div>
  );
}