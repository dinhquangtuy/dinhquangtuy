import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(__dirname, 'config.json');
const OUT_DIR = path.join(__dirname, 'data');
const OUT_PATH = path.join(OUT_DIR, 'github.json');

const GRAPHQL_ENDPOINT = 'https://api.github.com/graphql';

const PROFILE_QUERY = `
query ProfileData($login: String!, $repoCursor: String) {
  user(login: $login) {
    login
    followers {
      totalCount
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
      contributionCalendar {
        totalContributions
        weeks {
          contributionDays {
            date
            contributionCount
            weekday
            contributionLevel
          }
        }
      }
    }
    repositories(
      ownerAffiliations: OWNER
      isFork: false
      privacy: PUBLIC
      first: 100
      after: $repoCursor
      orderBy: { field: UPDATED_AT, direction: DESC }
    ) {
      totalCount
      pageInfo {
        hasNextPage
        endCursor
      }
      nodes {
        name
        stargazerCount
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
  }
}
`;

const LEVEL_MAP = {
  NONE: 0,
  FIRST_QUARTILE: 1,
  SECOND_QUARTILE: 2,
  THIRD_QUARTILE: 3,
  FOURTH_QUARTILE: 4
};

async function graphqlRequest(token, query, variables) {
  const response = await fetch(GRAPHQL_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'profile-cards-fetcher'
    },
    body: JSON.stringify({ query, variables })
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`GitHub GraphQL HTTP ${response.status}: ${text.slice(0, 300)}`);
  }

  const payload = await response.json();
  if (payload.errors?.length) {
    throw new Error(`GitHub GraphQL errors: ${JSON.stringify(payload.errors)}`);
  }

  return payload.data;
}

function computeStreaks(days) {
  if (!days.length) {
    return {
      current: { count: 0, start: null, end: null },
      longest: { count: 0, start: null, end: null, dates: [] }
    };
  }

  let longestCount = 0;
  let longestStartIdx = -1;
  let longestEndIdx = -1;

  let runCount = 0;
  let runStartIdx = 0;

  for (let i = 0; i < days.length; i++) {
    if (days[i].count > 0) {
      if (runCount === 0) runStartIdx = i;
      runCount++;
      if (runCount >= longestCount) {
        longestCount = runCount;
        longestStartIdx = runStartIdx;
        longestEndIdx = i;
      }
    } else {
      runCount = 0;
    }
  }

  const longestDates =
    longestCount > 0
      ? days.slice(longestStartIdx, longestEndIdx + 1).map((d) => d.date)
      : [];

  // Current streak: count backwards from today (or yesterday if today has 0 so far)
  let endIdx = days.length - 1;
  if (days[endIdx].count === 0 && endIdx > 0 && days[endIdx - 1].count > 0) {
    endIdx -= 1;
  }

  let currentCount = 0;
  let currentStartIdx = endIdx;
  if (days[endIdx].count > 0) {
    for (let i = endIdx; i >= 0; i--) {
      if (days[i].count > 0) {
        currentCount++;
        currentStartIdx = i;
      } else {
        break;
      }
    }
  }

  return {
    current: {
      count: currentCount,
      start: currentCount > 0 ? days[currentStartIdx].date : null,
      end: currentCount > 0 ? days[endIdx].date : null
    },
    longest: {
      count: longestCount,
      start: longestCount > 0 ? days[longestStartIdx].date : null,
      end: longestCount > 0 ? days[longestEndIdx].date : null,
      dates: longestDates
    }
  };
}

async function main() {
  const token = process.env.GITHUB_TOKEN?.trim();
  if (!token) {
    console.log('No GITHUB_TOKEN found in environment; skipping live GitHub fetch.');
    process.exit(0);
  }

  const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));
  const login = config.username;
  if (!login) {
    throw new Error('Missing "username" in profile/config.json');
  }

  let cursor = null;
  let userMeta = null;
  const allRepos = [];

  do {
    const data = await graphqlRequest(token, PROFILE_QUERY, {
      login,
      repoCursor: cursor
    });
    const user = data?.user;
    if (!user) {
      throw new Error(`GitHub user "${login}" not found.`);
    }
    if (!userMeta) {
      userMeta = user;
    }
    allRepos.push(...(user.repositories.nodes || []));
    const pageInfo = user.repositories.pageInfo;
    cursor = pageInfo?.hasNextPage ? pageInfo.endCursor : null;
  } while (cursor);

  const langTotals = new Map();
  let totalStars = 0;
  for (const repo of allRepos) {
    totalStars += repo.stargazerCount || 0;
    for (const edge of repo.languages?.edges || []) {
      const name = edge.node?.name;
      const size = edge.size || 0;
      if (!name || size <= 0) continue;
      const prev = langTotals.get(name) || { name, size: 0, color: edge.node?.color || null };
      prev.size += size;
      langTotals.set(name, prev);
    }
  }

  const languages = Array.from(langTotals.values()).sort((a, b) => b.size - a.size);
  const totalLangBytes = languages.reduce((acc, item) => acc + item.size, 0);

  const rawWeeks = userMeta.contributionsCollection.contributionCalendar.weeks || [];
  const weeks = rawWeeks.map((week) =>
    week.contributionDays.map((day) => ({
      date: day.date,
      count: day.contributionCount,
      weekday: day.weekday,
      level: LEVEL_MAP[day.contributionLevel] ?? 0
    }))
  );
  const flatDays = weeks.flat();
  const streaks = computeStreaks(flatDays);

  const contrib = userMeta.contributionsCollection;
  const result = {
    fetchedAt: new Date().toISOString(),
    username: userMeta.login,
    stats: {
      commits: (contrib.totalCommitContributions || 0) + (contrib.restrictedContributionsCount || 0),
      prs: userMeta.pullRequests?.totalCount || 0,
      issues: userMeta.issues?.totalCount || 0,
      stars: totalStars,
      repos: userMeta.repositories?.totalCount || allRepos.length,
      followers: userMeta.followers?.totalCount || 0
    },
    languages: languages.map((l) => ({
      name: l.name,
      bytes: l.size,
      percent: totalLangBytes > 0 ? Number(((l.size / totalLangBytes) * 100).toFixed(2)) : 0,
      color: l.color
    })),
    calendar: {
      totalContributions: contrib.contributionCalendar.totalContributions || 0,
      startDate: flatDays[0]?.date || null,
      endDate: flatDays[flatDays.length - 1]?.date || null,
      weeks,
      streaks
    }
  };

  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.writeFile(OUT_PATH, JSON.stringify(result, null, 2) + '\n', 'utf8');
  console.log(
    `Fetched GitHub data for ${result.username}: ${result.stats.commits} commits, ${result.stats.repos} repos, ${result.calendar.totalContributions} contributions.`
  );
}

main().catch((err) => {
  console.error('fetch.mjs error:', err.message);
  process.exit(1);
});
