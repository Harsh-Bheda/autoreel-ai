import type { WorkflowArtifact, WorkflowRun } from '../types';

const GITHUB_API_BASE = 'https://api.github.com';

function buildHeaders(token?: string): HeadersInit {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token?.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }
  return headers;
}

async function parseGitHubError(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { message?: string };
    if (data?.message) {
      if (response.status === 401) return 'GitHub rejected the token (401). Verify your PAT has not expired.';
      if (response.status === 403) return `GitHub denied access (403): ${data.message}`;
      if (response.status === 404) return 'Repository or workflow file (daily_short.yml) was not found (404). Confirm owner/repo and push the workflow to your default branch.';
      return `GitHub API error (${response.status}): ${data.message}`;
    }
  } catch {
    // ignore JSON parse failure
  }
  return `GitHub API returned status ${response.status}.`;
}

export async function triggerWorkflowDispatch(params: {
  owner: string;
  repo: string;
  workflowFile: string;
  ref: string;
  token: string;
  dryRun: boolean;
  niche: string;
  voice: string;
  language: string;
}): Promise<void> {
  const { owner, repo, workflowFile, ref, token, dryRun, niche, voice, language } = params;
  const endpoint = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/workflows/${encodeURIComponent(workflowFile)}/dispatches`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      ...buildHeaders(token),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      ref: ref || 'main',
      inputs: {
        dry_run: dryRun ? 'true' : 'false',
        niche,
        voice,
        language,
      },
    }),
  });

  if (!response.ok) {
    throw new Error(await parseGitHubError(response));
  }
}

export async function fetchLatestWorkflowRun(params: {
  owner: string;
  repo: string;
  workflowFile: string;
  token?: string;
}): Promise<{ run: WorkflowRun | null; artifacts: WorkflowArtifact[] }> {
  const { owner, repo, workflowFile, token } = params;
  const runsUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/workflows/${encodeURIComponent(workflowFile)}/runs?per_page=5`;

  const runsResponse = await fetch(runsUrl, {
    method: 'GET',
    headers: buildHeaders(token),
  });

  if (!runsResponse.ok) {
    throw new Error(await parseGitHubError(runsResponse));
  }

  const runsData = (await runsResponse.json()) as { workflow_runs?: WorkflowRun[] };
  const latestRun = runsData.workflow_runs?.[0] ?? null;

  if (!latestRun) {
    return { run: null, artifacts: [] };
  }

  const artifactsUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs/${latestRun.id}/artifacts`;
  const artifactsResponse = await fetch(artifactsUrl, {
    method: 'GET',
    headers: buildHeaders(token),
  });

  if (!artifactsResponse.ok) {
    return { run: latestRun, artifacts: [] };
  }

  const artifactsData = (await artifactsResponse.json()) as { artifacts?: WorkflowArtifact[] };
  return {
    run: latestRun,
    artifacts: artifactsData.artifacts ?? [],
  };
}

export async function downloadWorkflowArtifactZip(params: {
  artifact: WorkflowArtifact;
  token: string;
}): Promise<void> {
  const response = await fetch(params.artifact.archive_download_url, {
    method: 'GET',
    headers: buildHeaders(params.token),
  });

  if (!response.ok) {
    throw new Error(await parseGitHubError(response));
  }

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = `${params.artifact.name || 'final_short'}.zip`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
