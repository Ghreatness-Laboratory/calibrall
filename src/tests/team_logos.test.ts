import assert from 'node:assert';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import {
  verifyTheSportsDbMatch,
  validateSafeExternalImageUrl,
  resizeAndStoreTeamLogo,
  getTeamLogoUrlMap,
  getTeamLogoResolutionMap,
  getPreviousVerifiedCrestUrl,
  verifyStoredUrlReturns200,
  isStoredCrestUrl,
} from '../lib/data/teamLogosService';
import { getTeamBadgeColor, getTeamInitials } from '../lib/data/teamCrestUtils';
import { GET as getAdminLogos } from '../app/api/admin/logos/route';
import { POST as postAdminLogosFetch } from '../app/api/admin/logos/fetch/route';
import { POST as postAdminLogosTeam } from '../app/api/admin/logos/team/route';
import { getLocalDatabase } from '../lib/supabase/client';
import { isPublicPagePath, isAdminPagePath } from '../lib/auth/routeAccess';

async function checkBadgeUtils() {
  // Check getTeamBadgeColor / getTeamInitials fallback stability
  const c1 = getTeamBadgeColor('team_arsenal');
  const c2 = getTeamBadgeColor('team_arsenal');
  assert.strictEqual(c1, c2, 'Fallback color must be deterministic by team id');
  assert.strictEqual(getTeamInitials('FC Bayern Munich'), 'BM');
  assert.strictEqual(getTeamInitials('Arsenal FC'), 'ARS');
}

async function runTests() {
  console.log('--- STARTING TEAM LOGOS TEST SUITE ---');

  await checkBadgeUtils();

  // 1. Verification strictness tests for TheSportsDB
  const arsenalMatch = verifyTheSportsDbMatch(
    {
      canonicalId: 'team_arsenal',
      canonicalName: 'Arsenal FC',
      shortName: 'Arsenal',
      aliases: ['Arsenal'],
      competitionCode: 'PL',
    },
    {
      strTeam: 'Arsenal',
      strSport: 'Soccer',
      strCountry: 'England',
      strLeague: 'English Premier League',
      strBadge: 'https://r2.thesportsdb.com/images/media/team/badge/arsenal.png',
    }
  );
  assert.strictEqual(arsenalMatch.matched, true, 'Arsenal in England PL must match');

  const arsenalArgentinaMismatch = verifyTheSportsDbMatch(
    {
      canonicalId: 'team_arsenal',
      canonicalName: 'Arsenal FC',
      shortName: 'Arsenal',
      aliases: ['Arsenal'],
      competitionCode: 'PL',
    },
    {
      strTeam: 'Arsenal de Sarandi',
      strSport: 'Soccer',
      strCountry: 'Argentina',
      strLeague: 'Argentine Primera Division',
      strBadge: 'https://r2.thesportsdb.com/images/media/team/badge/sarandi.png',
    }
  );
  assert.strictEqual(arsenalArgentinaMismatch.matched, false, 'Argentine Arsenal must NOT match English Arsenal');

  const womenTeamMismatch = verifyTheSportsDbMatch(
    {
      canonicalId: 'team_liverpool',
      canonicalName: 'Liverpool FC',
      shortName: 'Liverpool',
      aliases: ['Liverpool'],
      competitionCode: 'PL',
    },
    {
      strTeam: 'Liverpool Women',
      strSport: 'Soccer',
      strCountry: 'England',
      strLeague: 'English WSL',
      strBadge: 'https://r2.thesportsdb.com/images/media/team/badge/liv_women.png',
    }
  );
  assert.strictEqual(womenTeamMismatch.matched, false, 'Women team must NOT match senior mens club');

  const bTeamMismatch = verifyTheSportsDbMatch(
    {
      canonicalId: 'team_barcelona',
      canonicalName: 'FC Barcelona',
      shortName: 'Barcelona',
      aliases: ['Barcelona'],
      competitionCode: 'PD',
    },
    {
      strTeam: 'Barcelona B',
      strSport: 'Soccer',
      strCountry: 'Spain',
      strLeague: 'Spanish La Liga',
      strBadge: 'https://r2.thesportsdb.com/images/media/team/badge/barca_b.png',
    }
  );
  assert.strictEqual(bTeamMismatch.matched, false, 'Reserve B squad must NOT match senior squad');

  const manCityVsUtd = verifyTheSportsDbMatch(
    {
      canonicalId: 'team_man_city',
      canonicalName: 'Manchester City FC',
      shortName: 'Man City',
      aliases: ['Manchester City'],
      competitionCode: 'PL',
    },
    {
      strTeam: 'Manchester United',
      strSport: 'Soccer',
      strCountry: 'England',
      strLeague: 'English Premier League',
      strBadge: 'https://r2.thesportsdb.com/images/media/team/badge/mufc.png',
    }
  );
  assert.strictEqual(manCityVsUtd.matched, false, 'Manchester United must NEVER match Manchester City');

  const monacoFranceMatch = verifyTheSportsDbMatch(
    {
      canonicalId: 'team_monaco',
      canonicalName: 'AS Monaco FC',
      shortName: 'Monaco',
      aliases: ['AS Monaco'],
      competitionCode: 'FL1',
    },
    {
      strTeam: 'Monaco',
      strSport: 'Soccer',
      strCountry: 'Monaco',
      strLeague: 'French Ligue 1',
      strBadge: 'https://r2.thesportsdb.com/images/media/team/badge/monaco.png',
    }
  );
  assert.strictEqual(monacoFranceMatch.matched, true, 'AS Monaco in Monaco playing French Ligue 1 must match');

  const torontoUsaMatch = verifyTheSportsDbMatch(
    {
      canonicalId: 'team_toronto',
      canonicalName: 'Toronto FC',
      shortName: 'Toronto',
      aliases: ['Toronto FC'],
      competitionCode: 'USA',
    },
    {
      strTeam: 'Toronto FC',
      strSport: 'Soccer',
      strCountry: 'Canada',
      strLeague: 'American Major League Soccer',
      strBadge: 'https://r2.thesportsdb.com/images/media/team/badge/toronto.png',
    }
  );
  assert.strictEqual(torontoUsaMatch.matched, true, 'Canadian MLS club Toronto FC must match USA league');

  const swanseaEflMatch = verifyTheSportsDbMatch(
    {
      canonicalId: 'team_swansea',
      canonicalName: 'Swansea City',
      shortName: 'Swansea',
      aliases: ['Swansea City'],
      competitionCode: 'ELC',
    },
    {
      strTeam: 'Swansea City',
      strSport: 'Soccer',
      strCountry: 'Wales',
      strLeague: 'English League Championship',
      strBadge: 'https://r2.thesportsdb.com/images/media/team/badge/swansea.png',
    }
  );
  assert.strictEqual(swanseaEflMatch.matched, true, 'Welsh club Swansea City in English Championship must match');

  const klagenfurtMatch = verifyTheSportsDbMatch(
    {
      canonicalId: 'team_a_klagenfurt',
      canonicalName: 'A. Klagenfurt',
      shortName: 'A. Klagenfurt',
      aliases: ['a. klagenfurt', 'a klagenfurt'],
      competitionCode: 'AUT',
    },
    {
      strTeam: 'SK Austria Klagenfurt',
      strSport: 'Soccer',
      strCountry: 'Austria',
      strLeague: 'Austrian Football Bundesliga',
      strBadge: 'https://r2.thesportsdb.com/images/media/team/badge/klagenfurt.png',
    }
  );
  assert.strictEqual(klagenfurtMatch.matched, true, 'Abbreviated A. Klagenfurt must match SK Austria Klagenfurt in Austria');
  console.log('  PASS: TheSportsDB strict match verification prevents cross-country, women/reserve & club-modifier false positives.');

  // 2. Stored crest URL validator (never hotlink third-party URLs)
  assert.strictEqual(isStoredCrestUrl('/crests/team_arsenal.webp'), true);
  assert.strictEqual(
    isStoredCrestUrl('https://proj.supabase.co/storage/v1/object/public/crests/team_arsenal.webp'),
    true
  );
  assert.strictEqual(isStoredCrestUrl('https://crests.football-data.org/57.png'), false);
  assert.strictEqual(isStoredCrestUrl('https://www.thesportsdb.com/images/badge.png'), false);
  console.log('  PASS: Stored crest URL gate strictly blocks third-party hotlinks.');

  // 3. SSRF protection on admin URL input
  const ssrfCases = [
    'http://localhost:3000/secret.png',
    'http://127.0.0.1/logo.png',
    'http://169.254.169.254/latest/meta-data',
    'http://10.0.0.1/internal.png',
    'ftp://example.com/logo.png',
    'https://user:pass@example.com/logo.png',
    'javascript:alert(1)',
  ];
  for (const badUrl of ssrfCases) {
    const check = await validateSafeExternalImageUrl(badUrl);
    assert.strictEqual(check.ok, false, `SSRF URL must be blocked: ${badUrl}`);
  }
  console.log('  PASS: SSRF external image URL validation blocks localhost, private IPs, credentials, and unsafe schemes.');

  // 4. Image resize + Storage write + SQLite cleanup check
  const samplePng = await sharp({
    create: {
      width: 512,
      height: 512,
      channels: 4,
      background: { r: 16, g: 185, b: 129, alpha: 1 },
    },
  })
    .png()
    .toBuffer();

  const syntheticId = 'team_test_logo_tmp_999';
  const db = getLocalDatabase();
  const tempLogoPath = path.resolve(process.cwd(), 'public', 'crests', `${syntheticId}.webp`);
  try {
    if (db) {
      db.prepare(`DELETE FROM teams WHERE id = ?`).run(syntheticId);
      db.prepare(
        `INSERT INTO teams (id, name, short_name, competition_code) VALUES (?, 'Test FC', 'Test', 'PL')`
      ).run(syntheticId);
    }
    const stored = await resizeAndStoreTeamLogo({
      teamId: syntheticId,
      imageBuffer: samplePng,
      logoSource: 'test_fixture',
    });
    assert.strictEqual(stored.logoUrl, `/crests/${syntheticId}.webp`);
    const meta = await sharp(await fs.readFile(tempLogoPath)).metadata();
    assert.strictEqual(meta.format, 'webp');
    assert((meta.width || 999) <= 128 && (meta.height || 999) <= 128, 'Stored logo must be <= 128px');

    const map = await getTeamLogoUrlMap();
    assert.strictEqual(map.get(syntheticId), `/crests/${syntheticId}.webp`);

    // 4b. Verify skipIfWorkingLogoExists does NOT overwrite an existing working logo_url
    const secondPng = await sharp({
      create: {
        width: 256,
        height: 256,
        channels: 4,
        background: { r: 220, g: 38, b: 38, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    const skippedRes = await resizeAndStoreTeamLogo({
      teamId: syntheticId,
      imageBuffer: secondPng,
      logoSource: 'should_not_overwrite',
      skipIfWorkingLogoExists: true,
    });
    assert.strictEqual(skippedRes.byteSize, 0, 'Must skip re-uploading when working logo_url already exists');
    if (db) {
      const row = db.prepare(`SELECT logo_url, logo_source FROM teams WHERE id = ?`).get(syntheticId) as any;
      assert.strictEqual(row.logo_url, `/crests/${syntheticId}.webp`);
      assert.strictEqual(row.logo_source, 'test_fixture', 'Must NEVER overwrite logo_source of existing working logo');
    }

    // 4c. verifyStoredUrlReturns200 rejects missing paths and accepts valid local files
    assert.strictEqual(await verifyStoredUrlReturns200(`/crests/${syntheticId}.webp`), true);
    assert.strictEqual(await verifyStoredUrlReturns200('/crests/does_not_exist_99999.webp'), false);

    // 4d. Verify previously working PL clubs resolve (logo_url first, fallback to verified previous source)
    const resMap = await getTeamLogoResolutionMap();
    for (const clubId of ['team_arsenal', 'team_man_city', 'team_everton', 'team_liverpool']) {
      const res = resMap.get(clubId);
      assert(res && (res.logoUrl || res.fallbackCrestUrl), `${clubId} must resolve to a working or fallback logo URL`);
      assert.ok(getPreviousVerifiedCrestUrl(clubId), `${clubId} must have a verified previous crest fallback`);
    }
    assert.strictEqual(getPreviousVerifiedCrestUrl('team_lemans'), null, 'Le Mans verified:false must stay null');
    assert.strictEqual(
      getPreviousVerifiedCrestUrl('team_bolton'),
      'https://a.espncdn.com/i/teamlogos/soccer/500/358.png',
      'Bolton must resolve to its repaired unique ESPN 358 crest'
    );
    assert.strictEqual(
      getPreviousVerifiedCrestUrl('team_cardiff'),
      'https://a.espncdn.com/i/teamlogos/soccer/500/347.png',
      'Cardiff City must resolve to its explicit ESPN 347 crest'
    );
    assert.strictEqual(
      getPreviousVerifiedCrestUrl('team_rotherham'),
      'https://crests.football-data.org/385.png',
      'Rotherham must resolve to its distinct FD 385 crest'
    );
    assert.strictEqual(
      getPreviousVerifiedCrestUrl('team_spartarotterdam'),
      'https://crests.football-data.org/6806.png',
      'Sparta Rotterdam must resolve to its explicit FD 6806 crest'
    );
    assert.strictEqual(
      getPreviousVerifiedCrestUrl('team_feyenoord'),
      'https://crests.football-data.org/675.png',
      'Feyenoord must resolve to its explicit FD 675 crest'
    );
    for (const fixedId of [
      'team_cardiff',
      'team_spartarotterdam',
      'team_rotherham',
      'team_bolton',
      'team_hamburg',
      'team_paderborn',
      'team_karlsruhe',
      'team_empoli',
      'team_nec',
      'team_plymouth',
      'team_crawley',
      'team_crewe',
    ]) {
      const resolved = resMap.get(fixedId);
      assert(resolved && resolved.logoUrl, `${fixedId} must resolve to a verified logo URL`);
    }
  } finally {
    if (db) {
      db.prepare(`DELETE FROM teams WHERE id = ?`).run(syntheticId);
    }
    await fs.unlink(tempLogoPath).catch(() => {});
  }
  console.log('  PASS: Image resize pipeline converts to <=128px WebP, verifies 200 OK, protects existing working logos, and restores fallbacks.');

  // 5. Auth & route protection checks for /admin/logos and /crests/*
  assert.strictEqual(isAdminPagePath('/admin/logos'), true, '/admin/logos must be admin-only');
  assert.strictEqual(isPublicPagePath('/crests/team_arsenal.webp'), true, '/crests/* must be publicly served');

  const spoofHeaders = {
    'x-calibrall-tier': 'premium',
    cookie: 'calibrall_tier=premium',
  };
  const r1 = await getAdminLogos(new Request('http://localhost:3000/api/admin/logos', { headers: spoofHeaders }));
  const r2 = await postAdminLogosFetch(new Request('http://localhost:3000/api/admin/logos/fetch', { method: 'POST', headers: spoofHeaders }));
  const r3 = await postAdminLogosTeam(new Request('http://localhost:3000/api/admin/logos/team', { method: 'POST', headers: spoofHeaders, body: JSON.stringify({ teamId: 'team_arsenal', imageUrl: 'https://example.com/a.png' }) }));
  assert.strictEqual(r1.status, 404, 'GET /api/admin/logos must return 404 to non-admins');
  assert.strictEqual(r2.status, 404, 'POST /api/admin/logos/fetch must return 404 to non-admins');
  assert.strictEqual(r3.status, 404, 'POST /api/admin/logos/team must return 404 to non-admins');
  console.log('  PASS: Admin logos routes and /admin/logos guard verified.');
  console.log('--- ALL TEAM LOGOS TESTS PASSED ---');
}

runTests().catch((err) => {
  console.error('Team logos test suite FAILED:', err);
  process.exit(1);
});
