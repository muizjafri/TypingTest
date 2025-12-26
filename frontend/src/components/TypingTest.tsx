import React, { useState, useRef, useEffect } from 'react';

interface Stats {
  wpm: number;
  accuracy: number;
  errors: number;
}

type TestType = 'no-punctuation' | 'with-punctuation' | 'numbers' | 'code';
type TimeLimit = 15 | 30 | 60;

export default function TypingTest() {
  const [words, setWords] = useState<string>('');
  const [userInput, setUserInput] = useState<string>('');
  const [startTime, setStartTime] = useState<number | null>(null);
  const [timeLeft, setTimeLeft] = useState<number | null>(null);
  const [timeLimit, setTimeLimit] = useState<TimeLimit>(30);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [stats, setStats] = useState<Stats>({ wpm: 0, accuracy: 0, errors: 0 });
  const [isComplete, setIsComplete] = useState<boolean>(false);
  const [isTimeUp, setIsTimeUp] = useState<boolean>(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  // Timer countdown effect
  useEffect(() => {
    if (startTime && !isComplete && !isTimeUp) {
      timerRef.current = setInterval(() => {
        const elapsed = Math.floor((Date.now() - startTime) / 1000);
        const remaining = timeLimit - elapsed;
        
        if (remaining <= 0) {
          setTimeLeft(0);
          setIsTimeUp(true);
          handleTimeUp();
          if (timerRef.current) clearInterval(timerRef.current);
        } else {
          setTimeLeft(remaining);
        }
      }, 100);

      return () => {
        if (timerRef.current) clearInterval(timerRef.current);
      };
    }
  }, [startTime, isComplete, isTimeUp, timeLimit]);

  const handleTimeUp = () => {
    calculateStats(userInput, Date.now());
  };

  const generateWords = async (type: TestType): Promise<void> => {
    setIsGenerating(true);
    setUserInput('');
    setStartTime(null);
    setTimeLeft(null);
    setIsComplete(false);
    setIsTimeUp(false);
    setStats({ wpm: 0, accuracy: 0, errors: 0 });
    if (timerRef.current) clearInterval(timerRef.current);

    const prompts: Record<TestType, string> = {
      'no-punctuation': `Generate exactly 300 unique random common English words separated by single spaces with no punctuation, no numbers, no capitalization. Make them completely different each time. Just words with spaces between them. Use a random seed: ${Date.now()}`,
      'with-punctuation': `Generate exactly 300 unique random common English words with natural punctuation (periods, commas, question marks) and proper capitalization as in normal sentences. Make them completely different each time. Use a random seed: ${Date.now()}`,
      'numbers': `Generate exactly 300 unique random items that include words, numbers, and simple punctuation mixed naturally. Make them completely different each time. Use a random seed: ${Date.now()}`,
      'code': `Generate 300 unique words that include common programming keywords, variable names, and simple code-like syntax from JavaScript and Python. Make them completely different each time. Use a random seed: ${Date.now()}`
    };

    try {
      const response = await fetch('http://localhost:8000/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: prompts[type] })
      });

      if (!response.ok) {
        throw new Error('Failed to generate words');
      }

      const data = await response.json();
      setWords(data.text);
    } catch (error) {
      console.error('Backend not available, using demo words:', error);
      // Generate random demo words using timestamp for uniqueness
      const baseWords = ['the', 'quick', 'brown', 'fox', 'jumps', 'over', 'lazy', 'dog', 'runs', 'through', 'forest', 'with', 'great', 'speed', 'agility', 'while', 'avoiding', 'all', 'obstacles', 'path', 'near', 'river', 'under', 'bridge', 'across', 'field'];
      const shuffled = [...baseWords].sort(() => Math.random() - 0.5);
      const demoWords = shuffled.concat(shuffled, shuffled, shuffled).slice(0, 100).join(' ');
      setWords(demoWords);
    }

    setIsGenerating(false);
    setTimeout(() => inputRef.current?.focus(), 100);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>): void => {
    if (isComplete || isTimeUp) return;

    const input = e.target.value;
    
    if (!startTime && input.length > 0) {
      setStartTime(Date.now());
      setTimeLeft(timeLimit);
    }

    setUserInput(input);

    // Calculate live stats
    if (startTime) {
      const currentStats = calculateLiveStats(input);
      setStats(currentStats);
    }

    if (input.length >= words.length) {
      setIsComplete(true);
      calculateStats(input, Date.now());
      if (timerRef.current) clearInterval(timerRef.current);
    }
  };

  const calculateLiveStats = (input: string): Stats => {
    if (!startTime) return { wpm: 0, accuracy: 0, errors: 0 };

    const timeElapsed = (Date.now() - startTime) / 60000; // in minutes
    const wordsTyped = input.trim().split(/\s+/).filter(w => w.length > 0).length;
    const wpm = timeElapsed > 0 ? Math.round(wordsTyped / timeElapsed) : 0;

    let correctChars = 0;
    let errors = 0;
    for (let i = 0; i < input.length; i++) {
      if (i < words.length) {
        if (input[i] === words[i]) {
          correctChars++;
        } else {
          errors++;
        }
      }
    }

    const accuracy = input.length > 0 ? Math.round((correctChars / input.length) * 100) : 0;

    return { wpm, accuracy, errors };
  };

  const calculateStats = (input: string, endTime: number): void => {
    if (!startTime) return;

    const timeInMinutes = (endTime - startTime) / 60000;
    const wordsTyped = input.trim().split(/\s+/).filter(w => w.length > 0).length;
    const wpm = Math.round(wordsTyped / timeInMinutes);

    let correctChars = 0;
    let errors = 0;
    for (let i = 0; i < Math.min(input.length, words.length); i++) {
      if (input[i] === words[i]) {
        correctChars++;
      } else {
        errors++;
      }
    }

    const accuracy = input.length > 0 ? Math.round((correctChars / input.length) * 100) : 0;

    setStats({ wpm, accuracy, errors });
  };

  const getCharacterClass = (index: number): string => {
    if (index >= userInput.length) return 'text-gray-400';
    if (userInput[index] === words[index]) return 'text-green-600';
    return 'text-red-600 bg-red-100';
  };

  const getCurrentWordIndex = (): number => {
    return userInput.length;
  };

  const resetTest = () => {
    setUserInput('');
    setStartTime(null);
    setTimeLeft(null);
    setIsComplete(false);
    setIsTimeUp(false);
    setStats({ wpm: 0, accuracy: 0, errors: 0 });
    if (timerRef.current) clearInterval(timerRef.current);
    inputRef.current?.focus();
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 p-8">
      <div className="max-w-5xl mx-auto">
        <h1 className="text-4xl font-bold text-center mb-2 text-indigo-900">AI-Powered Typing Test</h1>
        <p className="text-center text-gray-600 mb-8">Test your typing speed with AI-generated content</p>

        {/* Time Limit Selection */}
        <div className="bg-white rounded-lg shadow-md p-6 mb-6">
          <h2 className="text-lg font-semibold mb-4 text-gray-700">Time Limit:</h2>
          <div className="grid grid-cols-3 gap-3">
            <button
              onClick={() => {
                setTimeLimit(15);
                resetTest();
              }}
              disabled={startTime !== null}
              className={`${
                timeLimit === 15 ? 'bg-indigo-600 text-white' : 'bg-gray-200 text-gray-700'
              } hover:bg-indigo-500 hover:text-white disabled:opacity-50 font-medium py-3 px-4 rounded-lg transition-colors`}
            >
              15 seconds
            </button>
            <button
              onClick={() => {
                setTimeLimit(30);
                resetTest();
              }}
              disabled={startTime !== null}
              className={`${
                timeLimit === 30 ? 'bg-indigo-600 text-white' : 'bg-gray-200 text-gray-700'
              } hover:bg-indigo-500 hover:text-white disabled:opacity-50 font-medium py-3 px-4 rounded-lg transition-colors`}
            >
              30 seconds
            </button>
            <button
              onClick={() => {
                setTimeLimit(60);
                resetTest();
              }}
              disabled={startTime !== null}
              className={`${
                timeLimit === 60 ? 'bg-indigo-600 text-white' : 'bg-gray-200 text-gray-700'
              } hover:bg-indigo-500 hover:text-white disabled:opacity-50 font-medium py-3 px-4 rounded-lg transition-colors`}
            >
              60 seconds
            </button>
          </div>
        </div>

        {/* Test Type Selection */}
        <div className="bg-white rounded-lg shadow-md p-6 mb-6">
          <h2 className="text-lg font-semibold mb-4 text-gray-700">Select Test Type:</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <button
              onClick={() => generateWords('no-punctuation')}
              disabled={isGenerating}
              className="bg-indigo-600 hover:bg-indigo-700 disabled:bg-gray-400 text-white font-medium py-3 px-4 rounded-lg transition-colors"
            >
              No Punctuation
            </button>
            <button
              onClick={() => generateWords('with-punctuation')}
              disabled={isGenerating}
              className="bg-purple-600 hover:bg-purple-700 disabled:bg-gray-400 text-white font-medium py-3 px-4 rounded-lg transition-colors"
            >
              With Punctuation
            </button>
            <button
              onClick={() => generateWords('numbers')}
              disabled={isGenerating}
              className="bg-pink-600 hover:bg-pink-700 disabled:bg-gray-400 text-white font-medium py-3 px-4 rounded-lg transition-colors"
            >
              Numbers Mixed
            </button>
            <button
              onClick={() => generateWords('code')}
              disabled={isGenerating}
              className="bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-400 text-white font-medium py-3 px-4 rounded-lg transition-colors"
            >
              Code Syntax
            </button>
          </div>
        </div>

        {/* Timer Display */}
        {timeLeft !== null && !isComplete && !isTimeUp && (
          <div className="bg-white rounded-lg shadow-md p-6 mb-6">
            <div className="text-center">
              <div className={`text-5xl font-bold ${timeLeft <= 5 ? 'text-red-600 animate-pulse' : 'text-indigo-600'}`}>
                {timeLeft}s
              </div>
              <div className="text-sm text-gray-600 mt-2">Time Remaining</div>
            </div>
          </div>
        )}

        {/* Live Stats Display */}
        {startTime && !isComplete && !isTimeUp && (
          <div className="bg-white rounded-lg shadow-md p-6 mb-6">
            <div className="grid grid-cols-3 gap-4 text-center">
              <div>
                <div className="text-3xl font-bold text-indigo-600">{stats.wpm}</div>
                <div className="text-sm text-gray-600">WPM</div>
              </div>
              <div>
                <div className="text-3xl font-bold text-green-600">{stats.accuracy}%</div>
                <div className="text-sm text-gray-600">Accuracy</div>
              </div>
              <div>
                <div className="text-3xl font-bold text-red-600">{stats.errors}</div>
                <div className="text-sm text-gray-600">Errors</div>
              </div>
            </div>
          </div>
        )}

        {/* Typing Area */}
        <div className="bg-white rounded-lg shadow-md p-6 mb-6">
          {isGenerating ? (
            <div className="text-center py-12">
              <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-indigo-600 mb-4"></div>
              <p className="text-gray-600">Generating words with AI...</p>
            </div>
          ) : words ? (
            <>
              <div className="font-mono text-xl leading-relaxed mb-4 p-4 bg-gray-50 rounded-lg h-64 overflow-y-auto">
                {words.split('').map((char, index) => (
                  <span
                    key={index}
                    className={`${getCharacterClass(index)} ${
                      index === getCurrentWordIndex() ? 'border-l-2 border-indigo-600' : ''
                    }`}
                  >
                    {char}
                  </span>
                ))}
              </div>
              <textarea
                ref={inputRef}
                value={userInput}
                onChange={handleInputChange}
                disabled={isComplete || isTimeUp}
                className="w-full h-32 p-4 border-2 border-gray-300 rounded-lg font-mono text-lg focus:outline-none focus:border-indigo-500 disabled:bg-gray-100"
                placeholder="Start typing here to begin the timer..."
              />
              {(isComplete || isTimeUp) && (
                <div className="mt-4 p-6 bg-gradient-to-r from-green-50 to-blue-50 border-2 border-green-500 rounded-lg">
                  <h3 className="text-3xl font-bold text-green-700 mb-4 text-center">
                    {isTimeUp ? '⏰ Time\'s Up!' : '🎉 Test Complete!'}
                  </h3>
                  <div className="grid grid-cols-3 gap-4 mb-4">
                    <div className="text-center">
                      <div className="text-4xl font-bold text-indigo-600">{stats.wpm}</div>
                      <div className="text-sm text-gray-600">Words Per Minute</div>
                    </div>
                    <div className="text-center">
                      <div className="text-4xl font-bold text-green-600">{stats.accuracy}%</div>
                      <div className="text-sm text-gray-600">Accuracy</div>
                    </div>
                    <div className="text-center">
                      <div className="text-4xl font-bold text-red-600">{stats.errors}</div>
                      <div className="text-sm text-gray-600">Errors Made</div>
                    </div>
                  </div>
                  <button
                    onClick={resetTest}
                    className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-medium py-3 px-4 rounded-lg transition-colors"
                  >
                    Try Again
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="text-center py-12 text-gray-500">
              <p className="text-xl">Select a time limit and test type above to get started!</p>
            </div>
          )}
        </div>

        {/* Instructions */}
        <div className="bg-white rounded-lg shadow-md p-6">
          <h3 className="font-semibold text-gray-700 mb-2">Instructions:</h3>
          <ul className="text-sm text-gray-600 space-y-1">
            <li>• Choose your preferred time limit (15, 30, or 60 seconds)</li>
            <li>• Click a test type button to generate new words</li>
            <li>• Start typing to begin the countdown timer</li>
            <li>• Green text shows correct characters, red shows errors</li>
            <li>• Your stats update in real-time as you type</li>
            <li>• Each refresh generates completely new words</li>
          </ul>
        </div>
      </div>
    </div>
  );
}