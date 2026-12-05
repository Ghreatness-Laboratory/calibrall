/**
 * Live probe of free football data sources for per-team per-match OFFSIDES and TACKLES.
 * Run: npx tsx scripts/probe_offsides_tackles.ts
 */
import https from 'node:https';

function fetchText(url: string, redirects = 4): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      { headers: { 'User-Agent': 'CalibrallProbe/1.0', Accept: 'application/json,text/csv,*/*' }, timeout: 10000 },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location && redirects > 0) {
          const next = res.headers.location.startsWith('http')
            ? res.headers.location
            : new URL(res.headers.location, url).toString();
          res.resume();
          resolve(fetchText(next, redirects - 1));
          return;
        }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (body += c));
        res.on('end', () => resolve({ status, body }));
      }
    );
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('timeout'));
    });
    req.on('error', reject);
  });
}

const ESPN_LEAGUES: { code: string; slug: string; recentDates: string[]; histDates: string[] }[] = [
  { code: 'PL',  slug: 'eng.1',          recentDates: ['20251025', '20260221', '20250419'], histDates: ['20231021'] },
  { code: 'ELC', slug: 'eng.2',          recentDates: ['20251025', '20260221', '20250419'], histDates: ['20231021'] },
  { code: 'E2',  slug: 'eng.3',          recentDates: ['20251025', '20260221', '20250419'], histDates: ['20231021'] },
  { code: 'E3',  slug: 'eng.4',          recentDates: ['20251025', '20260221', '20250419'], histDates: ['20231021'] },
  { code: 'PD',  slug: 'esp.1',          recentDates: ['20251025', '20260221', '20250419'], histDates: ['20231021'] },
  { code: 'BL1', slug: 'ger.1',          recentDates: ['20251025', '20260221', '20250419'], histDates: ['20231021'] },
  { code: 'SA',  slug: 'ita.1',          recentDates: ['20251025', '20260221', '20250419'], histDates: ['20231021'] },
  { code: 'FL1', slug: 'fra.1',          recentDates: ['20251025', '20260221', '20250419'], histDates: ['20231021'] },
  { code: 'DED', slug: 'ned.1',          recentDates: ['20251025', '20260221', '20250419'], histDates: ['20231021'] },
  { code: 'SC0', slug: 'sco.1',          recentDates: ['20251025', '20260221', '20250419'], histDates: ['20231021'] },
  { code: 'CL',  slug: 'uefa.champions', recentDates: ['20251022', '20260128', '20250219'], histDates: ['20231024'] },
];

async function probeEspnLeague(cfg: (typeof ESPN_LEAGUES)[number]) {
  const checkDates = async (dates: string[]) => {
    for (const d of dates) {
      const sbUrl = `https://site.api.espn.com/apis/site/v2/sports/soccer/${cfg.slug}/scoreboard?dates=${d}`;
      const sbRes = await fetchText(sbUrl);
      if (sbRes.status !== 200) continue;
      const sb = JSON.parse(sbRes.body);
      const events = (sb.events || []).filter((e: any) => e?.status?.type?.completed === true);
      if (events.length === 0) continue;
      const sample = events[0];
      const sumUrl = `https://site.api.espn.com/apis/site/v2/sports/soccer/${cfg.slug}/summary?event=${sample.id}`;
      const sumRes = await fetchText(sumUrl);
      if (sumRes.status !== 200) continue;
      const sum = JSON.parse(sumRes.body);
      const teamStats: any[] = sum?.boxscore?.teams?.[0]?.statistics || [];
      const statNames = teamStats.map((s: any) => String(s?.name || '').toLowerCase());
      const off = statNames.some((n) => n.includes('offside'));
      const tck = statNames.some((n) => n.includes('tackle'));
      const matched = teamStats
        .filter((s: any) => /offside|tackle/i.test(String(s?.name || '')))
        .map((s: any) => `${s.name}=${s.displayValue}`);
      return {
        date: String(sample.date || d).slice(0, 10),
        totalKeys: teamStats.length,
        off,
        tck,
        keys: matched,
      };
    }
    return { date: 'none', totalKeys: 0, off: false, tck: false, keys: [] as string[] };
  };

  try {
    const recent = await checkDates(cfg.recentDates);
    const hist23 = await checkDates(cfg.histDates);
    console.log(
      `${cfg.code.padEnd(4)} (${cfg.slug.padEnd(14)}) | ${recent.date}: off=${recent.off ? 'Y' : 'N'} tck=${recent.tck ? 'Y' : 'N'} (keys=${recent.totalKeys}) [${recent.keys.join(', ')}] | ${hist23.date}: off=${hist23.off ? 'Y' : 'N'} tck=${hist23.tck ? 'Y' : 'N'}`
    );
  } catch (e: unknown) {
    console.log(`${cfg.code.padEnd(4)} (${cfg.slug.padEnd(14)}) | ERROR: ${(e as Error).message}`);
  }
}

async function probeFootballDataCoUk() {
  const url = 'https://www.football-data.co.uk/mmz4281/2526/E0.csv';
  try {
    const res = await fetchText(url);
    if (res.status !== 200) {
      console.log(`football-data.co.uk E0 2526: HTTP ${res.status}`);
      return;
    }
    const header = res.body.replace(/^\uFEFF/, '').split(/\r?\n/)[0].split(',');
    const matchCols = header.filter((h) => /off|tack|tkl/i.test(h));
    console.log(`football-data.co.uk E0 2526: ${header.length} columns; offside/tackle cols = [${matchCols.join(', ') || 'NONE'}]`);
    console.log(`  stat cols sample: ${header.slice(0, 24).join(', ')}`);
  } catch (e: unknown) {
    console.log(`football-data.co.uk ERROR: ${(e as Error).message}`);
  }
}

async function probeFootballDataOrg() {
  const key = process.env.FOOTBALL_DATA_API_KEY;
  console.log(`football-data.org API key: ${key ? 'SET' : 'UNSET'}`);
  if (!key) return;
  const res = await fetchText('https://api.football-data.org/v4/competitions/PL/matches?status=FINISHED&limit=1');
  console.log(`football-data.org probe HTTP ${res.status}`);
}

async function main() {
  console.log('=== 1. FOOTBALL-DATA.CO.UK LIVE HEADER CHECK ===');
  await probeFootballDataCoUk();

  console.log('\n=== 2. ESPN UNOFFICIAL API LIVE PROBE (boxscore.teams[].statistics) ===');
  for (const lg of ESPN_LEAGUES) {
    await probeEspnLeague(lg);
  }

  console.log('\n=== 3. KEY-GATED APIs ===');
  await probeFootballDataOrg();
  console.log(`API-Football key: ${process.env.API_FOOTBALL_KEY ? 'SET' : 'UNSET'}`);
  console.log(`Sportmonks key: ${process.env.SPORTMONKS_API_KEY ? 'SET' : 'UNSET'}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
