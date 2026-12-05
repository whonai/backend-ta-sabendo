const DEFAULT_REPO = 'whonai/backend-ta-sabendo';
const DEFAULT_WORKFLOW_FILE = 'scrape-sympla.yml';
const DEFAULT_REF = 'main';

export type DispatchSymplaGithubParams = {
  citySlug: string;
  maxEvents?: number;
};

export type DispatchSymplaGithubResult = {
  mode: 'github_dispatch';
  repository: string;
  workflowFile: string;
  ref: string;
  citySlug: string;
  maxEvents: number;
  actionsUrl: string;
};

function resolveRepository(): string {
  return (
    process.env.GITHUB_REPOSITORY?.trim() ||
    process.env.SYMPPLA_GITHUB_REPOSITORY?.trim() ||
    DEFAULT_REPO
  );
}

function parseOwnerRepo(repository: string): { owner: string; repo: string } {
  const [owner, repo] = repository.split('/');
  if (!owner || !repo) {
    throw new Error(`GITHUB_REPOSITORY inválido: "${repository}" (esperado owner/repo)`);
  }
  return { owner, repo };
}

export async function dispatchSymplaGithubWorkflow(
  params: DispatchSymplaGithubParams
): Promise<DispatchSymplaGithubResult> {
  const token =
    process.env.GITHUB_DISPATCH_TOKEN?.trim() || process.env.GITHUB_TOKEN?.trim() || '';
  if (!token) {
    throw new Error(
      'GITHUB_DISPATCH_TOKEN não configurado no servidor — não é possível disparar o GitHub Actions.'
    );
  }

  const repository = resolveRepository();
  const { owner, repo } = parseOwnerRepo(repository);
  const workflowFile =
    process.env.GITHUB_DISPATCH_WORKFLOW?.trim() || DEFAULT_WORKFLOW_FILE;
  const ref = process.env.GITHUB_DISPATCH_REF?.trim() || DEFAULT_REF;
  const maxEvents = Math.min(500, Math.max(1, params.maxEvents ?? 200));

  const url = `https://api.github.com/repos/${owner}/${repo}/actions/workflows/${workflowFile}/dispatches`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      ref,
      inputs: {
        city: params.citySlug,
        max_events: String(maxEvents),
      },
    }),
  });

  if (response.status === 204) {
    return {
      mode: 'github_dispatch',
      repository,
      workflowFile,
      ref,
      citySlug: params.citySlug,
      maxEvents,
      actionsUrl: `https://github.com/${owner}/${repo}/actions/workflows/${workflowFile}`,
    };
  }

  const bodyText = await response.text();
  throw new Error(
    `GitHub workflow_dispatch falhou (${response.status}): ${bodyText.slice(0, 400) || response.statusText}`
  );
}