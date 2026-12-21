import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(ROOT, 'profile', 'config.json');
const DATA_DIR = path.join(ROOT, 'profile', 'data');
const OUT_PATH = path.join(DATA_DIR, 'github.json');

const QUERY = `
query ($login: String!) {
  user(login: $login) {
    login
    name
    followers {
      totalCount
    }
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false, orderBy: { field: UPDATED_AT, direction: DESC }) {
      totalCount
      nodes {
        name
        stargazerCount
        forkCount
        isPrivate
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges {
            size
            node {
              name
              color
            }
          }
        }
      }
    }
    pullRequests {
      totalCount
    }
    issues {
      totalCount
    }
    contributionsCollection {
      totalCommitContributions
      restrictedContributionsCount
      totalPullRequestContributions
      totalIssueContributions
      totalRepositoryContributions
      contributionCalendar {
        totalContributions
        weeks {
          contributionDays {
            date
            contributionCount
            contributionLevel
          }
        }
      }
    }
  }
}
`;

function computeStreaks(days) {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  let longest = { length: 0, start: null, end: null };
  let runLen = 0;
  let runStart = null;

  for (const day of sorted) {
    if (day.contributionCount > 0) {
      if (runLen === 0) runStart = day.date;
      runLen += 1;
      if (runLen > longest.length) {
        longest = { length: runLen, start: runStart, end: day.date };
      }
    } else {
      runLen = 0;
      runStart = null;
    }
  }

  // Current streak: walk backward from the latest day; allow today to be 0 if yesterday was active.
  let current = { length: 0, start: null, end: null };
  if (sorted.length > 0) {
    let idx = sorted.length - 1;
    if (sorted[idx].contributionCount === 0 && idx > 0 && sorted[idx - 1].contributionCount > 0) {
      idx -= 1;
    }
    if (sorted[idx].contributionCount > 0) {
      const end = sorted[idx].date;
      let start = end;
      let len = 0;
      while (idx >= 0 && sorted[idx].contributionCount > 0) {
        start = sorted[idx].date;
        len += 1;
        idx -= 1;
      }
      current = { length: len, start, end };
    }
  }

  return { current, longest };
}

async function main() {
  const token = process.env.GITHUB_TOKEN?.trim();
  if (!token) {
    console.log('No GITHUB_TOKEN found; skipping GitHub API fetch and keeping existing/sample data.');
    process.exit(0);
  }

  const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));
  const username = config.username;

  console.log(`Fetching GitHub profile data for ${username}...`);
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': `${username}-profile-cards`,
    },
    body: JSON.stringify({
      query: QUERY,
      variables: { login: username },
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`GitHub GraphQL API returned ${res.status}: ${text}`);
  }

  const payload = await res.json();
  if (payload.errors?.length) {
    throw new Error(`GitHub GraphQL API errors: ${JSON.stringify(payload.errors)}`);
  }

  const user = payload.data?.user;
  if (!user) {
    throw new Error(`GitHub user "${username}" not found.`);
  }

  const calendar = user.contributionsCollection.contributionCalendar;
  const days = calendar.weeks.flatMap((w) => w.contributionDays);
  const streaks = computeStreaks(days);

  const repoNodes = (user.repositories.nodes ?? []).filter((r) => r && !r.isPrivate);
  let stars = 0;
  const languageSizes = new Map();
  const languageColors = new Map();

  for (const repo of repoNodes) {
    stars += repo.stargazerCount ?? 0;
    for (const edge of repo.languages?.edges ?? []) {
      const name = edge.node?.name;
      if (!name) continue;
      languageSizes.set(name, (languageSizes.get(name) ?? 0) + (edge.size ?? 0));
      if (edge.node?.color) languageColors.set(name, edge.node.color);
    }
  }

  const languages = [...languageSizes.entries()]
    .map(([name, size]) => ({
      name,
      size,
      color: languageColors.get(name) ?? null,
    }))
    .sort((a, b) => b.size - a.size);

  const cc = user.contributionsCollection;
  const data = {
    source: 'github',
    fetchedAt: new Date().toISOString(),
    username: user.login,
    stats: {
      commits: (cc.totalCommitContributions ?? 0) + (cc.restrictedContributionsCount ?? 0),
      prs: Math.max(user.pullRequests?.totalCount ?? 0, cc.totalPullRequestContributions ?? 0),
      issues: Math.max(user.issues?.totalCount ?? 0, cc.totalIssueContributions ?? 0),
      stars,
      repos: user.repositories.totalCount ?? repoNodes.length,
      followers: user.followers?.totalCount ?? 0,
    },
    languages,
    contributions: {
      total: calendar.totalContributions ?? 0,
      weeks: calendar.weeks,
      streaks,
    },
  };

  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(OUT_PATH, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  console.log(`Saved GitHub data to ${path.relative(ROOT, OUT_PATH)}.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
