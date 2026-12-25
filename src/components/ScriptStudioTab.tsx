import { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Copy,
  Film,
  Loader2,
  Wand2,
} from 'lucide-react';
import type {
  ChannelConfig,
  GeneratedScript,
  LanguageCode,
  TopicHistoryEntry,
} from '../types';
import { findDuplicateTopics } from '../utils/config';

interface ScriptStudioTabProps {
  config: ChannelConfig;
  history: TopicHistoryEntry[];
}

const LANGUAGES: LanguageCode[] = ['English', 'Hindi', 'Gujarati'];

export function ScriptStudioTab({ config, history }: ScriptStudioTabProps) {
  const [niche, setNiche] = useState(config.niche);
  const [language, setLanguage] = useState<LanguageCode>(config.language);
  const [customAngle, setCustomAngle] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [generated, setGenerated] = useState<{
    script: GeneratedScript;
    language: string;
    niche: string;
    model: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 1800);
    } catch {
      setErrorMessage('Clipboard access was blocked by the browser.');
    }
  };

  const handleGenerate = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedNiche = niche.trim();
    if (trimmedNiche.length < 2) {
      setErrorMessage('Please enter a channel niche before generating a script.');
      return;
    }

    setIsGenerating(true);
    try {
      const response = await fetch('/api/script/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          niche: trimmedNiche,
          language,
          customAngle: customAngle.trim(),
        }),
      });

      const payload = (await response.json()) as {
        error?: string;
        script?: GeneratedScript;
        language?: string;
        niche?: string;
        model?: string;
      };

      if (!response.ok || !payload.script) {
        throw new Error(payload.error || 'Could not generate a script right now.');
      }

      setGenerated({
        script: payload.script,
        language: payload.language ?? language,
        niche: payload.niche ?? trimmedNiche,
        model: payload.model ?? 'gemini-3.5-flash-lite',
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Script generation failed.');
    } finally {
      setIsGenerating(false);
    }
  };

  const duplicateMatches = generated
    ? findDuplicateTopics(generated.script.topic, history)
    : [];

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-[#232936] bg-[#12161D] p-6">
        <p className="text-sm text-[#8B96A8] mb-5">
          Generate a 35–45 second 5-scene vertical video script with server-side Gemini (<span className="font-mono text-[#CBD2DF]">gemini-3.5-flash-lite</span>) in English, Hindi, or Gujarati.
        </p>

        <form onSubmit={handleGenerate} className="space-y-5" noValidate>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-6">
              <label htmlFor="studio-niche-input" className="block text-sm font-medium text-[#CBD2DF] mb-1.5">
                Channel niche
              </label>
              <input
                id="studio-niche-input"
                type="text"
                value={niche}
                onChange={(e) => setNiche(e.target.value)}
                placeholder="e.g. Unsolved Ancient Engineering Mysteries"
                className="w-full h-11 rounded-md border border-[#2B3342] bg-[#0B0D11] px-3.5 text-sm text-[#F1F3F7] placeholder:text-[#5B6577] focus:border-[#E86A33] transition-colors"
              />
            </div>

            <div className="lg:col-span-6">
              <span className="block text-sm font-medium text-[#CBD2DF] mb-1.5">Output language</span>
              <div
                role="radiogroup"
                aria-label="Output language"
                className="grid grid-cols-3 gap-1 p-1 rounded-md border border-[#2B3342] bg-[#0B0D11] h-11"
              >
                {LANGUAGES.map((lang) => {
                  const selected = language === lang;
                  return (
                    <button
                      key={lang}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setLanguage(lang)}
                      className={`rounded text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        selected
                          ? 'bg-[#E86A33] text-white'
                          : 'text-[#8B96A8] hover:text-[#F1F3F7]'
                      }`}
                    >
                      {lang}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div>
            <label htmlFor="studio-angle-input" className="block text-sm font-medium text-[#CBD2DF] mb-1.5">
              Optional angle or hook idea
            </label>
            <input
              id="studio-angle-input"
              type="text"
              value={customAngle}
              onChange={(e) => setCustomAngle(e.target.value)}
              placeholder="Optional — leave blank to let Gemini pick a fresh high-retention topic"
              className="w-full h-11 rounded-md border border-[#2B3342] bg-[#0B0D11] px-3.5 text-sm text-[#F1F3F7] placeholder:text-[#5B6577] focus:border-[#E86A33] transition-colors"
            />
          </div>

          {errorMessage ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-md border border-[#5B2527] bg-[#211112] px-3.5 py-3 text-sm text-[#FCA5A5]"
            >
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={isGenerating}
              className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-md bg-[#E86A33] hover:bg-[#D85C26] disabled:opacity-60 text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isGenerating ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Wand2 className="w-4 h-4" aria-hidden="true" />
              )}
              {isGenerating ? 'Generating 5-Scene Script...' : 'Generate Script'}
            </button>
            <span className="text-xs text-[#6E7A8E]">
              Automatically checks against {history.length} saved {history.length === 1 ? 'topic' : 'topics'} in history.json
            </span>
          </div>
        </form>
      </section>

      {isGenerating ? (
        <section aria-label="Generating script" className="space-y-4">
          <div className="h-28 rounded-lg border border-[#232936] bg-[#12161D] animate-pulse" />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {[1, 2, 3, 4].map((slot) => (
              <div
                key={slot}
                className="h-44 rounded-lg border border-[#232936] bg-[#12161D] animate-pulse"
              />
            ))}
          </div>
        </section>
      ) : null}

      {!isGenerating && !generated ? (
        <section className="rounded-lg border border-dashed border-[#2B3342] bg-[#12161D]/40 p-10 text-center space-y-3">
          <Film className="w-7 h-7 text-[#5B6577] mx-auto" aria-hidden="true" />
          <h3 className="text-base font-semibold text-[#CBD2DF]">Ready to storyboard your next Short</h3>
          <p className="text-sm text-[#8B96A8] max-w-md mx-auto">
            Pick a niche and language above to preview the Scene 1 hook, full 5-scene narration, vertical 9:16 image prompts, YouTube title, and hashtags.
          </p>
        </section>
      ) : null}

      {!isGenerating && generated ? (
        <div className="space-y-6">
          {duplicateMatches.length > 0 ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-md border border-[#614415] bg-[#1F180B] px-4 py-3 text-sm text-[#FCD34D]"
            >
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                Possible overlap with past topic: <strong className="font-semibold">{duplicateMatches[0].topic}</strong>
              </span>
            </div>
          ) : null}

          <section className="rounded-lg border border-[#232936] bg-[#12161D] p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1.5 max-w-3xl">
                <div className="text-xs text-[#8B96A8] tabular-nums">
                  {generated.language} · {generated.script.estimatedDurationSeconds}s runtime · {generated.script.scenes.length} scenes · {generated.model}
                </div>
                <h3 className="text-2xl font-semibold text-[#F1F3F7] leading-tight">
                  {generated.script.youtubeTitle}
                </h3>
                <div className="text-xs text-[#6E7A8E]">
                  Topic key: <span className="font-mono text-[#A6B0C2]">{generated.script.topic}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleCopy('title', generated.script.youtubeTitle)}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-md border border-[#2B3342] bg-[#181D27] hover:bg-[#202633] text-xs font-medium text-[#E5E9F0] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedKey === 'title' ? (
                  <Check className="w-3.5 h-3.5 text-[#4ADE80]" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                {copiedKey === 'title' ? 'Copied title' : 'Copy title'}
              </button>
            </div>

            <div className="rounded-md border border-[#3B2A23] bg-[#181311] p-4">
              <div className="text-xs font-semibold text-[#F48A5A] mb-1.5">Scene 1 Hook (first 3 seconds)</div>
              <p className="text-base font-medium text-[#F1F3F7] leading-relaxed">
                &ldquo;{generated.script.hook || generated.script.scenes[0]?.narration}&rdquo;
              </p>
            </div>

            <div className="border-t border-[#1E2430] pt-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="space-y-2 max-w-3xl">
                <p className="text-sm text-[#CBD2DF] leading-relaxed">{generated.script.caption}</p>
                <p className="text-xs font-mono text-[#8B96A8] leading-relaxed">
                  {generated.script.hashtags.join(' ')}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  void handleCopy(
                    'meta',
                    `${generated.script.caption}\n\n${generated.script.hashtags.join(' ')}`
                  )
                }
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-md border border-[#2B3342] bg-[#181D27] hover:bg-[#202633] text-xs font-medium text-[#E5E9F0] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedKey === 'meta' ? (
                  <Check className="w-3.5 h-3.5 text-[#4ADE80]" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                {copiedKey === 'meta' ? 'Copied caption' : 'Copy caption & tags'}
              </button>
            </div>
          </section>

          <section aria-label="Five scene storyboard" className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {generated.script.scenes.map((scene) => {
              const promptKey = `prompt-${scene.sceneNumber}`;
              const narrationKey = `narration-${scene.sceneNumber}`;
              return (
                <article
                  key={scene.sceneNumber}
                  className="rounded-lg border border-[#232936] bg-[#12161D] p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2 text-xs text-[#8B96A8] tabular-nums">
                      <span className="font-semibold text-[#F1F3F7]">
                        Scene {String(scene.sceneNumber).padStart(2, '0')} · {scene.role}
                      </span>
                      <span>{scene.durationSeconds}s</span>
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-xs font-medium text-[#8B96A8]">Narration</span>
                        <button
                          type="button"
                          onClick={() => void handleCopy(narrationKey, scene.narration)}
                          className="inline-flex items-center gap-1 text-xs text-[#8B96A8] hover:text-[#F1F3F7] transition-colors cursor-pointer"
                        >
                          {copiedKey === narrationKey ? (
                            <Check className="w-3 h-3 text-[#4ADE80]" aria-hidden="true" />
                          ) : (
                            <Copy className="w-3 h-3" aria-hidden="true" />
                          )}
                          {copiedKey === narrationKey ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                      <p className="text-sm text-[#F1F3F7] leading-relaxed">{scene.narration}</p>
                    </div>
                  </div>

                  <div className="border-t border-[#1E2430] pt-3">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-xs font-medium text-[#8B96A8]">9:16 AI image prompt</span>
                      <button
                        type="button"
                        onClick={() => void handleCopy(promptKey, scene.imagePrompt)}
                        className="inline-flex items-center gap-1 text-xs text-[#8B96A8] hover:text-[#F1F3F7] transition-colors cursor-pointer"
                      >
                        {copiedKey === promptKey ? (
                          <Check className="w-3 h-3 text-[#4ADE80]" aria-hidden="true" />
                        ) : (
                          <Copy className="w-3 h-3" aria-hidden="true" />
                        )}
                        {copiedKey === promptKey ? 'Copied' : 'Copy prompt'}
                      </button>
                    </div>
                    <p className="text-xs font-mono text-[#A6B0C2] leading-relaxed">
                      {scene.imagePrompt}
                    </p>
                  </div>
                </article>
              );
            })}
          </section>
        </div>
      ) : null}
    </div>
  );
}
