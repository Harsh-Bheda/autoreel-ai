import type {
  ChannelConfig,
  LanguageCode,
  TopicHistoryEntry,
  VoicePreset,
} from '../types';

export const VOICE_PRESETS: VoicePreset[] = [
  {
    id: 'en-US-AndrewNeural',
    label: 'Andrew (English)',
    language: 'English',
    locale: 'en-US',
    description: 'Confident, clear storytelling tone for global Shorts & Reels.',
  },
  {
    id: 'hi-IN-MadhurNeural',
    label: 'Madhur (Hindi)',
    language: 'Hindi',
    locale: 'hi-IN',
    description: 'Natural Hindi voiceover for high-retention narration.',
  },
  {
    id: 'gu-IN-NiranjanNeural',
    label: 'Niranjan (Gujarati)',
    language: 'Gujarati',
    locale: 'gu-IN',
    description: 'Expressive Gujarati voiceover tailored for regional audiences.',
  },
];

export const DEFAULT_CHANNEL_CONFIG: ChannelConfig = {
  niche: 'Mind-Blowing Psychology & Human Behavior Facts',
  language: 'English',
  voice: 'en-US-AndrewNeural',
  dryRun: true,
  scheduleCron: '30 12 * * *',
  scheduleDisplay: '6:00 PM IST daily',
  branch: 'main',
  workflowFile: 'daily_short.yml',
};

export const STORAGE_KEYS = {
  channelConfig: 'autoreel.channelConfig.v1',
  githubRepo: 'autoreel.github.repo.v1',
  githubToken: 'autoreel.github.pat.v1',
} as const;

export function getVoiceById(voiceId: string): VoicePreset {
  return VOICE_PRESETS.find((preset) => preset.id === voiceId) ?? VOICE_PRESETS[0];
}

export function getVoiceForLanguage(language: LanguageCode): VoicePreset {
  return VOICE_PRESETS.find((preset) => preset.language === language) ?? VOICE_PRESETS[0];
}

export interface ParsedRepo {
  owner: string;
  repo: string;
  normalized: string;
}

export function parseGitHubRepo(input: string): ParsedRepo | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  let pathCandidate = trimmed;
  if (trimmed.startsWith('https://github.com/') || trimmed.startsWith('http://github.com/')) {
    pathCandidate = trimmed.replace(/^https?:\/\/github\.com\//i, '');
  } else if (trimmed.startsWith('github.com/')) {
    pathCandidate = trimmed.slice('github.com/'.length);
  }

  pathCandidate = pathCandidate.replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '');
  const parts = pathCandidate.split('/').filter(Boolean);
  if (parts.length !== 2) return null;

  const [owner, repo] = parts;
  const validOwner = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
  const validRepo = /^[A-Za-z0-9._-]{1,100}$/;

  if (!validOwner.test(owner) || !validRepo.test(repo) || repo === '.' || repo === '..') {
    return null;
  }

  return { owner, repo, normalized: `${owner}/${repo}` };
}

export function validateDispatchInputs(repoInput: string, tokenInput: string): {
  ok: boolean;
  error?: string;
  parsedRepo?: ParsedRepo;
  token?: string;
} {
  const parsedRepo = parseGitHubRepo(repoInput);
  if (!parsedRepo) {
    return {
      ok: false,
      error: 'Enter a valid GitHub repository in owner/repo format (for example, harshbheda/autoreel-ai).',
    };
  }

  const token = tokenInput.trim();
  if (!token) {
    return {
      ok: false,
      error: 'Enter your GitHub Personal Access Token (stored only in this browser) with workflow dispatch scope.',
    };
  }

  if (token.length < 16 || /\s/.test(token)) {
    return {
      ok: false,
      error: 'GitHub token appears malformed. Paste the full token without spaces.',
    };
  }

  return { ok: true, parsedRepo, token };
}

export function normalizeTopic(topic: string): string {
  return topic
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function findDuplicateTopics(candidate: string, history: TopicHistoryEntry[]): TopicHistoryEntry[] {
  const normalizedCandidate = normalizeTopic(candidate);
  if (!normalizedCandidate) return [];

  const candidateTokens = new Set(
    normalizedCandidate.split(' ').filter((word) => word.length >= 3)
  );

  return history.filter((entry) => {
    const normalizedEntry = normalizeTopic(entry.topic);
    if (!normalizedEntry) return false;
    if (normalizedEntry === normalizedCandidate) return true;
    if (
      normalizedCandidate.length >= 8 &&
      (normalizedEntry.includes(normalizedCandidate) || normalizedCandidate.includes(normalizedEntry))
    ) {
      return true;
    }

    if (candidateTokens.size >= 3) {
      const entryTokens = normalizedEntry.split(' ').filter((word) => word.length >= 3);
      if (entryTokens.length === 0) return false;
      const overlap = entryTokens.filter((token) => candidateTokens.has(token)).length;
      const ratio = overlap / Math.min(candidateTokens.size, entryTokens.length);
      return ratio >= 0.75;
    }

    return false;
  });
}

function escapeYamlDoubleQuoted(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ');
}

export function generateWorkflowConfigSnippet(config: ChannelConfig): string {
  const safeNiche = escapeYamlDoubleQuoted(config.niche.trim() || DEFAULT_CHANNEL_CONFIG.niche);
  const safeLanguage = escapeYamlDoubleQuoted(config.language);
  const safeVoice = escapeYamlDoubleQuoted(config.voice);
  const safeDryRun = config.dryRun ? 'true' : 'false';
  const safeCron = escapeYamlDoubleQuoted(config.scheduleCron || '30 12 * * *');

  return [
    '# Paste into .github/workflows/daily_short.yml',
    'on:',
    '  schedule:',
    `    - cron: "${safeCron}" # 6:00 PM IST`,
    '  workflow_dispatch:',
    '    inputs:',
    '      dry_run:',
    '        description: "Render preview MP4 without publishing"',
    '        required: false',
    `        default: "${safeDryRun}"`,
    '        type: choice',
    '        options:',
    '          - "true"',
    '          - "false"',
    '',
    'env:',
    `  CHANNEL_NICHE: "${safeNiche}"`,
    `  VIDEO_LANGUAGE: "${safeLanguage}"`,
    `  TTS_VOICE: "${safeVoice}"`,
    `  DRY_RUN: \${{ github.event.inputs.dry_run || '${safeDryRun}' }}`,
  ].join('\n');
}

export function formatRunStatusLabel(status: string, conclusion: string | null): {
  label: string;
  tone: 'neutral' | 'success' | 'warning' | 'danger' | 'active';
} {
  if (status === 'queued' || status === 'waiting' || status === 'pending') {
    return { label: 'Queued', tone: 'warning' };
  }
  if (status === 'in_progress') {
    return { label: 'Running', tone: 'active' };
  }
  if (status === 'completed') {
    if (conclusion === 'success') return { label: 'Succeeded', tone: 'success' };
    if (conclusion === 'failure') return { label: 'Failed', tone: 'danger' };
    if (conclusion === 'cancelled') return { label: 'Cancelled', tone: 'neutral' };
    if (conclusion === 'timed_out') return { label: 'Timed out', tone: 'danger' };
    return { label: conclusion ? conclusion.replace(/_/g, ' ') : 'Completed', tone: 'neutral' };
  }
  return { label: status.replace(/_/g, ' '), tone: 'neutral' };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let size = bytes;
  let index = 0;
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024;
    index += 1;
  }
  return `${size.toFixed(size >= 10 || index === 0 ? 0 : 1)} ${units[index]}`;
}

export function isSafeExternalUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function formatRelativeTime(isoDate: string | undefined): string {
  if (!isoDate) return '—';
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  const diffMs = Date.now() - parsed.getTime();
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
