import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Play,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type {
  ChannelConfig,
  GitHubSettings,
  WorkflowArtifact,
  WorkflowRun,
} from '../types';
import {
  downloadWorkflowArtifactZip,
  fetchLatestWorkflowRun,
  triggerWorkflowDispatch,
} from '../services/github';
import {
  formatBytes,
  formatRelativeTime,
  formatRunStatusLabel,
  getVoiceById,
  isSafeExternalUrl,
  parseGitHubRepo,
  validateDispatchInputs,
} from '../utils/config';

interface OverviewTabProps {
  config: ChannelConfig;
  githubSettings: GitHubSettings;
  onUpdateGitHubSettings: (next: GitHubSettings) => void;
  onClearGitHubToken: () => void;
  onNavigateTab: (tab: 'studio' | 'config' | 'history') => void;
  historyCount: number;
}

export function OverviewTab({
  config,
  githubSettings,
  onUpdateGitHubSettings,
  onClearGitHubToken,
  onNavigateTab,
  historyCount,
}: OverviewTabProps) {
  const [showToken, setShowToken] = useState(false);
  const [isTriggering, setIsTriggering] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [latestRun, setLatestRun] = useState<WorkflowRun | null>(null);
  const [artifacts, setArtifacts] = useState<WorkflowArtifact[]>([]);
  const [hasCheckedRuns, setHasCheckedRuns] = useState(false);

  const voicePreset = getVoiceById(config.voice);
  const parsedRepo = parseGitHubRepo(githubSettings.repoPath);

  const handleRefreshRuns = async (quietOnEmpty = false) => {
    setErrorMessage(null);
    if (!quietOnEmpty) {
      setSuccessMessage(null);
    }

    const repoCheck = parseGitHubRepo(githubSettings.repoPath);
    if (!repoCheck) {
      setErrorMessage('Enter a valid GitHub repository (owner/repo) to check workflow runs.');
      return;
    }

    setIsRefreshing(true);
    try {
      const result = await fetchLatestWorkflowRun({
        owner: repoCheck.owner,
        repo: repoCheck.repo,
        workflowFile: config.workflowFile || 'daily_short.yml',
        token: githubSettings.token || undefined,
      });
      setLatestRun(result.run);
      setArtifacts(result.artifacts);
      setHasCheckedRuns(true);
      if (!result.run && !quietOnEmpty) {
        setSuccessMessage('Connected to repository. No workflow runs recorded yet.');
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to fetch GitHub Actions status.');
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleTriggerPipeline = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const validation = validateDispatchInputs(githubSettings.repoPath, githubSettings.token);
    if (!validation.ok || !validation.parsedRepo || !validation.token) {
      setErrorMessage(validation.error ?? 'Please provide a valid repository and GitHub token.');
      return;
    }

    setIsTriggering(true);
    try {
      await triggerWorkflowDispatch({
        owner: validation.parsedRepo.owner,
        repo: validation.parsedRepo.repo,
        workflowFile: config.workflowFile || 'daily_short.yml',
        ref: config.branch || 'main',
        token: validation.token,
        dryRun: config.dryRun,
        niche: config.niche,
        voice: config.voice,
        language: config.language,
      });

      setSuccessMessage(
        `Workflow dispatched to ${validation.parsedRepo.normalized} (${config.dryRun ? 'Dry-Run preview mode' : 'Live publish mode'}). Run status updates in a few seconds.`
      );

      window.setTimeout(() => {
        void handleRefreshRuns(true);
      }, 2500);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to dispatch GitHub workflow.');
    } finally {
      setIsTriggering(false);
    }
  };

  const handleArtifactDownload = async (artifact: WorkflowArtifact) => {
    setErrorMessage(null);
    if (!githubSettings.token.trim()) {
      setErrorMessage('Enter your GitHub Personal Access Token to download artifacts directly from this dashboard.');
      return;
    }
    setDownloadingId(artifact.id);
    try {
      await downloadWorkflowArtifactZip({
        artifact,
        token: githubSettings.token,
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Artifact download failed.');
    } finally {
      setDownloadingId(null);
    }
  };

  const runBadge = latestRun ? formatRunStatusLabel(latestRun.status, latestRun.conclusion) : null;
  const runToneClasses =
    runBadge?.tone === 'success'
      ? 'text-[#4ADE80]'
      : runBadge?.tone === 'danger'
        ? 'text-[#F87171]'
        : runBadge?.tone === 'warning'
          ? 'text-[#FBBF24]'
          : runBadge?.tone === 'active'
            ? 'text-[#E86A33]'
            : 'text-[#A6B0C2]';

  const mp4Artifact =
    artifacts.find((item) => /short|video|mp4|reel|preview/i.test(item.name)) ?? artifacts[0] ?? null;

  const githubArtifactWebUrl =
    parsedRepo && latestRun && mp4Artifact
      ? `https://github.com/${parsedRepo.owner}/${parsedRepo.repo}/actions/runs/${latestRun.id}/artifacts/${mp4Artifact.id}`
      : latestRun?.html_url ?? null;

  return (
    <div className="space-y-6">
      <section aria-label="Channel summary" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-lg border border-[#232936] bg-[#12161D] p-4 flex flex-col justify-between gap-1.5">
          <div className="text-xs font-medium text-[#8B96A8]">Active niche</div>
          <div className="text-[15px] font-semibold text-[#F1F3F7] leading-snug line-clamp-2">
            {config.niche}
          </div>
          <div className="text-xs text-[#6E7A8E]">
            {config.language} · {historyCount} {historyCount === 1 ? 'topic' : 'topics'} logged
          </div>
        </div>

        <div className="rounded-lg border border-[#232936] bg-[#12161D] p-4 flex flex-col justify-between gap-1.5">
          <div className="text-xs font-medium text-[#8B96A8]">TTS voice</div>
          <div className="text-[15px] font-semibold text-[#F1F3F7] font-mono tracking-tight truncate">
            {config.voice}
          </div>
          <div className="text-xs text-[#6E7A8E]">{voicePreset.label}</div>
        </div>

        <div className="rounded-lg border border-[#232936] bg-[#12161D] p-4 flex flex-col justify-between gap-1.5">
          <div className="text-xs font-medium text-[#8B96A8]">Daily schedule</div>
          <div className="text-[15px] font-semibold text-[#F1F3F7] tabular-nums">6:00 PM IST</div>
          <div className="text-xs text-[#6E7A8E] font-mono tabular-nums">
            cron {config.scheduleCron}
          </div>
        </div>

        <div className="rounded-lg border border-[#232936] bg-[#12161D] p-4 flex flex-col justify-between gap-1.5">
          <div className="text-xs font-medium text-[#8B96A8]">Run mode</div>
          <div
            className={`text-[15px] font-semibold ${
              config.dryRun ? 'text-[#FBBF24]' : 'text-[#4ADE80]'
            }`}
          >
            {config.dryRun ? 'Dry-Run (Preview only)' : 'Live Publish'}
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('config')}
            className="text-left text-xs text-[#9AA5B8] hover:text-[#F1F3F7] transition-colors w-fit"
          >
            Change in Channel Config
          </button>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 rounded-lg border border-[#232936] bg-[#12161D] p-6">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
            <div>
              <h2 className="text-lg font-semibold text-[#F1F3F7]">Manual Pipeline Trigger</h2>
              <p className="text-sm text-[#8B96A8] mt-1 max-w-xl">
                Dispatch <span className="font-mono text-[#CBD2DF]">daily_short.yml</span> on GitHub Actions to render a vertical 1080×1920 Short on demand.
              </p>
            </div>
          </div>

          <form onSubmit={handleTriggerPipeline} className="space-y-5" noValidate>
            <div>
              <label htmlFor="github-repo-input" className="block text-sm font-medium text-[#CBD2DF] mb-1.5">
                GitHub repository
              </label>
              <input
                id="github-repo-input"
                type="text"
                value={githubSettings.repoPath}
                onChange={(e) =>
                  onUpdateGitHubSettings({ ...githubSettings, repoPath: e.target.value })
                }
                placeholder="owner/autoreel-ai"
                autoComplete="off"
                className="w-full h-11 rounded-md border border-[#2B3342] bg-[#0B0D11] px-3.5 text-sm text-[#F1F3F7] placeholder:text-[#5B6577] font-mono focus:border-[#E86A33] transition-colors"
              />
              <p className="text-xs text-[#6E7A8E] mt-1.5">
                Accepts <span className="font-mono">owner/repo</span> or a full GitHub repository URL.
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label htmlFor="github-pat-input" className="block text-sm font-medium text-[#CBD2DF]">
                  GitHub Personal Access Token
                </label>
                {githubSettings.token ? (
                  <button
                    type="button"
                    onClick={onClearGitHubToken}
                    className="inline-flex items-center gap-1.5 text-xs text-[#8B96A8] hover:text-[#F87171] transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Clear saved token
                  </button>
                ) : null}
              </div>
              <div className="relative">
                <input
                  id="github-pat-input"
                  type={showToken ? 'text' : 'password'}
                  value={githubSettings.token}
                  onChange={(e) =>
                    onUpdateGitHubSettings({ ...githubSettings, token: e.target.value })
                  }
                  placeholder="github_pat_..."
                  autoComplete="off"
                  className="w-full h-11 rounded-md border border-[#2B3342] bg-[#0B0D11] pl-3.5 pr-11 text-sm text-[#F1F3F7] placeholder:text-[#5B6577] font-mono focus:border-[#E86A33] transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowToken((prev) => !prev)}
                  aria-label={showToken ? 'Hide GitHub token' : 'Show GitHub token'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded flex items-center justify-center text-[#8B96A8] hover:text-[#F1F3F7] transition-colors"
                >
                  {showToken ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              <p className="text-xs text-[#6E7A8E] mt-1.5">
                Stored only in this browser&apos;s <span className="font-mono">localStorage</span> and sent directly to <span className="font-mono">api.github.com</span>. Never hardcoded or sent to our server.
              </p>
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

            {successMessage ? (
              <div
                role="status"
                className="flex items-start gap-2.5 rounded-md border border-[#214D34] bg-[#0F1F16] px-3.5 py-3 text-sm text-[#86EFAC]"
              >
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                <span>{successMessage}</span>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="submit"
                disabled={isTriggering}
                className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-md bg-[#E86A33] hover:bg-[#D85C26] disabled:opacity-60 text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isTriggering ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Play className="w-4 h-4" aria-hidden="true" />
                )}
                {isTriggering ? 'Dispatching...' : 'Trigger Pipeline Now'}
              </button>

              <button
                type="button"
                onClick={() => void handleRefreshRuns(false)}
                disabled={isRefreshing}
                className="inline-flex items-center justify-center gap-2 h-11 px-4 rounded-md border border-[#2B3342] bg-[#181D27] hover:bg-[#202633] disabled:opacity-60 text-sm font-medium text-[#E5E9F0] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw
                  className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                {isRefreshing ? 'Checking...' : 'Check Latest Run'}
              </button>
            </div>
          </form>
        </section>

        <section className="lg:col-span-5 rounded-lg border border-[#232936] bg-[#12161D] p-6">
          <div className="flex items-center justify-between gap-3 mb-5">
            <h2 className="text-lg font-semibold text-[#F1F3F7]">Latest GitHub Actions Run</h2>
            {latestRun && runBadge ? (
              <span className={`text-sm font-semibold ${runToneClasses}`}>{runBadge.label}</span>
            ) : null}
          </div>

          {!latestRun ? (
            <div className="rounded-md border border-dashed border-[#2B3342] bg-[#0B0D11]/60 p-6 text-center space-y-3">
              <p className="text-sm font-medium text-[#CBD2DF]">
                {hasCheckedRuns ? 'No workflow runs yet' : 'No run loaded yet'}
              </p>
              <p className="text-xs text-[#6E7A8E] leading-relaxed max-w-xs mx-auto">
                {hasCheckedRuns
                  ? 'Trigger the pipeline on the left or wait for the 6:00 PM IST schedule to produce your first preview MP4 artifact.'
                  : 'Enter your synced GitHub repository and click Check Latest Run to inspect status and preview MP4 artifacts.'}
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              <dl className="divide-y divide-[#1E2430] text-sm">
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-[#8B96A8]">Run number</dt>
                  <dd className="font-mono text-[#F1F3F7] tabular-nums">
                    #{latestRun.run_number ?? latestRun.id}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-[#8B96A8]">Trigger</dt>
                  <dd className="text-[#F1F3F7]">{latestRun.event.replace(/_/g, ' ')}</dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-[#8B96A8]">Branch</dt>
                  <dd className="font-mono text-[#F1F3F7]">{latestRun.head_branch || config.branch}</dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-[#8B96A8]">Updated</dt>
                  <dd className="text-[#F1F3F7] tabular-nums">
                    {formatRelativeTime(latestRun.updated_at)}
                  </dd>
                </div>
              </dl>

              <div className="pt-1 space-y-3">
                <div className="text-xs font-medium text-[#8B96A8]">Preview MP4 artifact</div>

                {mp4Artifact ? (
                  <div className="rounded-md border border-[#232936] bg-[#0B0D11] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-sm font-medium text-[#F1F3F7] font-mono truncate">
                        {mp4Artifact.name}
                      </div>
                      <span className="text-xs text-[#8B96A8] tabular-nums shrink-0">
                        {formatBytes(mp4Artifact.size_in_bytes)}
                      </span>
                    </div>

                    {mp4Artifact.expired ? (
                      <p className="text-xs text-[#FBBF24]">
                        This artifact has expired on GitHub. Trigger a new run to generate a fresh preview MP4.
                      </p>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => void handleArtifactDownload(mp4Artifact)}
                          disabled={downloadingId === mp4Artifact.id}
                          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-md bg-[#1D2431] hover:bg-[#273041] text-xs font-medium text-[#F1F3F7] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {downloadingId === mp4Artifact.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          Download ZIP
                        </button>

                        {isSafeExternalUrl(githubArtifactWebUrl) ? (
                          <a
                            href={githubArtifactWebUrl ?? '#'}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md text-xs font-medium text-[#CBD2DF] hover:text-white transition-colors whitespace-nowrap shrink-0"
                          >
                            Open on GitHub
                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          </a>
                        ) : null}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-[#6E7A8E]">
                    No artifact uploaded for this run yet. Artifacts appear once the render step completes.
                  </p>
                )}

                {isSafeExternalUrl(latestRun.html_url) ? (
                  <a
                    href={latestRun.html_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#E86A33] hover:text-[#F48A5A] transition-colors"
                  >
                    View full workflow logs on GitHub
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                ) : null}
              </div>
            </div>
          )}
        </section>
      </div>

      <section aria-label="Automation pipeline architecture" className="border-t border-[#1E2430] pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h3 className="text-sm font-semibold text-[#CBD2DF]">Zero-Cost Pipeline Architecture</h3>
          <span className="text-xs text-[#6E7A8E]">automation/main.py · .github/workflows/daily_short.yml</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-sm">
          <div>
            <div className="font-semibold text-[#F1F3F7] mb-1">01. Script &amp; Deduplication</div>
            <p className="text-[#8B96A8] leading-relaxed">
              Reads <span className="font-mono text-[#CBD2DF]">automation/history.json</span>, prompts Gemini (<span className="font-mono text-[#CBD2DF]">gemini-3.5-flash-lite</span>) for 5 structured scenes, and avoids repeating past topics.
            </p>
          </div>
          <div>
            <div className="font-semibold text-[#F1F3F7] mb-1">02. Visuals, Voice &amp; FFmpeg</div>
            <p className="text-[#8B96A8] leading-relaxed">
              Generates 9:16 frames with Cloudflare Flux Schnell, narrates via Edge TTS, adds alternating zoompan motion, and burns bold 3-word uppercase captions.
            </p>
          </div>
          <div>
            <div className="font-semibold text-[#F1F3F7] mb-1">03. Preview or Publish</div>
            <p className="text-[#8B96A8] leading-relaxed">
              Uploads <span className="font-mono text-[#CBD2DF]">build/final_short.mp4</span> as an artifact. When Dry-Run is off, posts to YouTube Shorts, Instagram Reels, and Facebook Reels.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
