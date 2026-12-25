export type TabId = 'overview' | 'studio' | 'config' | 'history';

export type LanguageCode = 'English' | 'Hindi' | 'Gujarati';

export interface VoicePreset {
  id: string;
  label: string;
  language: LanguageCode;
  locale: string;
  description: string;
}

export interface ChannelConfig {
  niche: string;
  language: LanguageCode;
  voice: string;
  dryRun: boolean;
  scheduleCron: string;
  scheduleDisplay: string;
  branch: string;
  workflowFile: string;
}

export interface GitHubSettings {
  repoPath: string;
  token: string;
}

export interface WorkflowRun {
  id: number;
  name?: string;
  run_number?: number;
  status: string;
  conclusion: string | null;
  event: string;
  html_url: string;
  created_at: string;
  updated_at: string;
  head_branch?: string;
}

export interface WorkflowArtifact {
  id: number;
  name: string;
  size_in_bytes: number;
  expired: boolean;
  archive_download_url: string;
  expires_at?: string;
}

export interface ScriptScene {
  sceneNumber: number;
  role: string;
  durationSeconds: number;
  narration: string;
  imagePrompt: string;
}

export interface GeneratedScript {
  topic: string;
  youtubeTitle: string;
  caption: string;
  hashtags: string[];
  estimatedDurationSeconds: number;
  hook: string;
  scenes: ScriptScene[];
}

export interface TopicHistoryEntry {
  id: string;
  topic: string;
  title?: string;
  date?: string;
  language?: string;
  voice?: string;
  niche?: string;
}
