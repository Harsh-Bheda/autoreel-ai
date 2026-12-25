import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CHANNEL_CONFIG,
  findDuplicateTopics,
  formatBytes,
  formatRunStatusLabel,
  generateWorkflowConfigSnippet,
  getVoiceForLanguage,
  isSafeExternalUrl,
  normalizeTopic,
  parseGitHubRepo,
  validateDispatchInputs,
} from './config';

test('parseGitHubRepo accepts owner/repo and GitHub URLs', () => {
  assert.deepEqual(parseGitHubRepo('harshbheda/autoreel-ai'), {
    owner: 'harshbheda',
    repo: 'autoreel-ai',
    normalized: 'harshbheda/autoreel-ai',
  });
  assert.deepEqual(parseGitHubRepo('https://github.com/harshbheda/autoreel-ai.git'), {
    owner: 'harshbheda',
    repo: 'autoreel-ai',
    normalized: 'harshbheda/autoreel-ai',
  });
  assert.equal(parseGitHubRepo('invalid'), null);
  assert.equal(parseGitHubRepo('owner/../secret'), null);
  assert.equal(parseGitHubRepo(''), null);
});

test('validateDispatchInputs enforces valid repo and token', () => {
  assert.equal(validateDispatchInputs('', 'ghp_123456789012345678').ok, false);
  assert.equal(validateDispatchInputs('user/repo', '').ok, false);
  assert.equal(validateDispatchInputs('user/repo', 'short token').ok, false);
  const okResult = validateDispatchInputs('user/repo', 'github_pat_1234567890abcdef');
  assert.equal(okResult.ok, true);
  assert.equal(okResult.parsedRepo?.owner, 'user');
  assert.equal(okResult.parsedRepo?.repo, 'repo');
});

test('normalizeTopic and findDuplicateTopics catch exact and close repeats', () => {
  assert.equal(normalizeTopic('Why Your Brain Lies to You!'), 'why your brain lies to you');

  const history = [
    { id: '1', topic: 'Why your brain deletes memories while you sleep' },
    { id: '2', topic: 'The spotlight effect in social psychology' },
  ];

  assert.equal(findDuplicateTopics('Why your brain deletes memories while you sleep!', history).length, 1);
  assert.equal(findDuplicateTopics('spotlight effect social psychology explained', history).length, 1);
  assert.equal(findDuplicateTopics('How deep sea squid glow in pitch darkness', history).length, 0);
});

test('generateWorkflowConfigSnippet includes escaped YAML env values', () => {
  const snippet = generateWorkflowConfigSnippet({
    ...DEFAULT_CHANNEL_CONFIG,
    niche: 'AI "Tools" & Automation',
    language: 'Hindi',
    voice: 'hi-IN-MadhurNeural',
    dryRun: false,
  });

  assert.match(snippet, /cron: "30 12 \* \* \*"/);
  assert.match(snippet, /CHANNEL_NICHE: "AI \\"Tools\\" & Automation"/);
  assert.match(snippet, /VIDEO_LANGUAGE: "Hindi"/);
  assert.match(snippet, /TTS_VOICE: "hi-IN-MadhurNeural"/);
  assert.match(snippet, /default: "false"/);
});

test('voice preset helper maps languages correctly', () => {
  assert.equal(getVoiceForLanguage('English').id, 'en-US-AndrewNeural');
  assert.equal(getVoiceForLanguage('Hindi').id, 'hi-IN-MadhurNeural');
  assert.equal(getVoiceForLanguage('Gujarati').id, 'gu-IN-NiranjanNeural');
});

test('formatRunStatusLabel, formatBytes, and isSafeExternalUrl handle edge cases', () => {
  assert.deepEqual(formatRunStatusLabel('completed', 'success'), { label: 'Succeeded', tone: 'success' });
  assert.deepEqual(formatRunStatusLabel('completed', 'failure'), { label: 'Failed', tone: 'danger' });
  assert.deepEqual(formatRunStatusLabel('in_progress', null), { label: 'Running', tone: 'active' });
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1024 * 1024 * 4.25), '4.3 MB');
  assert.equal(isSafeExternalUrl('https://github.com/user/repo/actions'), true);
  assert.equal(isSafeExternalUrl('javascript:alert(1)'), false);
  assert.equal(isSafeExternalUrl('data:text/html,hi'), false);
});
