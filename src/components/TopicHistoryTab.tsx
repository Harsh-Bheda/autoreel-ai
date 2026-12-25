import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  History,
  RefreshCw,
  Search,
} from 'lucide-react';
import type { TopicHistoryEntry } from '../types';
import { findDuplicateTopics } from '../utils/config';

interface TopicHistoryTabProps {
  history: TopicHistoryEntry[];
  isLoading: boolean;
  errorMessage: string | null;
  onRefresh: () => void;
}

export function TopicHistoryTab({
  history,
  isLoading,
  errorMessage,
  onRefresh,
}: TopicHistoryTabProps) {
  const [query, setQuery] = useState('');
  const [candidateTopic, setCandidateTopic] = useState('');

  const filtered = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return history;
    return history.filter(
      (entry) =>
        entry.topic.toLowerCase().includes(trimmed) ||
        entry.title?.toLowerCase().includes(trimmed) ||
        entry.language?.toLowerCase().includes(trimmed)
    );
  }, [history, query]);

  const duplicateMatches = useMemo(() => {
    if (!candidateTopic.trim()) return [];
    return findDuplicateTopics(candidateTopic, history);
  }, [candidateTopic, history]);

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-[#232936] bg-[#12161D] p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-[#F1F3F7]">Topic History &amp; Duplicate Guard</h2>
            <p className="text-sm text-[#8B96A8] mt-1">
              Live view of <span className="font-mono text-[#CBD2DF]">automation/history.json</span> so you can verify every published video topic is unique.
            </p>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            className="inline-flex items-center gap-2 h-9 px-3.5 rounded-md border border-[#2B3342] bg-[#181D27] hover:bg-[#202633] disabled:opacity-60 text-xs font-medium text-[#E5E9F0] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Reload JSON
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="history-search-input" className="block text-xs font-medium text-[#8B96A8] mb-1.5">
              Filter saved topics
            </label>
            <div className="relative">
              <Search
                className="w-4 h-4 text-[#6E7A8E] absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                id="history-search-input"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search topics or titles..."
                className="w-full h-10 rounded-md border border-[#2B3342] bg-[#0B0D11] pl-9 pr-3 text-sm text-[#F1F3F7] placeholder:text-[#5B6577] focus:border-[#E86A33]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="duplicate-check-input" className="block text-xs font-medium text-[#8B96A8] mb-1.5">
              Check a planned topic for repeats
            </label>
            <input
              id="duplicate-check-input"
              type="text"
              value={candidateTopic}
              onChange={(e) => setCandidateTopic(e.target.value)}
              placeholder="Paste a video idea to verify uniqueness..."
              className="w-full h-10 rounded-md border border-[#2B3342] bg-[#0B0D11] px-3 text-sm text-[#F1F3F7] placeholder:text-[#5B6577] focus:border-[#E86A33]"
            />
          </div>
        </div>

        {candidateTopic.trim() ? (
          duplicateMatches.length > 0 ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-md border border-[#614415] bg-[#1F180B] px-3.5 py-2.5 text-sm text-[#FCD34D]"
            >
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                Matches {duplicateMatches.length} existing {duplicateMatches.length === 1 ? 'topic' : 'topics'}:{' '}
                <strong className="font-semibold">{duplicateMatches.map((m) => m.topic).join(', ')}</strong>
              </span>
            </div>
          ) : (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-md border border-[#214D34] bg-[#0F1F16] px-3.5 py-2.5 text-sm text-[#86EFAC]"
            >
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              <span>No duplicate found in automation/history.json. This topic is clear to publish.</span>
            </div>
          )
        ) : null}

        {errorMessage ? (
          <div className="rounded-md border border-[#5B2527] bg-[#211112] px-3.5 py-3 text-sm text-[#FCA5A5]">
            {errorMessage}
          </div>
        ) : null}
      </section>

      <section className="rounded-lg border border-[#232936] bg-[#12161D] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#1E2430] flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#F1F3F7]">Logged Topics</h3>
          <span className="text-xs text-[#8B96A8] tabular-nums">
            {filtered.length} of {history.length}
          </span>
        </div>

        {isLoading ? (
          <div className="p-6 space-y-2.5">
            {[1, 2, 3].map((row) => (
              <div key={row} className="h-9 rounded bg-[#181D27] animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center space-y-2.5">
            <History className="w-7 h-7 text-[#5B6577] mx-auto" aria-hidden="true" />
            <p className="text-sm font-medium text-[#CBD2DF]">
              {history.length === 0 ? 'No published topics yet' : 'No matching topics found'}
            </p>
            <p className="text-xs text-[#6E7A8E] max-w-md mx-auto leading-relaxed">
              {history.length === 0
                ? 'automation/history.json is initialized as []. Once a live run completes with DRY_RUN=false, the workflow automatically appends the topic and commits it back to your repository.'
                : 'Try clearing the search filter to view all recorded topics.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#1E2430] text-xs text-[#8B96A8]">
                  <th className="py-2.5 px-6 font-medium w-16">#</th>
                  <th className="py-2.5 px-6 font-medium">Topic</th>
                  <th className="py-2.5 px-6 font-medium">Language</th>
                  <th className="py-2.5 px-6 font-medium text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2430]">
                {filtered.map((entry, idx) => (
                  <tr key={entry.id} className="hover:bg-[#171C26] transition-colors">
                    <td className="py-2.5 px-6 font-mono text-xs text-[#6E7A8E] tabular-nums">
                      {String(idx + 1).padStart(2, '0')}
                    </td>
                    <td className="py-2.5 px-6">
                      <div className="font-medium text-[#F1F3F7]">{entry.topic}</div>
                      {entry.title ? (
                        <div className="text-xs text-[#8B96A8] mt-0.5">{entry.title}</div>
                      ) : null}
                    </td>
                    <td className="py-2.5 px-6 text-xs text-[#A6B0C2]">
                      {entry.language || '—'}
                    </td>
                    <td className="py-2.5 px-6 text-xs text-[#8B96A8] text-right font-mono tabular-nums whitespace-nowrap">
                      {entry.date || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
