// Fallback sample data used ONLY when profile/data/github.json does not exist.
// Cards rendering this data always display a visible "Sample data" badge.

function seeded(seed) {
  let x = seed >>> 0;
  return () => {
    x = (Math.imul(1664525, x) + 1013904223) >>> 0;
    return x / 0xffffffff;
  };
}

export function getSampleGitHubData(username = 'dinhquangtuy') {
  const rand = seeded(20261226);
  const end = new Date('2026-12-26T00:00:00Z');
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 364);
  // Align start back to Sunday
  start.setUTCDate(start.getUTCDate() - start.getUTCDay());

  const weeks = [];
  let cursor = new Date(start);
  let totalContributions = 0;

  while (cursor <= end) {
    const week = [];
    for (let d = 0; d < 7; d++) {
      const iso = cursor.toISOString().slice(0, 10);
      if (cursor > end) break;
      // Inject a clean 14-day longest streak around mid-year for preview demonstration
      const dayOfYear = Math.floor((cursor - start) / 86400000);
      let count = 0;
      if (dayOfYear >= 210 && dayOfYear <= 223) {
        count = 4 + Math.floor(rand() * 7);
      } else if (dayOfYear >= 359) {
        count = 2 + Math.floor(rand() * 4);
      } else {
        const r = rand();
        if (r > 0.56) count = 1 + Math.floor(rand() * 3);
        if (r > 0.82) count = 4 + Math.floor(rand() * 6);
        if (r > 0.94) count = 10 + Math.floor(rand() * 6);
      }
      const level = count === 0 ? 0 : count <= 2 ? 1 : count <= 5 ? 2 : count <= 9 ? 3 : 4;
      totalContributions += count;
      week.push({ date: iso, count, weekday: cursor.getUTCDay(), level });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    if (week.length) weeks.push(week);
  }

  const flat = weeks.flat();
  let longestCount = 0;
  let longestStart = -1;
  let longestEnd = -1;
  let run = 0;
  let runStart = 0;
  for (let i = 0; i < flat.length; i++) {
    if (flat[i].count > 0) {
      if (run === 0) runStart = i;
      run++;
      if (run >= longestCount) {
        longestCount = run;
        longestStart = runStart;
        longestEnd = i;
      }
    } else {
      run = 0;
    }
  }

  let curCount = 0;
  let curEnd = flat.length - 1;
  let curStart = curEnd;
  for (let i = curEnd; i >= 0; i--) {
    if (flat[i].count > 0) {
      curCount++;
      curStart = i;
    } else {
      break;
    }
  }

  return {
    isSample: true,
    username,
    stats: {
      commits: 412,
      prs: 28,
      issues: 19,
      stars: 46,
      repos: 12,
      followers: 15
    },
    languages: [
      { name: 'Python', bytes: 620000, percent: 62 },
      { name: 'C#', bytes: 210000, percent: 21 },
      { name: 'HTML', bytes: 80000, percent: 8 },
      { name: 'JavaScript', bytes: 50000, percent: 5 },
      { name: 'Shell', bytes: 40000, percent: 4 }
    ],
    calendar: {
      totalContributions,
      startDate: flat[0]?.date || '2025-12-26',
      endDate: flat[flat.length - 1]?.date || '2026-12-26',
      weeks,
      streaks: {
        current: {
          count: curCount,
          start: flat[curStart]?.date || null,
          end: flat[curEnd]?.date || null
        },
        longest: {
          count: longestCount,
          start: flat[longestStart]?.date || null,
          end: flat[longestEnd]?.date || null,
          dates: flat.slice(longestStart, longestEnd + 1).map((d) => d.date)
        }
      }
    }
  };
}
