import { useState } from 'react';
import { Check, Copy, RotateCcw } from 'lucide-react';
import type { ChannelConfig } from '../types';
import {
  DEFAULT_CHANNEL_CONFIG,
  VOICE_PRESETS,
  generateWorkflowConfigSnippet,
} from '../utils/config';

interface ChannelConfigTabProps {
  config: ChannelConfig;
  onChangeConfig: (next: ChannelConfig) => void;
}

const REQUIRED_SECRETS = [
  { name: 'GEMINI_API_KEY', purpose: '5-scene JSON script generation' },
  { name: 'CF_ACCOUNT_ID', purpose: 'Cloudflare Workers AI account ID' },
  { name: 'CF_API_TOKEN', purpose: 'Flux Schnell 9:16 image generation' },
  { name: 'SUPABASE_URL', purpose: 'Temporary public MP4 host URL' },
  { name: 'SUPABASE_SERVICE_KEY', purpose: 'Temp upload & delete service key' },
  { name: 'SUPABASE_BUCKET', purpose: 'Public bucket name for Meta Reels' },
  { name: 'YOUTUBE_CLIENT_ID', purpose: 'YouTube Data API v3 OAuth client' },
  { name: 'YOUTUBE_CLIENT_SECRET', purpose: 'YouTube Data API v3 OAuth secret' },
  { name: 'YOUTUBE_REFRESH_TOKEN', purpose: 'Unattended YouTube upload token' },
  { name: 'IG_USER_ID', purpose: 'Instagram professional account ID' },
  { name: 'META_ACCESS_TOKEN', purpose: 'Instagram Graph API v21.0 token' },
  { name: 'FB_PAGE_ID', purpose: 'Facebook Page ID for Reels' },
  { name: 'FB_PAGE_ACCESS_TOKEN', purpose: 'Facebook Page Graph API token' },
];

export function ChannelConfigTab({ config, onChangeConfig }: ChannelConfigTabProps) {
  const [copied, setCopied] = useState(false);

  const yamlSnippet = generateWorkflowConfigSnippet(config);

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(yamlSnippet);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard blocked
    }
  };

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-6 rounded-lg border border-[#232936] bg-[#12161D] p-6 space-y-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-[#F1F3F7]">Channel Configuration</h2>
              <p className="text-sm text-[#8B96A8] mt-1">
                Changes save automatically in your browser and update the workflow YAML snippet on the right.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onChangeConfig(DEFAULT_CHANNEL_CONFIG)}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded text-xs font-medium text-[#8B96A8] hover:text-[#F1F3F7] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Reset
            </button>
          </div>

          <div>
            <label htmlFor="config-niche-input" className="block text-sm font-medium text-[#CBD2DF] mb-1.5">
              Channel niche
            </label>
            <input
              id="config-niche-input"
              type="text"
              value={config.niche}
              onChange={(e) => onChangeConfig({ ...config, niche: e.target.value })}
              className="w-full h-11 rounded-md border border-[#2B3342] bg-[#0B0D11] px-3.5 text-sm text-[#F1F3F7] focus:border-[#E86A33] transition-colors"
            />
          </div>

          <fieldset className="space-y-2.5">
            <legend className="text-sm font-medium text-[#CBD2DF] mb-1">
              Language &amp; Edge TTS voice preset
            </legend>
            {VOICE_PRESETS.map((preset) => {
              const selected = config.voice === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() =>
                    onChangeConfig({
                      ...config,
                      language: preset.language,
                      voice: preset.id,
                    })
                  }
                  aria-pressed={selected}
                  className={`w-full text-left rounded-md border p-3.5 transition-colors cursor-pointer ${
                    selected
                      ? 'border-[#E86A33] bg-[#E86A33]/10'
                      : 'border-[#232936] bg-[#0B0D11] hover:border-[#3A4356]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#F1F3F7]">{preset.label}</span>
                    <span className="text-xs font-mono text-[#A6B0C2]">{preset.id}</span>
                  </div>
                  <p className="text-xs text-[#8B96A8] mt-1">{preset.description}</p>
                </button>
              );
            })}
          </fieldset>

          <div className="border-t border-[#1E2430] pt-5 flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-[#F1F3F7]">DRY_RUN safety toggle</div>
              <p className="text-xs text-[#8B96A8] mt-0.5 max-w-sm">
                {config.dryRun
                  ? 'Enabled — renders build/final_short.mp4 artifact only without publishing.'
                  : 'Disabled — uploads live to YouTube Shorts, Instagram Reels, and Facebook Reels.'}
              </p>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <span
                className={`text-xs font-mono font-medium ${
                  config.dryRun ? 'text-[#FBBF24]' : 'text-[#4ADE80]'
                }`}
              >
                {config.dryRun ? 'ON' : 'OFF'}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={config.dryRun}
                aria-label="Toggle DRY_RUN preview mode"
                onClick={() => onChangeConfig({ ...config, dryRun: !config.dryRun })}
                className={`relative inline-flex h-7 w-12 shrink-0 rounded-full cursor-pointer ${
                  config.dryRun ? 'bg-[#D97706]' : 'bg-[#2B3342]'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white transform mt-1 ${
                    config.dryRun ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-[#1E2430] pt-5">
            <div>
              <label htmlFor="config-branch-input" className="block text-xs font-medium text-[#8B96A8] mb-1.5">
                Workflow branch
              </label>
              <input
                id="config-branch-input"
                type="text"
                value={config.branch}
                onChange={(e) => onChangeConfig({ ...config, branch: e.target.value })}
                className="w-full h-10 rounded-md border border-[#2B3342] bg-[#0B0D11] px-3 text-sm font-mono text-[#F1F3F7] focus:border-[#E86A33]"
              />
            </div>
            <div>
              <label htmlFor="config-workflow-input" className="block text-xs font-medium text-[#8B96A8] mb-1.5">
                Workflow filename
              </label>
              <input
                id="config-workflow-input"
                type="text"
                value={config.workflowFile}
                onChange={(e) => onChangeConfig({ ...config, workflowFile: e.target.value })}
                className="w-full h-10 rounded-md border border-[#2B3342] bg-[#0B0D11] px-3 text-sm font-mono text-[#F1F3F7] focus:border-[#E86A33]"
              />
            </div>
          </div>
        </section>

        <section className="lg:col-span-6 rounded-lg border border-[#232936] bg-[#12161D] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-[#F1F3F7]">Workflow Config Snippet</h2>
              <p className="text-xs text-[#8B96A8] mt-0.5 font-mono">
                .github/workflows/daily_short.yml
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopySnippet()}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-md bg-[#E86A33] hover:bg-[#D85C26] text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {copied ? 'Copied YAML' : 'Copy YAML'}
            </button>
          </div>

          <pre className="rounded-md border border-[#232936] bg-[#0B0D11] p-4 overflow-x-auto text-xs leading-relaxed font-mono text-[#DCE2EC]">
            <code>{yamlSnippet}</code>
          </pre>

          <p className="text-xs text-[#6E7A8E] leading-relaxed">
            GitHub cron <span className="font-mono text-[#A6B0C2]">30 12 * * *</span> runs at 12:30 PM UTC (6:00 PM IST). Currently set to <span className="font-mono text-[#A6B0C2]">DRY_RUN: &quot;{config.dryRun ? 'true' : 'false'}&quot;</span>{config.dryRun ? ' so runs render a preview MP4 without publishing.' : ' so runs publish live across YouTube, Instagram, and Facebook.'}
          </p>
        </section>
      </div>

      <section className="rounded-lg border border-[#232936] bg-[#12161D] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#1E2430]">
          <h3 className="text-base font-semibold text-[#F1F3F7]">Required GitHub Repository Secrets</h3>
          <p className="text-xs text-[#8B96A8] mt-0.5">
            Add these under Settings → Secrets and variables → Actions before running the workflow. Never commit values into source files.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-[#1E2430] text-xs text-[#8B96A8]">
                <th className="py-2.5 px-6 font-medium">Secret name</th>
                <th className="py-2.5 px-6 font-medium">Purpose</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E2430]">
              {REQUIRED_SECRETS.map((secret) => (
                <tr key={secret.name} className="hover:bg-[#171C26] transition-colors">
                  <td className="py-2.5 px-6 font-mono text-xs text-[#F1F3F7] whitespace-nowrap">
                    {secret.name}
                  </td>
                  <td className="py-2.5 px-6 text-xs text-[#A6B0C2]">{secret.purpose}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
