// CALIBRALL: Canonical Team Registry & Provider Normalization Service
// Maps team names and IDs across Football-Data.co.uk, Football-Data.org, TheSportsDB, Elvidge, and ESPN.

export interface CanonicalTeam {
  canonicalId: string;
  canonicalName: string;
  shortName: string;
  tla: string;
  competitionCode: string;
  crestUrl: string;
  venueName?: string;
  aliases: string[];
  providerIds: {
    footballDataCoUk?: string;
    footballDataOrg?: string;
    sportmonks?: string;
    theSportsDb?: string;
    espn?: string;
    elvidge?: string;
  };
}

export const CANONICAL_TEAMS: Record<string, CanonicalTeam> = {
  // ==========================================
  // PREMIER LEAGUE (PL)
  // ==========================================
  team_arsenal: {
    canonicalId: 'team_arsenal',
    canonicalName: 'Arsenal FC',
    shortName: 'Arsenal',
    tla: 'ARS',
    competitionCode: 'PL',
    crestUrl: 'https://crests.football-data.org/57.png',
    venueName: 'Emirates Stadium',
    aliases: ['arsenal', 'arsenal fc', 'the gunners', 'afc'],
    providerIds: { footballDataCoUk: 'Arsenal', footballDataOrg: '57', espn: '359', theSportsDb: '133604', elvidge: 'Arsenal' }
  },
  team_aston_villa: {
    canonicalId: 'team_aston_villa',
    canonicalName: 'Aston Villa FC',
    shortName: 'Aston Villa',
    tla: 'AVL',
    competitionCode: 'PL',
    crestUrl: 'https://crests.football-data.org/58.png',
    venueName: 'Villa Park',
    aliases: ['aston villa', 'aston villa fc', 'villa', 'avfc'],
    providerIds: { footballDataCoUk: 'Aston Villa', footballDataOrg: '58', espn: '362', theSportsDb: '133601', elvidge: 'Aston Villa' }
  },
  team_bournemouth: {
    canonicalId: 'team_bournemouth',
    canonicalName: 'AFC Bournemouth',
    shortName: 'Bournemouth',
    tla: 'BOU',
    competitionCode: 'PL',
    crestUrl: 'https://crests.football-data.org/1044.png',
    venueName: 'Vitality Stadium',
    aliases: ['bournemouth', 'afc bournemouth', 'the cherries'],
    providerIds: { footballDataCoUk: 'Bournemouth', footballDataOrg: '1044', espn: '349', theSportsDb: '134301', elvidge: 'Bournemouth' }
  },
  team_brentford: {
    canonicalId: 'team_brentford',
    canonicalName: 'Brentford FC',
    shortName: 'Brentford',
    tla: 'BRE',
    competitionCode: 'PL',
    crestUrl: 'https://crests.football-data.org/402.png',
    venueName: 'Gtech Community Stadium',
    aliases: ['brentford', 'brentford fc', 'the bees'],
    providerIds: { footballDataCoUk: 'Brentford', footballDataOrg: '402', espn: '337', theSportsDb: '133600', elvidge: 'Brentford' }
  },
  team_brighton: {
    canonicalId: 'team_brighton',
    canonicalName: 'Brighton & Hove Albion FC',
    shortName: 'Brighton',
    tla: 'BHA',
    competitionCode: 'PL',
    crestUrl: 'https://crests.football-data.org/397.png',
    venueName: 'Amex Stadium',
    aliases: ['brighton', 'brighton and hove albion', 'brighton & hove albion', 'brighton fc', 'bha'],
    providerIds: { footballDataCoUk: 'Brighton', footballDataOrg: '397', espn: '331', theSportsDb: '133619', elvidge: 'Brighton & Hove Albion' }
  },
  team_chelsea: {
    canonicalId: 'team_chelsea',
    canonicalName: 'Chelsea FC',
    shortName: 'Chelsea',
    tla: 'CHE',
    competitionCode: 'PL',
    crestUrl: 'https://crests.football-data.org/61.png',
    venueName: 'Stamford Bridge',
    aliases: ['chelsea', 'chelsea fc', 'the blues', 'cfc', 'team_chelsea'],
    providerIds: { footballDataCoUk: 'Chelsea', footballDataOrg: '61', espn: '363', theSportsDb: '133610', elvidge: 'Chelsea' }
  },
  team_crystal_palace: {
    canonicalId: 'team_crystal_palace',
    canonicalName: 'Crystal Palace FC',
    shortName: 'Crystal Palace',
    tla: 'CRY',
    competitionCode: 'PL',
    crestUrl: 'https://crests.football-data.org/354.png',
    venueName: 'Selhurst Park',
    aliases: ['crystal palace', 'crystal palace fc', 'palace', 'cpfc'],
    providerIds: { footballDataCoUk: 'Crystal Palace', footballDataOrg: '354', espn: '384', theSportsDb: '133605', elvidge: 'Crystal Palace' }
  },
  team_everton: {
    canonicalId: 'team_everton',
    canonicalName: 'Everton FC',
    shortName: 'Everton',
    tla: 'EVE',
    competitionCode: 'PL',
    crestUrl: 'https://crests.football-data.org/62.png',
    venueName: 'Goodison Park',
    aliases: ['everton', 'everton fc', 'the toffees', 'efc'],
    providerIds: { footballDataCoUk: 'Everton', footballDataOrg: '62', espn: '368', theSportsDb: '133615', elvidge: 'Everton' }
  },
  team_fulham: {
    canonicalId: 'team_fulham',
    canonicalName: 'Fulham FC',
    shortName: 'Fulham',
    tla: 'FUL',
    competitionCode: 'PL',
    crestUrl: 'https://crests.football-data.org/63.png',
    venueName: 'Craven Cottage',
    aliases: ['fulham', 'fulham fc', 'the cottagers', 'ffc'],
    providerIds: { footballDataCoUk: 'Fulham', footballDataOrg: '63', espn: '370', theSportsDb: '133602', elvidge: 'Fulham' }
  },
  team_ipswich: {
    canonicalId: 'team_ipswich',
    canonicalName: 'Ipswich Town FC',
    shortName: 'Ipswich',
    tla: 'IPS',
    competitionCode: 'PL',
    crestUrl: 'https://crests.football-data.org/349.png',
    venueName: 'Portman Road',
    aliases: ['ipswich', 'ipswich town', 'ipswich town fc', 'itfc'],
    providerIds: { footballDataCoUk: 'Ipswich', footballDataOrg: '349', espn: '373', theSportsDb: '133607', elvidge: 'Ipswich Town' }
  },
  team_leicester: {
    canonicalId: 'team_leicester',
    canonicalName: 'Leicester City FC',
    shortName: 'Leicester',
    tla: 'LEI',
    competitionCode: 'PL',
    crestUrl: 'https://crests.football-data.org/338.png',
    venueName: 'King Power Stadium',
    aliases: ['leicester', 'leicester city', 'leicester city fc', 'lcfc'],
    providerIds: { footballDataCoUk: 'Leicester', footballDataOrg: '338', espn: '375', theSportsDb: '133626', elvidge: 'Leicester City' }
  },
  team_liverpool: {
    canonicalId: 'team_liverpool',
    canonicalName: 'Liverpool FC',
    shortName: 'Liverpool',
    tla: 'LIV',
    competitionCode: 'PL',
    crestUrl: 'https://crests.football-data.org/64.png',
    venueName: 'Anfield',
    aliases: ['liverpool', 'liverpool fc', 'the reds', 'lfc'],
    providerIds: { footballDataCoUk: 'Liverpool', footballDataOrg: '64', espn: '364', theSportsDb: '133612', elvidge: 'Liverpool' }
  },
  team_man_city: {
    canonicalId: 'team_man_city',
    canonicalName: 'Manchester City FC',
    shortName: 'Man City',
    tla: 'MCI',
    competitionCode: 'PL',
    crestUrl: 'https://crests.football-data.org/65.png',
    venueName: 'Etihad Stadium',
    aliases: ['man city', 'manchester city', 'manchester city fc', 'man. city', 'mcfc'],
    providerIds: { footballDataCoUk: 'Man City', footballDataOrg: '65', espn: '382', theSportsDb: '133613', elvidge: 'Manchester City' }
  },
  team_man_united: {
    canonicalId: 'team_man_united',
    canonicalName: 'Manchester United FC',
    shortName: 'Man United',
    tla: 'MUN',
    competitionCode: 'PL',
    crestUrl: 'https://crests.football-data.org/66.png',
    venueName: 'Old Trafford',
    aliases: ['man united', 'man utd', 'manchester united', 'manchester utd', 'manchester united fc', 'mufc', 'team_manunited', 'team_man_united', 'the red devils'],
    providerIds: { footballDataCoUk: 'Man United', footballDataOrg: '66', espn: '360', theSportsDb: '133614', elvidge: 'Manchester United' }
  },
  team_newcastle: {
    canonicalId: 'team_newcastle',
    canonicalName: 'Newcastle United FC',
    shortName: 'Newcastle',
    tla: 'NEW',
    competitionCode: 'PL',
    crestUrl: 'https://crests.football-data.org/67.png',
    venueName: "St James' Park",
    aliases: ['newcastle', 'newcastle united', 'newcastle utd', 'newcastle united fc', 'nufc'],
    providerIds: { footballDataCoUk: 'Newcastle', footballDataOrg: '67', espn: '361', theSportsDb: '133616', elvidge: 'Newcastle United' }
  },
  team_nottingham_forest: {
    canonicalId: 'team_nottingham_forest',
    canonicalName: 'Nottingham Forest FC',
    shortName: 'Nottingham Forest',
    tla: 'NFO',
    competitionCode: 'PL',
    crestUrl: 'https://crests.football-data.org/351.png',
    venueName: 'The City Ground',
    aliases: ["nott'm forest", 'nottm forest', 'nottingham forest', 'nottingham forest fc', 'forest', 'nffc'],
    providerIds: { footballDataCoUk: "Nott'm Forest", footballDataOrg: '351', espn: '393', theSportsDb: '133624', elvidge: 'Nottingham Forest' }
  },
  team_southampton: {
    canonicalId: 'team_southampton',
    canonicalName: 'Southampton FC',
    shortName: 'Southampton',
    tla: 'SOU',
    competitionCode: 'PL',
    crestUrl: 'https://crests.football-data.org/340.png',
    venueName: "St Mary's Stadium",
    aliases: ['southampton', 'southampton fc', 'the saints', 'saints'],
    providerIds: { footballDataCoUk: 'Southampton', footballDataOrg: '340', espn: '376', theSportsDb: '133623', elvidge: 'Southampton' }
  },
  team_tottenham: {
    canonicalId: 'team_tottenham',
    canonicalName: 'Tottenham Hotspur FC',
    shortName: 'Tottenham',
    tla: 'TOT',
    competitionCode: 'PL',
    crestUrl: 'https://crests.football-data.org/73.png',
    venueName: 'Tottenham Hotspur Stadium',
    aliases: ['tottenham', 'tottenham hotspur', 'tottenham hotspur fc', 'spurs', 'thfc'],
    providerIds: { footballDataCoUk: 'Tottenham', footballDataOrg: '73', espn: '367', theSportsDb: '133617', elvidge: 'Tottenham Hotspur' }
  },
  team_west_ham: {
    canonicalId: 'team_west_ham',
    canonicalName: 'West Ham United FC',
    shortName: 'West Ham',
    tla: 'WHU',
    competitionCode: 'PL',
    crestUrl: 'https://crests.football-data.org/563.png',
    venueName: 'London Stadium',
    aliases: ['west ham', 'west ham united', 'west ham utd', 'west ham united fc', 'whufc'],
    providerIds: { footballDataCoUk: 'West Ham', footballDataOrg: '563', espn: '371', theSportsDb: '133621', elvidge: 'West Ham United' }
  },
  team_wolves: {
    canonicalId: 'team_wolves',
    canonicalName: 'Wolverhampton Wanderers FC',
    shortName: 'Wolves',
    tla: 'WOL',
    competitionCode: 'PL',
    crestUrl: 'https://crests.football-data.org/76.png',
    venueName: 'Molineux Stadium',
    aliases: ['wolves', 'wolverhampton wanderers', 'wolverhampton', 'wolverhampton wanderers fc', 'wwfc'],
    providerIds: { footballDataCoUk: 'Wolves', footballDataOrg: '76', espn: '380', theSportsDb: '133620', elvidge: 'Wolverhampton Wanderers' }
  },

  // ==========================================
  // CHAMPIONSHIP (ELC)
  // ==========================================
  team_norwich: {
    canonicalId: 'team_norwich',
    canonicalName: 'Norwich City FC',
    shortName: 'Norwich',
    tla: 'NOR',
    competitionCode: 'ELC',
    crestUrl: 'https://crests.football-data.org/68.png',
    venueName: 'Carrow Road',
    aliases: ['norwich', 'norwich city', 'norwich city fc', 'the canaries', 'team_norwich', 'team_norwichcity', 'ncfc'],
    providerIds: { footballDataCoUk: 'Norwich', footballDataOrg: '68', espn: '381', theSportsDb: '133627', elvidge: 'Norwich City' }
  },
  team_watford: {
    canonicalId: 'team_watford',
    canonicalName: 'Watford FC',
    shortName: 'Watford',
    tla: 'WAT',
    competitionCode: 'ELC',
    crestUrl: 'https://crests.football-data.org/346.png',
    venueName: 'Vicarage Road',
    aliases: ['watford', 'watford fc', 'the hornets', 'team_watford'],
    providerIds: { footballDataCoUk: 'Watford', footballDataOrg: '346', espn: '395', theSportsDb: '133628', elvidge: 'Watford' }
  },
  team_leeds: {
    canonicalId: 'team_leeds',
    canonicalName: 'Leeds United FC',
    shortName: 'Leeds',
    tla: 'LEE',
    competitionCode: 'ELC',
    crestUrl: 'https://crests.football-data.org/341.png',
    venueName: 'Elland Road',
    aliases: ['leeds', 'leeds united', 'leeds utd', 'leeds united fc', 'lufc'],
    providerIds: { footballDataCoUk: 'Leeds', footballDataOrg: '341', espn: '357', theSportsDb: '133608', elvidge: 'Leeds United' }
  },
  team_burnley: {
    canonicalId: 'team_burnley',
    canonicalName: 'Burnley FC',
    shortName: 'Burnley',
    tla: 'BUR',
    competitionCode: 'ELC',
    crestUrl: 'https://crests.football-data.org/328.png',
    venueName: 'Turf Moor',
    aliases: ['burnley', 'burnley fc', 'the clarets'],
    providerIds: { footballDataCoUk: 'Burnley', footballDataOrg: '328', espn: '379', theSportsDb: '133622', elvidge: 'Burnley' }
  },
  team_luton: {
    canonicalId: 'team_luton',
    canonicalName: 'Luton Town FC',
    shortName: 'Luton',
    tla: 'LUT',
    competitionCode: 'ELC',
    crestUrl: 'https://crests.football-data.org/389.png',
    venueName: 'Kenilworth Road',
    aliases: ['luton', 'luton town', 'luton town fc', 'the hatters'],
    providerIds: { footballDataCoUk: 'Luton', footballDataOrg: '389', espn: '369', theSportsDb: '133609', elvidge: 'Luton Town' }
  },
  team_sheffield_utd: {
    canonicalId: 'team_sheffield_utd',
    canonicalName: 'Sheffield United FC',
    shortName: 'Sheffield United',
    tla: 'SHU',
    competitionCode: 'ELC',
    crestUrl: 'https://crests.football-data.org/356.png',
    venueName: 'Bramall Lane',
    aliases: ['sheffield utd', 'sheffield united', 'sheffield united fc', 'the blades'],
    providerIds: { footballDataCoUk: 'Sheffield United', footballDataOrg: '356', espn: '387', theSportsDb: '133625', elvidge: 'Sheffield United' }
  },
  team_sheffield_wed: {
    canonicalId: 'team_sheffield_wed',
    canonicalName: 'Sheffield Wednesday FC',
    shortName: 'Sheffield Wednesday',
    tla: 'SHW',
    competitionCode: 'ELC',
    crestUrl: 'https://crests.football-data.org/345.png',
    venueName: 'Hillsborough Stadium',
    aliases: ['sheffield weds', 'sheffield wednesday', 'sheffield wednesday fc', 'the owls'],
    providerIds: { footballDataCoUk: 'Sheffield Weds', footballDataOrg: '345', espn: '388', theSportsDb: '133629', elvidge: 'Sheffield Wednesday' }
  },
  team_sunderland: {
    canonicalId: 'team_sunderland',
    canonicalName: 'Sunderland AFC',
    shortName: 'Sunderland',
    tla: 'SUN',
    competitionCode: 'ELC',
    crestUrl: 'https://crests.football-data.org/71.png',
    venueName: 'Stadium of Light',
    aliases: ['sunderland', 'sunderland afc', 'the black cats', 'safc'],
    providerIds: { footballDataCoUk: 'Sunderland', footballDataOrg: '71', espn: '366', theSportsDb: '133618', elvidge: 'Sunderland' }
  },
  team_west_brom: {
    canonicalId: 'team_west_brom',
    canonicalName: 'West Bromwich Albion FC',
    shortName: 'West Brom',
    tla: 'WBA',
    competitionCode: 'ELC',
    crestUrl: 'https://crests.football-data.org/74.png',
    venueName: 'The Hawthorns',
    aliases: ['west brom', 'west bromwich', 'west bromwich albion', 'west bromwich albion fc', 'wba'],
    providerIds: { footballDataCoUk: 'West Brom', footballDataOrg: '74', espn: '383', theSportsDb: '133630', elvidge: 'West Bromwich Albion' }
  },
  team_middlesbrough: {
    canonicalId: 'team_middlesbrough',
    canonicalName: 'Middlesbrough FC',
    shortName: 'Middlesbrough',
    tla: 'MID',
    competitionCode: 'ELC',
    crestUrl: 'https://crests.football-data.org/343.png',
    venueName: 'Riverside Stadium',
    aliases: ['middlesbrough', 'middlesbrough fc', 'boro', 'mfc'],
    providerIds: { footballDataCoUk: 'Middlesbrough', footballDataOrg: '343', espn: '377', theSportsDb: '133631', elvidge: 'Middlesbrough' }
  },
  team_coventry: {
    canonicalId: 'team_coventry',
    canonicalName: 'Coventry City FC',
    shortName: 'Coventry',
    tla: 'COV',
    competitionCode: 'ELC',
    crestUrl: 'https://crests.football-data.org/1076.png',
    venueName: 'Coventry Building Society Arena',
    aliases: ['coventry', 'coventry city', 'coventry city fc', 'the sky blues'],
    providerIds: { footballDataCoUk: 'Coventry', footballDataOrg: '1076', espn: '385', theSportsDb: '133632', elvidge: 'Coventry City' }
  },
  team_bristol_city: {
    canonicalId: 'team_bristol_city',
    canonicalName: 'Bristol City FC',
    shortName: 'Bristol City',
    tla: 'BRC',
    competitionCode: 'ELC',
    crestUrl: 'https://crests.football-data.org/387.png',
    venueName: 'Ashton Gate',
    aliases: ['bristol city', 'bristol city fc', 'the robins'],
    providerIds: { footballDataCoUk: 'Bristol City', footballDataOrg: '387', espn: '389', theSportsDb: '133633', elvidge: 'Bristol City' }
  },
  team_millwall: {
    canonicalId: 'team_millwall',
    canonicalName: 'Millwall FC',
    shortName: 'Millwall',
    tla: 'MIL',
    competitionCode: 'ELC',
    crestUrl: 'https://crests.football-data.org/384.png',
    venueName: 'The Den',
    aliases: ['millwall', 'millwall fc', 'the lions'],
    providerIds: { footballDataCoUk: 'Millwall', footballDataOrg: '384', espn: '390', theSportsDb: '133634', elvidge: 'Millwall' }
  },
  team_blackburn: {
    canonicalId: 'team_blackburn',
    canonicalName: 'Blackburn Rovers FC',
    shortName: 'Blackburn',
    tla: 'BLA',
    competitionCode: 'ELC',
    crestUrl: 'https://crests.football-data.org/59.png',
    venueName: 'Ewood Park',
    aliases: ['blackburn', 'blackburn rovers', 'blackburn rovers fc', 'rovers'],
    providerIds: { footballDataCoUk: 'Blackburn', footballDataOrg: '59', espn: '365', theSportsDb: '133635', elvidge: 'Blackburn Rovers' }
  },
  team_swansea: {
    canonicalId: 'team_swansea',
    canonicalName: 'Swansea City AFC',
    shortName: 'Swansea',
    tla: 'SWA',
    competitionCode: 'ELC',
    crestUrl: 'https://crests.football-data.org/72.png',
    venueName: '.com Stadium',
    aliases: ['swansea', 'swansea city', 'swansea city afc', 'the swans'],
    providerIds: { footballDataCoUk: 'Swansea', footballDataOrg: '72', espn: '386', theSportsDb: '133636', elvidge: 'Swansea City' }
  },
  team_stoke: {
    canonicalId: 'team_stoke',
    canonicalName: 'Stoke City FC',
    shortName: 'Stoke',
    tla: 'STO',
    competitionCode: 'ELC',
    crestUrl: 'https://crests.football-data.org/70.png',
    venueName: 'bet365 Stadium',
    aliases: ['stoke', 'stoke city', 'stoke city fc', 'the potters', 'team_stokecity', 'team_stoke', 'scfc'],
    providerIds: { footballDataCoUk: 'Stoke', footballDataOrg: '70', espn: '378', theSportsDb: '133637', elvidge: 'Stoke City' }
  },
  team_hull: {
    canonicalId: 'team_hull',
    canonicalName: 'Hull City AFC',
    shortName: 'Hull',
    tla: 'HUL',
    competitionCode: 'ELC',
    crestUrl: 'https://crests.football-data.org/322.png',
    venueName: 'MKM Stadium',
    aliases: ['hull', 'hull city', 'hull city afc', 'the tigers'],
    providerIds: { footballDataCoUk: 'Hull', footballDataOrg: '322', espn: '391', theSportsDb: '133638', elvidge: 'Hull City' }
  },
  team_qpr: {
    canonicalId: 'team_qpr',
    canonicalName: 'Queens Park Rangers FC',
    shortName: 'QPR',
    tla: 'QPR',
    competitionCode: 'ELC',
    crestUrl: 'https://crests.football-data.org/69.png',
    venueName: 'Loftus Road',
    aliases: ['qpr', 'queens park rangers', 'queens park rangers fc'],
    providerIds: { footballDataCoUk: 'QPR', footballDataOrg: '69', espn: '392', theSportsDb: '133639', elvidge: 'Queens Park Rangers' }
  },
  team_preston: {
    canonicalId: 'team_preston',
    canonicalName: 'Preston North End FC',
    shortName: 'Preston',
    tla: 'PNE',
    competitionCode: 'ELC',
    crestUrl: 'https://crests.football-data.org/1081.png',
    venueName: 'Deepdale',
    aliases: ['preston', 'preston north end', 'preston north end fc', 'pne', 'team_preston', 'team_prestonnorthend'],
    providerIds: { footballDataCoUk: 'Preston', footballDataOrg: '1081', espn: '394', theSportsDb: '133640', elvidge: 'Preston North End' }
  },
  team_derby: {
    canonicalId: 'team_derby',
    canonicalName: 'Derby County FC',
    shortName: 'Derby',
    tla: 'DER',
    competitionCode: 'ELC',
    crestUrl: 'https://crests.football-data.org/342.png',
    venueName: 'Pride Park',
    aliases: ['derby', 'derby county', 'derby county fc', 'the rams'],
    providerIds: { footballDataCoUk: 'Derby', footballDataOrg: '342', espn: '372', theSportsDb: '133641', elvidge: 'Derby County' }
  },
  team_oxford_utd: {
    canonicalId: 'team_oxford_utd',
    canonicalName: 'Oxford United FC',
    shortName: 'Oxford United',
    tla: 'OXF',
    competitionCode: 'ELC',
    crestUrl: 'https://a.espncdn.com/i/teamlogos/soccer/500/311.png',
    venueName: 'Kassam Stadium',
    aliases: ['oxford', 'oxford united', 'oxford utd', 'oxford united fc'],
    providerIds: { footballDataCoUk: 'Oxford', footballDataOrg: '1082', espn: '311', theSportsDb: '133642', elvidge: 'Oxford United' }
  },
  team_portsmouth: {
    canonicalId: 'team_portsmouth',
    canonicalName: 'Portsmouth FC',
    shortName: 'Portsmouth',
    tla: 'POR',
    competitionCode: 'ELC',
    crestUrl: 'https://crests.football-data.org/325.png',
    venueName: 'Fratton Park',
    aliases: ['portsmouth', 'portsmouth fc', 'pompey'],
    providerIds: { footballDataCoUk: 'Portsmouth', footballDataOrg: '325', espn: '374', theSportsDb: '133643', elvidge: 'Portsmouth' }
  },
  team_cardiff: {
    canonicalId: 'team_cardiff',
    canonicalName: 'Cardiff City FC',
    shortName: 'Cardiff',
    tla: 'CAR',
    competitionCode: 'ELC',
    crestUrl: 'https://a.espncdn.com/i/teamlogos/soccer/500/347.png',
    venueName: 'Cardiff City Stadium',
    aliases: ['cardiff', 'cardiff city', 'cardiff city fc', 'the bluebirds'],
    providerIds: { footballDataCoUk: 'Cardiff', footballDataOrg: '715', espn: '347', theSportsDb: '133644', elvidge: 'Cardiff City' }
  },
  team_plymouth: {
    canonicalId: 'team_plymouth',
    canonicalName: 'Plymouth Argyle FC',
    shortName: 'Plymouth',
    tla: 'PLY',
    competitionCode: 'ELC',
    crestUrl: 'https://crests.football-data.org/1138.png',
    venueName: 'Home Park',
    aliases: ['plymouth', 'plymouth argyle', 'plymouth argyle fc', 'the pilgrims'],
    providerIds: { footballDataCoUk: 'Plymouth', footballDataOrg: '1138', espn: '307', theSportsDb: '133645', elvidge: 'Plymouth Argyle' }
  },
  // ==========================================
  // LEAGUE ONE & TWO CANONICAL CLUBS (E2, E3)
  // ==========================================
  team_lincoln: {
    canonicalId: 'team_lincoln',
    canonicalName: 'Lincoln City FC',
    shortName: 'Lincoln',
    tla: 'LCN',
    competitionCode: 'E2',
    crestUrl: 'https://a.espncdn.com/i/teamlogos/soccer/500/314.png',
    venueName: 'LNER Stadium',
    aliases: ['lincoln', 'lincoln city', 'lincoln city fc', 'the imps', 'lcn', 'team_lincoln', 'team_lincolncity'],
    providerIds: { footballDataCoUk: 'Lincoln', espn: '314', theSportsDb: '133648', elvidge: 'Lincoln City' }
  },
  team_afc_wimbledon: {
    canonicalId: 'team_afc_wimbledon',
    canonicalName: 'AFC Wimbledon',
    shortName: 'Wimbledon',
    tla: 'WIM',
    competitionCode: 'E3',
    crestUrl: 'https://crests.football-data.org/1077.png',
    venueName: 'Plough Lane',
    aliases: ['afc wimbledon', 'wimbledon', 'the dons', 'team_afc_wimbledon'],
    providerIds: { footballDataCoUk: 'AFC Wimbledon', elvidge: 'AFC Wimbledon' }
  },
  team_accrington: {
    canonicalId: 'team_accrington',
    canonicalName: 'Accrington Stanley FC',
    shortName: 'Accrington',
    tla: 'ACC',
    competitionCode: 'E3',
    crestUrl: 'https://crests.football-data.org/1078.png',
    venueName: 'Crown Ground',
    aliases: ['accrington stanley', 'accrington stanley fc', 'accrington', 'stanley', 'team_accrington'],
    providerIds: { footballDataCoUk: 'Accrington', elvidge: 'Accrington Stanley' }
  },
  team_barnet: {
    canonicalId: 'team_barnet',
    canonicalName: 'Barnet FC',
    shortName: 'Barnet',
    tla: 'BAR',
    competitionCode: 'E3',
    crestUrl: '',
    venueName: 'The Hive Stadium',
    aliases: ['barnet', 'barnet fc', 'the bees', 'team_barnet'],
    providerIds: { footballDataCoUk: 'Barnet', elvidge: 'Barnet' }
  },
  team_barnsley: {
    canonicalId: 'team_barnsley',
    canonicalName: 'Barnsley FC',
    shortName: 'Barnsley',
    tla: 'BTY',
    competitionCode: 'E2',
    crestUrl: 'https://a.espncdn.com/i/teamlogos/soccer/500/397.png',
    venueName: 'Oakwell',
    aliases: ['barnsley', 'barnsley fc', 'the tykes', 'team_barnsley'],
    providerIds: { footballDataCoUk: 'Barnsley', espn: '397', elvidge: 'Barnsley' }
  },
  team_barrow: {
    canonicalId: 'team_barrow',
    canonicalName: 'Barrow AFC',
    shortName: 'Barrow',
    tla: 'BRW',
    competitionCode: 'E3',
    crestUrl: '',
    venueName: 'Holker Street',
    aliases: ['barrow', 'barrow afc', 'the bluebirds', 'team_barrow'],
    providerIds: { footballDataCoUk: 'Barrow', elvidge: 'Barrow' }
  },
  team_birmingham: {
    canonicalId: 'team_birmingham',
    canonicalName: 'Birmingham City FC',
    shortName: 'Birmingham',
    tla: 'BIR',
    competitionCode: 'E2',
    crestUrl: 'https://crests.football-data.org/332.png',
    venueName: "St Andrew's",
    aliases: ['birmingham', 'birmingham city', 'birmingham city fc', 'blues', 'team_birmingham'],
    providerIds: { footballDataCoUk: 'Birmingham', footballDataOrg: '332', espn: '392', elvidge: 'Birmingham City' }
  },
  team_blackpool: {
    canonicalId: 'team_blackpool',
    canonicalName: 'Blackpool FC',
    shortName: 'Blackpool',
    tla: 'BLP',
    competitionCode: 'E2',
    crestUrl: 'https://crests.football-data.org/336.png',
    venueName: 'Bloomfield Road',
    aliases: ['blackpool', 'blackpool fc', 'the seasiders', 'team_blackpool'],
    providerIds: { footballDataCoUk: 'Blackpool', footballDataOrg: '336', espn: '346', elvidge: 'Blackpool' }
  },
  team_bolton: {
    canonicalId: 'team_bolton',
    canonicalName: 'Bolton Wanderers FC',
    shortName: 'Bolton',
    tla: 'BOL',
    competitionCode: 'E2',
    crestUrl: 'https://a.espncdn.com/i/teamlogos/soccer/500/358.png',
    venueName: 'Toughsheet Community Stadium',
    aliases: ['bolton', 'bolton wanderers', 'bolton wanderers fc', 'the trotters', 'team_bolton'],
    providerIds: { footballDataCoUk: 'Bolton', espn: '358', elvidge: 'Bolton Wanderers' }
  },
  team_bradford: {
    canonicalId: 'team_bradford',
    canonicalName: 'Bradford City AFC',
    shortName: 'Bradford',
    tla: 'BRA',
    competitionCode: 'E3',
    crestUrl: 'https://crests.football-data.org/1079.png',
    venueName: 'Valley Parade',
    aliases: ['bradford', 'bradford city', 'bradford city afc', 'the bantams', 'team_bradford'],
    providerIds: { footballDataCoUk: 'Bradford', elvidge: 'Bradford City' }
  },
  team_bristol_rovers: {
    canonicalId: 'team_bristol_rovers',
    canonicalName: 'Bristol Rovers FC',
    shortName: 'Bristol Rovers',
    tla: 'BRR',
    competitionCode: 'E2',
    crestUrl: 'https://crests.football-data.org/1080.png',
    venueName: 'Memorial Stadium',
    aliases: ['bristol rovers', 'bristol rvs', 'bristol rovers fc', 'the pirates', 'team_bristol_rovers'],
    providerIds: { footballDataCoUk: 'Bristol Rvs', elvidge: 'Bristol Rovers' }
  },
  team_bromley: {
    canonicalId: 'team_bromley',
    canonicalName: 'Bromley FC',
    shortName: 'Bromley',
    tla: 'BRO',
    competitionCode: 'E3',
    crestUrl: '',
    venueName: 'Hayes Lane',
    aliases: ['bromley', 'bromley fc', 'the ravens', 'team_bromley'],
    providerIds: { footballDataCoUk: 'Bromley', elvidge: 'Bromley' }
  },
  team_burton: {
    canonicalId: 'team_burton',
    canonicalName: 'Burton Albion FC',
    shortName: 'Burton',
    tla: 'BUR',
    competitionCode: 'E2',
    crestUrl: 'https://crests.football-data.org/1072.png',
    venueName: 'Pirelli Stadium',
    aliases: ['burton', 'burton albion', 'burton albion fc', 'the brewers', 'team_burton'],
    providerIds: { footballDataCoUk: 'Burton', footballDataOrg: '1072', espn: '2567', elvidge: 'Burton Albion' }
  },
  team_cambridge: {
    canonicalId: 'team_cambridge',
    canonicalName: 'Cambridge United FC',
    shortName: 'Cambridge',
    tla: 'CAM',
    competitionCode: 'E2',
    crestUrl: 'https://a.espncdn.com/i/teamlogos/soccer/500/351.png',
    venueName: 'Abbey Stadium',
    aliases: ['cambridge', 'cambridge united', 'cambridge utd', "the u's", 'team_cambridge'],
    providerIds: { footballDataCoUk: 'Cambridge', espn: '351', elvidge: 'Cambridge United' }
  },
  team_carlisle: {
    canonicalId: 'team_carlisle',
    canonicalName: 'Carlisle United FC',
    shortName: 'Carlisle',
    tla: 'CRL',
    competitionCode: 'E3',
    crestUrl: 'https://crests.football-data.org/1086.png',
    venueName: 'Brunton Park',
    aliases: ['carlisle', 'carlisle united', 'carlisle utd', 'the cumbrians', 'team_carlisle'],
    providerIds: { footballDataCoUk: 'Carlisle', elvidge: 'Carlisle United' }
  },
  team_charlton: {
    canonicalId: 'team_charlton',
    canonicalName: 'Charlton Athletic FC',
    shortName: 'Charlton',
    tla: 'CHA',
    competitionCode: 'E2',
    crestUrl: 'https://crests.football-data.org/348.png',
    venueName: 'The Valley',
    aliases: ['charlton', 'charlton athletic', 'charlton athletic fc', 'the addicks', 'team_charlton'],
    providerIds: { footballDataCoUk: 'Charlton', elvidge: 'Charlton Athletic' }
  },
  team_cheltenham: {
    canonicalId: 'team_cheltenham',
    canonicalName: 'Cheltenham Town FC',
    shortName: 'Cheltenham',
    tla: 'CHL',
    competitionCode: 'E3',
    crestUrl: 'https://crests.football-data.org/1087.png',
    venueName: 'Whaddon Road',
    aliases: ['cheltenham', 'cheltenham town', 'cheltenham town fc', 'the robins', 'team_cheltenham'],
    providerIds: { footballDataCoUk: 'Cheltenham', elvidge: 'Cheltenham Town' }
  },
  team_chesterfield: {
    canonicalId: 'team_chesterfield',
    canonicalName: 'Chesterfield FC',
    shortName: 'Chesterfield',
    tla: 'CHF',
    competitionCode: 'E3',
    crestUrl: '',
    venueName: 'SMH Group Stadium',
    aliases: ['chesterfield', 'chesterfield fc', 'the spireites', 'team_chesterfield'],
    providerIds: { footballDataCoUk: 'Chesterfield', elvidge: 'Chesterfield' }
  },
  team_colchester: {
    canonicalId: 'team_colchester',
    canonicalName: 'Colchester United FC',
    shortName: 'Colchester',
    tla: 'COL',
    competitionCode: 'E3',
    crestUrl: 'https://crests.football-data.org/1088.png',
    venueName: 'Colchester Community Stadium',
    aliases: ['colchester', 'colchester united', "the u's", 'team_colchester'],
    providerIds: { footballDataCoUk: 'Colchester', elvidge: 'Colchester United' }
  },
  team_crawley: {
    canonicalId: 'team_crawley',
    canonicalName: 'Crawley Town FC',
    shortName: 'Crawley Town',
    tla: 'CRA',
    competitionCode: 'E2',
    crestUrl: 'https://a.espncdn.com/i/teamlogos/soccer/500/2594.png',
    venueName: 'Broadfield Stadium',
    aliases: ['crawley', 'crawley town', 'crawley town fc', 'team_crawley'],
    providerIds: { footballDataCoUk: 'Crawley Town', espn: '2594', elvidge: 'Crawley Town' }
  },
  team_crewe: {
    canonicalId: 'team_crewe',
    canonicalName: 'Crewe Alexandra FC',
    shortName: 'Crewe',
    tla: 'CRE',
    competitionCode: 'E3',
    crestUrl: 'https://a.espncdn.com/i/teamlogos/soccer/500/396.png',
    venueName: 'Gresty Road',
    aliases: ['crewe', 'crewe alexandra', 'crewe alexandra fc', 'the railwaymen', 'team_crewe'],
    providerIds: { footballDataCoUk: 'Crewe', espn: '396', elvidge: 'Crewe Alexandra' }
  },
  team_doncaster: {
    canonicalId: 'team_doncaster',
    canonicalName: 'Doncaster Rovers FC',
    shortName: 'Doncaster',
    tla: 'DON',
    competitionCode: 'E3',
    crestUrl: 'https://a.espncdn.com/i/teamlogos/soccer/500/279.png',
    venueName: 'Eco-Power Stadium',
    aliases: ['doncaster', 'doncaster rovers', 'doncaster rovers fc', 'donny', 'team_doncaster'],
    providerIds: { footballDataCoUk: 'Doncaster', espn: '279', elvidge: 'Doncaster Rovers' }
  },
  team_exeter: {
    canonicalId: 'team_exeter',
    canonicalName: 'Exeter City FC',
    shortName: 'Exeter',
    tla: 'EXE',
    competitionCode: 'E2',
    crestUrl: 'https://a.espncdn.com/i/teamlogos/soccer/500/324.png',
    venueName: 'St James Park',
    aliases: ['exeter', 'exeter city', 'exeter city fc', 'the grecians', 'team_exeter'],
    providerIds: { footballDataCoUk: 'Exeter', espn: '324', elvidge: 'Exeter City' }
  },
  team_fleetwood: {
    canonicalId: 'team_fleetwood',
    canonicalName: 'Fleetwood Town FC',
    shortName: 'Fleetwood Town',
    tla: 'FLE',
    competitionCode: 'E3',
    crestUrl: 'https://a.espncdn.com/i/teamlogos/soccer/500/3891.png',
    venueName: 'Highbury Stadium',
    aliases: ['fleetwood', 'fleetwood town', 'fleetwood town fc', 'the cod army', 'team_fleetwood'],
    providerIds: { footballDataCoUk: 'Fleetwood Town', espn: '3891', elvidge: 'Fleetwood Town' }
  },
  team_forest_green: {
    canonicalId: 'team_forest_green',
    canonicalName: 'Forest Green Rovers FC',
    shortName: 'Forest Green',
    tla: 'FGR',
    competitionCode: 'E3',
    crestUrl: '',
    venueName: 'The New Lawn',
    aliases: ['forest green', 'forest green rovers', 'fgr', 'team_forest_green'],
    providerIds: { footballDataCoUk: 'Forest Green', elvidge: 'Forest Green Rovers' }
  },
  team_gillingham: {
    canonicalId: 'team_gillingham',
    canonicalName: 'Gillingham FC',
    shortName: 'Gillingham',
    tla: 'GIL',
    competitionCode: 'E3',
    crestUrl: 'https://a.espncdn.com/i/teamlogos/soccer/500/389.png',
    venueName: 'Priestfield Stadium',
    aliases: ['gillingham', 'gillingham fc', 'the gills', 'team_gillingham'],
    providerIds: { footballDataCoUk: 'Gillingham', espn: '389', elvidge: 'Gillingham' }
  },
  team_grimsby: {
    canonicalId: 'team_grimsby',
    canonicalName: 'Grimsby Town FC',
    shortName: 'Grimsby',
    tla: 'GRI',
    competitionCode: 'E3',
    crestUrl: 'https://a.espncdn.com/i/teamlogos/soccer/500/386.png',
    venueName: 'Blundell Park',
    aliases: ['grimsby', 'grimsby town', 'grimsby town fc', 'the mariners', 'team_grimsby'],
    providerIds: { footballDataCoUk: 'Grimsby', espn: '386', elvidge: 'Grimsby Town' }
  },
  team_harrogate: {
    canonicalId: 'team_harrogate',
    canonicalName: 'Harrogate Town AFC',
    shortName: 'Harrogate',
    tla: 'HAR',
    competitionCode: 'E3',
    crestUrl: '',
    venueName: 'Wetherby Road',
    aliases: ['harrogate', 'harrogate town', 'harrogate town afc', 'team_harrogate'],
    providerIds: { footballDataCoUk: 'Harrogate', elvidge: 'Harrogate Town' }
  },
  team_huddersfield: {
    canonicalId: 'team_huddersfield',
    canonicalName: 'Huddersfield Town FC',
    shortName: 'Huddersfield',
    tla: 'HUD',
    competitionCode: 'E2',
    crestUrl: 'https://crests.football-data.org/394.png',
    venueName: "John Smith's Stadium",
    aliases: ['huddersfield', 'huddersfield town', 'the terriers', 'team_huddersfield'],
    providerIds: { footballDataCoUk: 'Huddersfield', elvidge: 'Huddersfield Town' }
  },
  team_leyton_orient: {
    canonicalId: 'team_leyton_orient',
    canonicalName: 'Leyton Orient FC',
    shortName: 'Leyton Orient',
    tla: 'LEY',
    competitionCode: 'E2',
    crestUrl: 'https://a.espncdn.com/i/teamlogos/soccer/500/309.png',
    venueName: 'Brisbane Road',
    aliases: ['leyton orient', 'leyton orient fc', "the o's", 'team_leyton_orient'],
    providerIds: { footballDataCoUk: 'Leyton Orient', espn: '309', elvidge: 'Leyton Orient' }
  },
  team_mansfield: {
    canonicalId: 'team_mansfield',
    canonicalName: 'Mansfield Town FC',
    shortName: 'Mansfield',
    tla: 'MAN',
    competitionCode: 'E2',
    crestUrl: 'https://crests.football-data.org/1097.png',
    venueName: 'Field Mill',
    aliases: ['mansfield', 'mansfield town', 'mansfield town fc', 'the stags', 'team_mansfield'],
    providerIds: { footballDataCoUk: 'Mansfield', elvidge: 'Mansfield Town' }
  },
  team_mk_dons: {
    canonicalId: 'team_mk_dons',
    canonicalName: 'Milton Keynes Dons FC',
    shortName: 'MK Dons',
    tla: 'MKD',
    competitionCode: 'E3',
    crestUrl: 'https://a.espncdn.com/i/teamlogos/soccer/500/390.png',
    venueName: 'Stadium MK',
    aliases: ['mk dons', 'milton keynes dons', 'milton keynes dons fc', 'team_mk_dons'],
    providerIds: { footballDataCoUk: 'Milton Keynes Dons', espn: '390', elvidge: 'Milton Keynes Dons' }
  },
  team_morecambe: {
    canonicalId: 'team_morecambe',
    canonicalName: 'Morecambe FC',
    shortName: 'Morecambe',
    tla: 'MOR',
    competitionCode: 'E3',
    crestUrl: '',
    venueName: 'Mazuma Mobile Stadium',
    aliases: ['morecambe', 'morecambe fc', 'the shrimps', 'team_morecambe'],
    providerIds: { footballDataCoUk: 'Morecambe', elvidge: 'Morecambe' }
  },
  team_newport: {
    canonicalId: 'team_newport',
    canonicalName: 'Newport County AFC',
    shortName: 'Newport County',
    tla: 'NEW',
    competitionCode: 'E3',
    crestUrl: 'https://crests.football-data.org/1100.png',
    venueName: 'Rodney Parade',
    aliases: ['newport county', 'newport', 'the exiles', 'team_newport'],
    providerIds: { footballDataCoUk: 'Newport County', elvidge: 'Newport County' }
  },
  team_northampton: {
    canonicalId: 'team_northampton',
    canonicalName: 'Northampton Town FC',
    shortName: 'Northampton',
    tla: 'NOR',
    competitionCode: 'E2',
    crestUrl: 'https://a.espncdn.com/i/teamlogos/soccer/500/353.png',
    venueName: 'Sixfields Stadium',
    aliases: ['northampton', 'northampton town', 'the cobblers', 'team_northampton'],
    providerIds: { footballDataCoUk: 'Northampton', espn: '353', elvidge: 'Northampton Town' }
  },
  team_notts_county: {
    canonicalId: 'team_notts_county',
    canonicalName: 'Notts County FC',
    shortName: 'Notts County',
    tla: 'NTC',
    competitionCode: 'E3',
    crestUrl: 'https://a.espncdn.com/i/teamlogos/soccer/500/340.png',
    venueName: 'Meadow Lane',
    aliases: ['notts county', 'notts county fc', 'the maggies', 'team_notts_county'],
    providerIds: { footballDataCoUk: 'Notts County', espn: '340', elvidge: 'Notts County' }
  },
  team_oldham: {
    canonicalId: 'team_oldham',
    canonicalName: 'Oldham Athletic AFC',
    shortName: 'Oldham',
    tla: 'OLD',
    competitionCode: 'E3',
    crestUrl: '',
    venueName: 'Boundary Park',
    aliases: ['oldham', 'oldham athletic', 'the latics', 'team_oldham'],
    providerIds: { footballDataCoUk: 'Oldham', elvidge: 'Oldham Athletic' }
  },
  team_peterborough: {
    canonicalId: 'team_peterborough',
    canonicalName: 'Peterborough United FC',
    shortName: 'Peterborough',
    tla: 'PET',
    competitionCode: 'E2',
    crestUrl: 'https://crests.football-data.org/1103.png',
    venueName: 'London Road',
    aliases: ['peterboro', 'peterborough', 'peterborough united', 'the posh', 'team_peterborough'],
    providerIds: { footballDataCoUk: 'Peterboro', elvidge: 'Peterborough United' }
  },
  team_port_vale: {
    canonicalId: 'team_port_vale',
    canonicalName: 'Port Vale FC',
    shortName: 'Port Vale',
    tla: 'PVL',
    competitionCode: 'E3',
    crestUrl: 'https://a.espncdn.com/i/teamlogos/soccer/500/348.png',
    venueName: 'Vale Park',
    aliases: ['port vale', 'port vale fc', 'the valiants', 'team_port_vale'],
    providerIds: { footballDataCoUk: 'Port Vale', espn: '348', elvidge: 'Port Vale' }
  },
  team_reading: {
    canonicalId: 'team_reading',
    canonicalName: 'Reading FC',
    shortName: 'Reading',
    tla: 'REA',
    competitionCode: 'E2',
    crestUrl: 'https://crests.football-data.org/355.png',
    venueName: 'Madejski Stadium',
    aliases: ['reading', 'reading fc', 'the royals', 'team_reading'],
    providerIds: { footballDataCoUk: 'Reading', elvidge: 'Reading' }
  },
  team_rochdale: {
    canonicalId: 'team_rochdale',
    canonicalName: 'Rochdale AFC',
    shortName: 'Rochdale',
    tla: 'ROC',
    competitionCode: 'E3',
    crestUrl: '',
    venueName: 'Spotland Stadium',
    aliases: ['rochdale', 'rochdale afc', 'dale', 'team_rochdale'],
    providerIds: { footballDataCoUk: 'Rochdale', elvidge: 'Rochdale' }
  },
  team_rotherham: {
    canonicalId: 'team_rotherham',
    canonicalName: 'Rotherham United FC',
    shortName: 'Rotherham',
    tla: 'ROT',
    competitionCode: 'E2',
    crestUrl: 'https://crests.football-data.org/385.png',
    venueName: 'New York Stadium',
    aliases: ['rotherham', 'rotherham united', 'the millers', 'team_rotherham'],
    providerIds: { footballDataCoUk: 'Rotherham', footballDataOrg: '385', espn: '402', elvidge: 'Rotherham United' }
  },
  team_salford: {
    canonicalId: 'team_salford',
    canonicalName: 'Salford City FC',
    shortName: 'Salford',
    tla: 'SAL',
    competitionCode: 'E3',
    crestUrl: '',
    venueName: 'Moor Lane',
    aliases: ['salford', 'salford city', 'salford city fc', 'the ammies', 'team_salford'],
    providerIds: { footballDataCoUk: 'Salford', elvidge: 'Salford City' }
  },
  team_shrewsbury: {
    canonicalId: 'team_shrewsbury',
    canonicalName: 'Shrewsbury Town FC',
    shortName: 'Shrewsbury',
    tla: 'SHR',
    competitionCode: 'E2',
    crestUrl: 'https://crests.football-data.org/1106.png',
    venueName: 'New Meadow',
    aliases: ['shrewsbury', 'shrewsbury town', 'salop', 'team_shrewsbury'],
    providerIds: { footballDataCoUk: 'Shrewsbury', elvidge: 'Shrewsbury Town' }
  },
  team_stevenage: {
    canonicalId: 'team_stevenage',
    canonicalName: 'Stevenage FC',
    shortName: 'Stevenage',
    tla: 'STE',
    competitionCode: 'E2',
    crestUrl: 'https://crests.football-data.org/1107.png',
    venueName: 'Broadhall Way',
    aliases: ['stevenage', 'stevenage fc', 'the boro', 'team_stevenage'],
    providerIds: { footballDataCoUk: 'Stevenage', elvidge: 'Stevenage' }
  },
  team_stockport: {
    canonicalId: 'team_stockport',
    canonicalName: 'Stockport County FC',
    shortName: 'Stockport',
    tla: 'STK',
    competitionCode: 'E2',
    crestUrl: 'https://crests.football-data.org/1108.png',
    venueName: 'Edgeley Park',
    aliases: ['stockport', 'stockport county', 'the hatters', 'team_stockport'],
    providerIds: { footballDataCoUk: 'Stockport', elvidge: 'Stockport County' }
  },
  team_sutton: {
    canonicalId: 'team_sutton',
    canonicalName: 'Sutton United FC',
    shortName: 'Sutton',
    tla: 'SUT',
    competitionCode: 'E3',
    crestUrl: '',
    venueName: 'Gander Green Lane',
    aliases: ['sutton', 'sutton united', 'the us', 'team_sutton'],
    providerIds: { footballDataCoUk: 'Sutton', elvidge: 'Sutton United' }
  },
  team_swindon: {
    canonicalId: 'team_swindon',
    canonicalName: 'Swindon Town FC',
    shortName: 'Swindon',
    tla: 'SWI',
    competitionCode: 'E3',
    crestUrl: 'https://crests.football-data.org/1109.png',
    venueName: 'County Ground',
    aliases: ['swindon', 'swindon town', 'the robins', 'team_swindon'],
    providerIds: { footballDataCoUk: 'Swindon', elvidge: 'Swindon Town' }
  },
  team_tranmere: {
    canonicalId: 'team_tranmere',
    canonicalName: 'Tranmere Rovers FC',
    shortName: 'Tranmere',
    tla: 'TRA',
    competitionCode: 'E3',
    crestUrl: 'https://crests.football-data.org/1110.png',
    venueName: 'Prenton Park',
    aliases: ['tranmere', 'tranmere rovers', 'the super white army', 'team_tranmere'],
    providerIds: { footballDataCoUk: 'Tranmere', elvidge: 'Tranmere Rovers' }
  },
  team_walsall: {
    canonicalId: 'team_walsall',
    canonicalName: 'Walsall FC',
    shortName: 'Walsall',
    tla: 'WAL',
    competitionCode: 'E3',
    crestUrl: 'https://a.espncdn.com/i/teamlogos/soccer/500/401.png',
    venueName: 'Bescot Stadium',
    aliases: ['walsall', 'walsall fc', 'the saddlers', 'team_walsall'],
    providerIds: { footballDataCoUk: 'Walsall', espn: '401', elvidge: 'Walsall' }
  },
  team_wigan: {
    canonicalId: 'team_wigan',
    canonicalName: 'Wigan Athletic FC',
    shortName: 'Wigan',
    tla: 'WIG',
    competitionCode: 'E2',
    crestUrl: 'https://a.espncdn.com/i/teamlogos/soccer/500/350.png',
    venueName: 'DW Stadium',
    aliases: ['wigan', 'wigan athletic', 'the latics', 'team_wigan'],
    providerIds: { footballDataCoUk: 'Wigan', espn: '350', elvidge: 'Wigan Athletic' }
  },
  team_wrexham: {
    canonicalId: 'team_wrexham',
    canonicalName: 'Wrexham AFC',
    shortName: 'Wrexham',
    tla: 'WXM',
    competitionCode: 'E2',
    crestUrl: 'https://a.espncdn.com/i/teamlogos/soccer/500/352.png',
    venueName: 'Racecourse Ground',
    aliases: ['wrexham', 'wrexham afc', 'the red dragons', 'team_wrexham'],
    providerIds: { footballDataCoUk: 'Wrexham', espn: '352', elvidge: 'Wrexham' }
  },
  team_wycombe: {
    canonicalId: 'team_wycombe',
    canonicalName: 'Wycombe Wanderers FC',
    shortName: 'Wycombe',
    tla: 'WYC',
    competitionCode: 'E2',
    crestUrl: 'https://crests.football-data.org/1112.png',
    venueName: 'Adams Park',
    aliases: ['wycombe', 'wycombe wanderers', 'the chairboys', 'team_wycombe'],
    providerIds: { footballDataCoUk: 'Wycombe', elvidge: 'Wycombe Wanderers' }
  },
  team_york: {
    canonicalId: 'team_york',
    canonicalName: 'York City FC',
    shortName: 'York',
    tla: 'YOR',
    competitionCode: 'E3',
    crestUrl: '',
    venueName: 'York Community Stadium',
    aliases: ['york', 'york city', 'the minstermen', 'team_york'],
    providerIds: { footballDataCoUk: 'York', elvidge: 'York City' }
  },


  // ==========================================
  // BUNDESLIGA (BL1)
  // ==========================================
  team_koln: {
    canonicalId: 'team_koln',
    canonicalName: '1. FC Köln',
    shortName: 'FC Köln',
    tla: 'KOE',
    competitionCode: 'BL1',
    crestUrl: 'https://crests.football-data.org/1.png',
    venueName: 'RheinEnergieStadion',
    aliases: ['fc koln', 'fc cologne', '1. fc koln', '1. fc köln', 'cologne', 'koln', 'köln', '1 fc koln', 'team_koln'],
    providerIds: { footballDataCoUk: 'FC Koln', footballDataOrg: '1', espn: '122', theSportsDb: '133653', elvidge: 'FC Koln' }
  },
  team_bayern: {
    canonicalId: 'team_bayern',
    canonicalName: 'FC Bayern München',
    shortName: 'Bayern',
    tla: 'FCB',
    competitionCode: 'BL1',
    crestUrl: 'https://crests.football-data.org/5.png',
    venueName: 'Allianz Arena',
    aliases: ['fc bayern munchen', 'fc bayern münchen', 'bayern munich', 'bayern munchen', 'bayern', 'fcb'],
    providerIds: { footballDataCoUk: 'Bayern Munich', footballDataOrg: '5', espn: '132', theSportsDb: '133739' }
  },
  team_leverkusen: {
    canonicalId: 'team_leverkusen',
    canonicalName: 'Bayer 04 Leverkusen',
    shortName: 'Leverkusen',
    tla: 'B04',
    competitionCode: 'BL1',
    crestUrl: 'https://crests.football-data.org/3.png',
    venueName: 'BayArena',
    aliases: ['bayer 04 leverkusen', 'bayer leverkusen', 'leverkusen', 'b04'],
    providerIds: { footballDataCoUk: 'Leverkusen', footballDataOrg: '3', espn: '131', theSportsDb: '133742' }
  },
  team_dortmund: {
    canonicalId: 'team_dortmund',
    canonicalName: 'Borussia Dortmund',
    shortName: 'Dortmund',
    tla: 'BVB',
    competitionCode: 'BL1',
    crestUrl: 'https://crests.football-data.org/4.png',
    venueName: 'Signal Iduna Park',
    aliases: ['borussia dortmund', 'dortmund', 'bvb'],
    providerIds: { footballDataCoUk: 'Dortmund', footballDataOrg: '4', espn: '124', theSportsDb: '133743' }
  },
  team_leipzig: {
    canonicalId: 'team_leipzig',
    canonicalName: 'RB Leipzig',
    shortName: 'RB Leipzig',
    tla: 'RBL',
    competitionCode: 'BL1',
    crestUrl: 'https://crests.football-data.org/721.png',
    venueName: 'Red Bull Arena',
    aliases: ['rb leipzig', 'leipzig', 'rbl'],
    providerIds: { footballDataCoUk: 'RB Leipzig', footballDataOrg: '721', espn: '11420', theSportsDb: '133744' }
  },
  team_frankfurt: {
    canonicalId: 'team_frankfurt',
    canonicalName: 'Eintracht Frankfurt',
    shortName: 'Frankfurt',
    tla: 'SGE',
    competitionCode: 'BL1',
    crestUrl: 'https://crests.football-data.org/19.png',
    venueName: 'Deutsche Bank Park',
    aliases: ['eintracht frankfurt', 'frankfurt', 'sge'],
    providerIds: { footballDataCoUk: 'Ein Frankfurt', footballDataOrg: '19', espn: '125', theSportsDb: '133745' }
  },
  team_stuttgart: {
    canonicalId: 'team_stuttgart',
    canonicalName: 'VfB Stuttgart',
    shortName: 'Stuttgart',
    tla: 'VFB',
    competitionCode: 'BL1',
    crestUrl: 'https://crests.football-data.org/10.png',
    venueName: 'MHPArena',
    aliases: ['vfb stuttgart', 'stuttgart', 'vfb'],
    providerIds: { footballDataCoUk: 'Stuttgart', footballDataOrg: '10', espn: '134', theSportsDb: '133746' }
  },

  // ==========================================
  // LA LIGA (PD)
  // ==========================================
  team_real_madrid: {
    canonicalId: 'team_real_madrid',
    canonicalName: 'Real Madrid CF',
    shortName: 'Real Madrid',
    tla: 'RMA',
    competitionCode: 'PD',
    crestUrl: 'https://crests.football-data.org/86.png',
    venueName: 'Santiago Bernabéu',
    aliases: ['real madrid', 'real madrid cf', 'los blancos', 'rma'],
    providerIds: { footballDataCoUk: 'Real Madrid', footballDataOrg: '86', espn: '86', theSportsDb: '133738' }
  },
  team_barcelona: {
    canonicalId: 'team_barcelona',
    canonicalName: 'FC Barcelona',
    shortName: 'Barcelona',
    tla: 'FCB',
    competitionCode: 'PD',
    crestUrl: 'https://crests.football-data.org/81.png',
    venueName: 'Spotify Camp Nou',
    aliases: ['barcelona', 'fc barcelona', 'barca', 'barça'],
    providerIds: { footballDataCoUk: 'Barcelona', footballDataOrg: '81', espn: '83', theSportsDb: '133739' }
  },
  team_atletico: {
    canonicalId: 'team_atletico',
    canonicalName: 'Club Atlético de Madrid',
    shortName: 'Atlético',
    tla: 'ATM',
    competitionCode: 'PD',
    crestUrl: 'https://crests.football-data.org/78.png',
    venueName: 'Cívitas Metropolitano',
    aliases: ['atletico madrid', 'atlético madrid', 'atletico de madrid', 'atlético de madrid', 'atletico', 'atlético', 'atm'],
    providerIds: { footballDataCoUk: 'Ath Madrid', footballDataOrg: '78', espn: '1068', theSportsDb: '133740' }
  },

  // ==========================================
  // SERIE A (SA)
  // ==========================================
  team_inter: {
    canonicalId: 'team_inter',
    canonicalName: 'FC Internazionale Milano',
    shortName: 'Inter',
    tla: 'INT',
    competitionCode: 'SA',
    crestUrl: 'https://crests.football-data.org/108.png',
    venueName: 'San Siro',
    aliases: ['inter', 'inter milan', 'internazionale', 'fc internazionale', 'inter milano'],
    providerIds: { footballDataCoUk: 'Inter', footballDataOrg: '108', espn: '110', theSportsDb: '133681' }
  },
  team_milan: {
    canonicalId: 'team_milan',
    canonicalName: 'AC Milan',
    shortName: 'Milan',
    tla: 'MIL',
    competitionCode: 'SA',
    crestUrl: 'https://crests.football-data.org/98.png',
    venueName: 'San Siro',
    aliases: ['ac milan', 'milan', 'rossoneri'],
    providerIds: { footballDataCoUk: 'Milan', footballDataOrg: '98', espn: '103', theSportsDb: '133682' }
  },
  team_juventus: {
    canonicalId: 'team_juventus',
    canonicalName: 'Juventus FC',
    shortName: 'Juventus',
    tla: 'JUV',
    competitionCode: 'SA',
    crestUrl: 'https://crests.football-data.org/109.png',
    venueName: 'Allianz Stadium',
    aliases: ['juventus', 'juventus fc', 'juve', 'bianconeri'],
    providerIds: { footballDataCoUk: 'Juventus', footballDataOrg: '109', espn: '111', theSportsDb: '133683' }
  },
  team_napoli: {
    canonicalId: 'team_napoli',
    canonicalName: 'SSC Napoli',
    shortName: 'Napoli',
    tla: 'NAP',
    competitionCode: 'SA',
    crestUrl: 'https://crests.football-data.org/113.png',
    venueName: 'Stadio Diego Armando Maradona',
    aliases: ['napoli', 'ssc napoli', 'partenopei'],
    providerIds: { footballDataCoUk: 'Napoli', footballDataOrg: '113', espn: '114', theSportsDb: '133684' }
  },

  // ==========================================
  // LIGUE 1 (FL1)
  // ==========================================
  team_psg: {
    canonicalId: 'team_psg',
    canonicalName: 'Paris Saint-Germain FC',
    shortName: 'PSG',
    tla: 'PSG',
    competitionCode: 'FL1',
    crestUrl: 'https://crests.football-data.org/524.png',
    venueName: 'Parc des Princes',
    aliases: ['psg', 'paris saint-germain', 'paris sg', 'paris saint germain'],
    providerIds: { footballDataCoUk: 'Paris SG', footballDataOrg: '524', espn: '160', theSportsDb: '133702' }
  },
  team_monaco: {
    canonicalId: 'team_monaco',
    canonicalName: 'AS Monaco FC',
    shortName: 'Monaco',
    tla: 'ASM',
    competitionCode: 'FL1',
    crestUrl: 'https://crests.football-data.org/548.png',
    venueName: 'Stade Louis II',
    aliases: ['monaco', 'as monaco', 'as monaco fc'],
    providerIds: { footballDataCoUk: 'Monaco', footballDataOrg: '548', espn: '174', theSportsDb: '133703' }
  },
};

import manualOverrides from './teamNameOverrides.json';
import { TEAM_STRENGTH_DATABASE, lookupTeamStrength } from './teamDatabase';
import { getLocalDatabase } from '../supabase/client';
import { EXPANDED_CANONICAL_TEAMS } from './expandedTeams';
import { displayName } from '../utils/formatText';

export const CANONICAL_ID_ALIASES: Record<string, string> = {
  team_mancity: 'team_man_city',
  team_manunited: 'team_man_united',
  team_astonvilla: 'team_aston_villa',
  team_nottinghamforest: 'team_nottingham_forest',
  team_westham: 'team_west_ham',
  team_crystalpalace: 'team_crystal_palace',
  team_sheffieldunited: 'team_sheffield_utd',
  team_sheffieldwednesday: 'team_sheffield_wed',
  team_westbrom: 'team_west_brom',
  team_bristolcity: 'team_bristol_city',
  team_stokecity: 'team_stoke',
  team_oxford: 'team_oxford_utd',
  team_realmadrid: 'team_real_madrid',
  team_kiel: 'team_holstein_kiel',
  team_celtavigo: 'team_celta',
  team_laspalmas: 'team_las_palmas',
  team_mgladbach: 'team_m_gladbach',
  team_unionberlin: 'team_union_berlin',
  team_stpauli: 'team_st_pauli',
  team_almerecity: 'team_almere',
  team_lincolncity: 'team_lincoln',
  team_prestonnorthend: 'team_preston',
  team_norwichcity: 'team_norwich',
  team_leh: 'team_lehavre',
  team_nic: 'team_nice',
  team_ren: 'team_rennes',
  team_lil: 'team_lille',
  team_len: 'team_lens',
  team_tro: 'team_troyes',
  team_lem: 'team_lemans',
  team_ham_kam: 'team_hamkam',
  team_erzurum_bb: 'team_erzurumspor',
};

for (const [id, team] of Object.entries(EXPANDED_CANONICAL_TEAMS)) {
  if (!CANONICAL_TEAMS[id]) {
    CANONICAL_TEAMS[id] = team;
  }
}

for (const rec of Object.values(TEAM_STRENGTH_DATABASE)) {
  const aliasedPrimaryId = CANONICAL_ID_ALIASES[rec.id];
  if (aliasedPrimaryId && CANONICAL_TEAMS[aliasedPrimaryId]) {
    const target = CANONICAL_TEAMS[aliasedPrimaryId];
    const mergedAliases = new Set([...(target.aliases || []), ...(rec.aliases || []), rec.id]);
    target.aliases = Array.from(mergedAliases);
    continue;
  }
  if (!CANONICAL_TEAMS[rec.id]) {
    const fdOrgMatch = (rec.crestUrl || '').match(/crests\.football-data\.org\/(\d+)\.png/i);
    CANONICAL_TEAMS[rec.id] = {
      canonicalId: rec.id,
      canonicalName: rec.name,
      shortName: rec.shortName,
      tla: rec.tla,
      competitionCode: rec.competitionCode,
      crestUrl: rec.crestUrl || '',
      aliases: rec.aliases,
      providerIds: {
        ...(fdOrgMatch ? { footballDataOrg: fdOrgMatch[1] } : {}),
      },
    };
  }
}

// Register Champions League qualifiers & patch provider IDs / exact aliases
const EXTRA_CANONICAL_REGISTRATIONS: Record<string, CanonicalTeam> = {
  team_slovan_bratislava: {
    canonicalId: 'team_slovan_bratislava',
    canonicalName: 'ŠK Slovan Bratislava',
    shortName: 'Slovan Bratislava',
    tla: 'SLO',
    competitionCode: 'CL',
    crestUrl: 'https://crests.football-data.org/7509.png',
    aliases: ['šk slovan bratislava', 'sk slovan bratislava', 'slovan bratislava'],
    providerIds: { footballDataOrg: '7509' },
  },
  team_slavia_praha: {
    canonicalId: 'team_slavia_praha',
    canonicalName: 'SK Slavia Praha',
    shortName: 'Slavia Praha',
    tla: 'SLA',
    competitionCode: 'CL',
    crestUrl: 'https://crests.football-data.org/930.png',
    aliases: ['sk slavia praha', 'slavia praha', 'slavia prague'],
    providerIds: { footballDataOrg: '930' },
  },
  team_sabah_fk: {
    canonicalId: 'team_sabah_fk',
    canonicalName: 'Sabah FK',
    shortName: 'Sabah FK',
    tla: 'SAB',
    competitionCode: 'CL',
    crestUrl: 'https://crests.football-data.org/10233.png',
    aliases: ['sabah fk', 'sabah'],
    providerIds: { footballDataOrg: '10233' },
  },
  team_shakhtar_donetsk: {
    canonicalId: 'team_shakhtar_donetsk',
    canonicalName: 'FK Shakhtar Donetsk',
    shortName: 'Shakhtar Donetsk',
    tla: 'SHA',
    competitionCode: 'CL',
    crestUrl: 'https://crests.football-data.org/1887.png',
    aliases: ['fk shakhtar donetsk', 'shakhtar donetsk', 'shakhtar'],
    providerIds: { footballDataOrg: '1887' },
  },
};

for (const [id, team] of Object.entries(EXTRA_CANONICAL_REGISTRATIONS)) {
  if (!CANONICAL_TEAMS[id]) {
    CANONICAL_TEAMS[id] = team;
  }
}

const PROVIDER_AND_ALIAS_PATCHES: Record<string, {
  providerIds?: Partial<CanonicalTeam['providerIds']>;
  aliases?: string[];
  crestUrl?: string;
}> = {
  team_athletic: {
    providerIds: { footballDataOrg: '77', footballDataCoUk: 'Ath Bilbao' },
    aliases: ['athletic club', 'athletic bilbao', 'ath bilbao', 'athletic'],
  },
  team_espanyol: {
    providerIds: { footballDataOrg: '80', footballDataCoUk: 'Espanol' },
    aliases: ['rcd espanyol de barcelona', 'rcd espanyol', 'espanyol', 'espanol'],
  },
  team_troyes: {
    providerIds: { footballDataOrg: '531', footballDataCoUk: 'Troyes' },
    aliases: ['es troyes ac', 'troyes ac', 'troyes'],
  },
  team_lehavre: {
    providerIds: { footballDataOrg: '533', footballDataCoUk: 'Le Havre' },
    aliases: ['le havre ac', 'le havre', 'havre'],
  },
  team_athleticopr: {
    providerIds: { footballDataOrg: '1768', footballDataCoUk: 'Athletico-PR' },
    aliases: ['ca paranaense', 'club athletico paranaense', 'athletico paranaense', 'athletico-pr'],
  },
  team_aek: {
    providerIds: { footballDataOrg: '1899', footballDataCoUk: 'AEK' },
    aliases: ['pae aek', 'aek athens', 'aek'],
    crestUrl: 'https://crests.football-data.org/1899.png',
  },
  team_nacional: {
    providerIds: { footballDataOrg: '5529', footballDataCoUk: 'Nacional' },
    aliases: ['cd nacional', 'clube desportivo nacional', 'nacional'],
    crestUrl: 'https://crests.football-data.org/5529.png',
  },
  team_academico_viseu: {
    providerIds: { footballDataOrg: '5527', footballDataCoUk: 'Academico Viseu' },
    aliases: ['académico de viseu fc', 'academico de viseu fc', 'academico de viseu', 'academico viseu'],
    crestUrl: 'https://crests.football-data.org/5527.png',
  },
  team_estrela: {
    providerIds: { footballDataOrg: '9136', footballDataCoUk: 'Estrela' },
    aliases: ['cf estrela da amadora', 'estrela da amadora', 'estrela'],
    crestUrl: 'https://crests.football-data.org/9136.png',
  },
  team_estudiantes_l_p: {
    providerIds: { footballDataOrg: '2051', footballDataCoUk: 'Estudiantes L.P.' },
    aliases: ['estudiantes de la plata', 'estudiantes l.p.', 'estudiantes l p'],
    crestUrl: 'https://crests.football-data.org/2051.png',
  },
  team_lyngby: {
    providerIds: { sportmonks: '2650' },
    aliases: ['lyngby boldklub'],
  },
  team_silkeborg: {
    providerIds: { sportmonks: '86' },
    aliases: ['silkeborg if'],
  },
  team_viborg: {
    providerIds: { sportmonks: '2447' },
    aliases: ['viborg ff'],
  },
  team_odense: {
    providerIds: { sportmonks: '1789' },
    aliases: ['odense bk', 'ob'],
  },
  team_nordsjaelland: {
    providerIds: { sportmonks: '2394' },
    aliases: ['nordsjælland', 'fc nordsjælland', 'fc nordsjaelland'],
  },
  team_fc_copenhagen: {
    providerIds: { sportmonks: '85' },
    aliases: ['fc københavn', 'fc kobenhavn', 'f.c. københavn', 'fc copenhagen'],
  },
  team_midtjylland: {
    providerIds: { sportmonks: '939' },
    aliases: ['fc midtjylland'],
  },
  team_spartarotterdam: {
    providerIds: { footballDataOrg: '6806', espn: '151' },
    crestUrl: 'https://crests.football-data.org/6806.png',
  },
  team_feyenoord: {
    providerIds: { footballDataOrg: '675', espn: '142' },
    crestUrl: 'https://crests.football-data.org/675.png',
  },
  team_nec: {
    providerIds: { footballDataOrg: '1915', espn: '147' },
    crestUrl: 'https://crests.football-data.org/1915.png',
  },
  team_excelsior: {
    providerIds: { footballDataOrg: '670', espn: '2566' },
    crestUrl: 'https://crests.football-data.org/670.png',
  },
  team_heracles: {
    providerIds: { footballDataOrg: '671', espn: '3708' },
    crestUrl: 'https://crests.football-data.org/671.png',
  },
  team_sittard: {
    providerIds: { footballDataOrg: '1920', espn: '143' },
    crestUrl: 'https://crests.football-data.org/1920.png',
  },
  team_hamburg: {
    providerIds: { footballDataOrg: '7', espn: '127' },
    crestUrl: 'https://crests.football-data.org/7.png',
  },
  team_karlsruhe: {
    providerIds: { footballDataOrg: '32', espn: '4471' },
    crestUrl: 'https://crests.football-data.org/32.png',
  },
  team_freiburg: {
    providerIds: { footballDataOrg: '17', espn: '126' },
    crestUrl: 'https://crests.football-data.org/17.png',
  },
  team_st_pauli: {
    providerIds: { footballDataOrg: '20', espn: '270' },
    crestUrl: 'https://crests.football-data.org/20.png',
  },
  team_paderborn: {
    providerIds: { footballDataOrg: '29', espn: '3307' },
    crestUrl: 'https://crests.football-data.org/29.png',
  },
  team_elversberg: {
    providerIds: { espn: '10388' },
    crestUrl: 'https://a.espncdn.com/i/teamlogos/soccer/500/10388.png',
  },
  team_empoli: {
    providerIds: { footballDataOrg: '445', espn: '2574' },
    crestUrl: 'https://crests.football-data.org/445.png',
  },
  team_como: {
    providerIds: { footballDataOrg: '7397', espn: '2572' },
    crestUrl: 'https://crests.football-data.org/7397.png',
  },
  team_palermo: {
    providerIds: { espn: '2923' },
    crestUrl: 'https://a.espncdn.com/i/teamlogos/soccer/500/2923.png',
  },
  team_levante: {
    providerIds: { footballDataOrg: '88', espn: '1538' },
    crestUrl: 'https://crests.football-data.org/88.png',
  },
  team_santos: {
    providerIds: { footballDataOrg: '6685', espn: '2674' },
    crestUrl: 'https://crests.football-data.org/6685.png',
  },
  team_atleticogo: {
    providerIds: { espn: '10357' },
    crestUrl: 'https://a.espncdn.com/i/teamlogos/soccer/500/10357.png',
  },
};

for (const [id, patch] of Object.entries(PROVIDER_AND_ALIAS_PATCHES)) {
  const existing = CANONICAL_TEAMS[id];
  if (!existing) continue;
  if (patch.providerIds) {
    existing.providerIds = { ...existing.providerIds, ...patch.providerIds };
  }
  if (patch.aliases) {
    const merged = new Set(existing.aliases.map(a => a.toLowerCase()));
    for (const a of patch.aliases) {
      merged.add(a.toLowerCase());
    }
    existing.aliases = Array.from(merged);
  }
  if (patch.crestUrl) {
    existing.crestUrl = patch.crestUrl;
  }
}

// Strict team lookup string normalization (accents + case + punctuation only; no word/token stripping)
export function normalizeLookupKey(name: string): string {
  if (!name || typeof name !== 'string') return '';
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const COMP_CODE_ALIASES: Record<string, string> = {
  PL: 'E0',
  ELC: 'E1',
  PD: 'SP1',
  SA: 'I1',
  BL1: 'D1',
  FL1: 'F1',
  DED: 'N1',
  PPL: 'P1',
  TSL: 'T1',
  BRA: 'BSA',
  ROM: 'ROU',
  SUI: 'SWZ',
  SP: 'SC0',
};

function normalizeCompLookupCode(code?: string): string {
  if (!code || typeof code !== 'string') return '';
  const up = code.trim().toUpperCase();
  return COMP_CODE_ALIASES[up] || up;
}

export type ExternalTeamProviderKey =
  | 'footballDataOrg'
  | 'footballDataCoUk'
  | 'sportmonks'
  | 'theSportsDb'
  | 'espn'
  | 'elvidge';

// O(1) lookup indexes built after all canonical teams are registered
const EXACT_TEAM_INDEX = new Map<string, CanonicalTeam>();
const NORM_TEAM_INDEX = new Map<string, CanonicalTeam>();
const EXACT_SCOPED_INDEX = new Map<string, CanonicalTeam>();
const NORM_SCOPED_INDEX = new Map<string, CanonicalTeam>();
const PROVIDER_ID_INDEX: Record<ExternalTeamProviderKey, Map<string, CanonicalTeam>> = {
  footballDataOrg: new Map<string, CanonicalTeam>(),
  footballDataCoUk: new Map<string, CanonicalTeam>(),
  sportmonks: new Map<string, CanonicalTeam>(),
  theSportsDb: new Map<string, CanonicalTeam>(),
  espn: new Map<string, CanonicalTeam>(),
  elvidge: new Map<string, CanonicalTeam>(),
};

const AMBIGUOUS_PROVIDER_TEAM_KEYS = new Set<string>();
const GLOBAL_PROVIDER_TEAM_KEY_OWNER = new Map<string, string>();

for (const team of Object.values(CANONICAL_TEAMS)) {
  const prevShortLower = String(team.shortName || '').toLowerCase().trim();
  const unifiedShort = displayName(team.canonicalName || team.shortName);
  if (prevShortLower && !team.aliases.includes(prevShortLower)) {
    team.aliases.push(prevShortLower);
  }
  if (unifiedShort) {
    team.shortName = unifiedShort;
  }
  const teamComp = normalizeCompLookupCode(team.competitionCode);

  // Provider-scoped ID index (prevents numeric collisions across providers e.g. Sportmonks 85 vs Football-Data.org 85)
  for (const pKey of Object.keys(PROVIDER_ID_INDEX) as ExternalTeamProviderKey[]) {
    const pVal = team.providerIds[pKey];
    if (pVal !== undefined && pVal !== null && String(pVal).trim()) {
      const normalizedVal = String(pVal).trim();
      if (!PROVIDER_ID_INDEX[pKey].has(normalizedVal)) {
        PROVIDER_ID_INDEX[pKey].set(normalizedVal, team);
      }
      const lowerVal = normalizedVal.toLowerCase();
      if (!PROVIDER_ID_INDEX[pKey].has(lowerVal)) {
        PROVIDER_ID_INDEX[pKey].set(lowerVal, team);
      }
      if (/^\d+$/.test(normalizedVal)) {
        const prefixedKey = `team_${normalizedVal}`;
        if (teamComp) {
          const scopedProviderKey = `${teamComp}::${prefixedKey}`;
          if (!EXACT_SCOPED_INDEX.has(scopedProviderKey)) {
            EXACT_SCOPED_INDEX.set(scopedProviderKey, team);
          }
        }
        const existingOwner = GLOBAL_PROVIDER_TEAM_KEY_OWNER.get(prefixedKey);
        if (!existingOwner) {
          GLOBAL_PROVIDER_TEAM_KEY_OWNER.set(prefixedKey, team.canonicalId);
        } else if (existingOwner !== team.canonicalId) {
          AMBIGUOUS_PROVIDER_TEAM_KEYS.add(prefixedKey);
        }
      }
    }
  }

  // Name & exact-alias index (only string names/aliases, never raw numeric provider IDs)
  const exactCandidates = [
    team.canonicalId,
    team.canonicalName,
    team.shortName,
    ...team.aliases,
    team.providerIds.footballDataCoUk,
    team.providerIds.elvidge,
  ].filter((v): v is string => Boolean(v));
  for (const cand of exactCandidates) {
    const low = cand.toLowerCase();
    if (!EXACT_TEAM_INDEX.has(low)) EXACT_TEAM_INDEX.set(low, team);
    if (teamComp) {
      const scopedKey = `${teamComp}::${low}`;
      if (!EXACT_SCOPED_INDEX.has(scopedKey)) EXACT_SCOPED_INDEX.set(scopedKey, team);
    }
    const norm = normalizeLookupKey(cand);
    if (norm && !NORM_TEAM_INDEX.has(norm)) NORM_TEAM_INDEX.set(norm, team);
    if (norm && teamComp) {
      const scopedNormKey = `${teamComp}::${norm}`;
      if (!NORM_SCOPED_INDEX.has(scopedNormKey)) NORM_SCOPED_INDEX.set(scopedNormKey, team);
    }
    if (norm && !cand.toLowerCase().startsWith('team_')) {
      const slugKey = `team_${norm.replace(/\s+/g, '_')}`;
      if (!EXACT_TEAM_INDEX.has(slugKey)) EXACT_TEAM_INDEX.set(slugKey, team);
      if (teamComp) {
        const scopedSlugKey = `${teamComp}::${slugKey}`;
        if (!EXACT_SCOPED_INDEX.has(scopedSlugKey)) EXACT_SCOPED_INDEX.set(scopedSlugKey, team);
      }
    }
  }
}

for (const [prefixedKey, ownerId] of GLOBAL_PROVIDER_TEAM_KEY_OWNER.entries()) {
  if (!AMBIGUOUS_PROVIDER_TEAM_KEYS.has(prefixedKey) && !EXACT_TEAM_INDEX.has(prefixedKey)) {
    const owner = CANONICAL_TEAMS[ownerId];
    if (owner) EXACT_TEAM_INDEX.set(prefixedKey, owner);
  }
}

export function getCanonicalTeamAliasIds(canonicalId: string): string[] {
  const out = new Set<string>();
  const team = CANONICAL_TEAMS[canonicalId];
  if (!team) return [];
  out.add(team.canonicalId);
  for (const [legacy, target] of Object.entries(CANONICAL_ID_ALIASES)) {
    if (target === team.canonicalId) out.add(legacy);
  }
  for (const pVal of [
    team.providerIds.footballDataOrg,
    team.providerIds.sportmonks,
    team.providerIds.espn,
  ]) {
    if (pVal !== undefined && pVal !== null && /^\d+$/.test(String(pVal).trim())) {
      out.add(`team_${String(pVal).trim()}`);
    }
  }
  for (const cand of [team.canonicalName, team.shortName, ...team.aliases]) {
    const norm = normalizeLookupKey(cand);
    if (norm && !cand.toLowerCase().startsWith('team_')) {
      out.add(`team_${norm.replace(/\s+/g, '_')}`);
    }
  }
  return Array.from(out);
}

const UNMATCHED_NAMES_LOG = new Set<string>();

export interface UnresolvedTeamLogEntry {
  sourceName: string;
  sourceProvider: string;
  count: number;
  firstSeen: string;
  lastSeen: string;
}

const UNRESOLVED_TEAMS_MAP = new Map<string, UnresolvedTeamLogEntry>();

function isPlaceholderName(name: string): boolean {
  const n = name.trim().toLowerCase();
  return !n || n === 'tbd' || n === 'tba' || n === 'tbd home' || n === 'tbd away' || n === 'to be determined' || n === 'to be announced' || /^tbd\b/i.test(n);
}

export function recordUnresolvedTeam(sourceName: string, provider: string = 'football-data.co.uk'): void {
  if (!sourceName || !sourceName.trim()) return;
  const name = sourceName.trim();
  if (isPlaceholderName(name)) return;
  const key = `${name.toLowerCase()}:${provider.toLowerCase()}`;
  const now = new Date().toISOString();
  const existing = UNRESOLVED_TEAMS_MAP.get(key);
  if (existing) {
    existing.count++;
    existing.lastSeen = now;
  } else {
    UNRESOLVED_TEAMS_MAP.set(key, {
      sourceName: name,
      sourceProvider: provider,
      count: 1,
      firstSeen: now,
      lastSeen: now,
    });
  }

  if (typeof window === 'undefined') {
    try {
      const db = getLocalDatabase();
      if (db) {
        const id = `unres:${key}`;
        db.prepare(`
          INSERT INTO unresolved_teams (id, source_name, source_provider, count, first_seen, last_seen, resolved)
          VALUES (?, ?, ?, 1, ?, ?, 0)
          ON CONFLICT(source_name, source_provider) DO UPDATE SET
            count = count + 1,
            last_seen = excluded.last_seen,
            resolved = 0
        `).run(id, name, provider, now, now);
      }
    } catch (_) {}
  }
}

export function markUnresolvedTeamResolved(sourceName: string): void {
  if (!sourceName || !sourceName.trim()) return;
  const targetLower = sourceName.trim().toLowerCase();
  for (const [k, entry] of Array.from(UNRESOLVED_TEAMS_MAP.entries())) {
    if (entry.sourceName.toLowerCase() === targetLower) {
      UNRESOLVED_TEAMS_MAP.delete(k);
    }
  }
  UNMATCHED_NAMES_LOG.delete(sourceName.trim());

  if (typeof window === 'undefined') {
    try {
      const db = getLocalDatabase();
      if (db) {
        db.prepare(`UPDATE unresolved_teams SET resolved = 1 WHERE lower(source_name) = ?`).run(targetLower);
      }
    } catch (_) {}
  }
}

export function getUnresolvedTeamsLog(): UnresolvedTeamLogEntry[] {
  const merged = new Map<string, UnresolvedTeamLogEntry>();
  for (const [k, entry] of Array.from(UNRESOLVED_TEAMS_MAP.entries())) {
    merged.set(k, { ...entry });
  }

  if (typeof window === 'undefined') {
    try {
      const db = getLocalDatabase();
      if (db) {
        const rows = db.prepare(
          `SELECT source_name, source_provider, count, first_seen, last_seen FROM unresolved_teams WHERE resolved = 0`
        ).all() as Array<{
          source_name: string;
          source_provider: string;
          count: number;
          first_seen: string;
          last_seen: string;
        }>;
        for (const r of rows) {
          const key = `${r.source_name.toLowerCase()}:${r.source_provider.toLowerCase()}`;
          const prev = merged.get(key);
          if (!prev || r.count >= prev.count) {
            merged.set(key, {
              sourceName: r.source_name,
              sourceProvider: r.source_provider,
              count: r.count,
              firstSeen: r.first_seen,
              lastSeen: r.last_seen,
            });
          }
        }
      }
    } catch (_) {}
  }

  return Array.from(merged.values()).sort(
    (a, b) => b.count - a.count || a.sourceName.localeCompare(b.sourceName)
  );
}

export function clearUnresolvedTeamsLog(): void {
  UNRESOLVED_TEAMS_MAP.clear();
  if (typeof window === 'undefined') {
    try {
      const db = getLocalDatabase();
      if (db) {
        db.prepare(`DELETE FROM unresolved_teams`).run();
      }
    } catch (_) {}
  }
}

export function lookupCanonicalTeam(rawNameOrId: string | any, competitionCode?: string): CanonicalTeam | null {
  if (!rawNameOrId) return null;
  const input = typeof rawNameOrId === 'string'
    ? rawNameOrId.trim()
    : (rawNameOrId.name || rawNameOrId.shortName || rawNameOrId.id || '').toString().trim();
  if (!input) return null;
  const inputLower = input.toLowerCase();
  const norm = normalizeLookupKey(input);
  const compKey = normalizeCompLookupCode(competitionCode);

  // 1. Explicit canonical ID & legacy ID alias match
  const aliasedInput = CANONICAL_ID_ALIASES[input] || CANONICAL_ID_ALIASES[inputLower];
  if (aliasedInput && CANONICAL_TEAMS[aliasedInput]) {
    return CANONICAL_TEAMS[aliasedInput];
  }
  if (CANONICAL_TEAMS[input]) {
    return CANONICAL_TEAMS[input];
  }

  // 2. Scoped manual override (exact e.g. "MEX::Santos" -> team_santos_laguna) BEFORE global lookup
  const manualMap = manualOverrides as Record<string, string>;
  let overrideId: string | undefined;
  if (compKey) {
    const compLow = compKey.toLowerCase();
    const scopedExact = `${compLow}::${inputLower}`;
    const scopedNorm = norm ? `${compLow}::${norm}` : '';
    for (const [k, v] of Object.entries(manualMap)) {
      const kLow = k.toLowerCase();
      if (kLow === scopedExact || (scopedNorm && kLow === scopedNorm)) {
        overrideId = v;
        break;
      }
    }
  }

  // 2b. Scoped index check when competitionCode is provided (prevents cross-league collisions like MEX Santos vs BSA Santos)
  if (!overrideId && compKey) {
    const scopedHit = EXACT_SCOPED_INDEX.get(`${compKey}::${inputLower}`);
    if (scopedHit) return scopedHit;
    if (norm) {
      const scopedNormHit = NORM_SCOPED_INDEX.get(`${compKey}::${norm}`);
      if (scopedNormHit) return scopedNormHit;
    }
  }

  // 3. Direct unscoped manual override (exact and lowercase trimmed)
  if (!overrideId) {
    overrideId = manualMap[input];
    if (!overrideId) {
      for (const [k, v] of Object.entries(manualMap)) {
        if (!k.includes('::') && k.toLowerCase() === inputLower) {
          overrideId = v;
          break;
        }
      }
    }
  }

  if (overrideId) {
    const resolvedId = CANONICAL_ID_ALIASES[overrideId] || overrideId;
    if (CANONICAL_TEAMS[resolvedId]) {
      return CANONICAL_TEAMS[resolvedId];
    }
    const strengthRes = lookupTeamStrength(resolvedId);
    if (strengthRes.found && strengthRes.data) {
      return {
        canonicalId: strengthRes.data.id,
        canonicalName: strengthRes.data.name,
        shortName: strengthRes.data.shortName,
        tla: strengthRes.data.tla,
        competitionCode: strengthRes.data.competitionCode,
        crestUrl: strengthRes.data.crestUrl,
        aliases: strengthRes.data.aliases,
        providerIds: { footballDataCoUk: input },
      };
    }
  }

  // 4. Global exact alias match across all registered clubs (no token stripping or substring matching)
  const exactHit = EXACT_TEAM_INDEX.get(inputLower);
  if (exactHit) {
    return exactHit;
  }
  if (norm) {
    const normHit = NORM_TEAM_INDEX.get(norm);
    if (normHit) {
      return normHit;
    }
  }

  // 5. Fallback for synthetic team_<slug> IDs not directly indexed above
  if (inputLower.startsWith('team_') && !/^team_\d+$/.test(inputLower)) {
    const deslugged = normalizeLookupKey(inputLower.slice(5).replace(/_/g, ' '));
    if (deslugged) {
      if (compKey) {
        const scopedSlugHit = NORM_SCOPED_INDEX.get(`${compKey}::${deslugged}`);
        if (scopedSlugHit) return scopedSlugHit;
      }
      const normSlugHit = NORM_TEAM_INDEX.get(deslugged);
      if (normSlugHit) return normSlugHit;
    }
  }

  // 6. Exact alias check against team strength database
  const strengthRes = lookupTeamStrength(input);
  if (strengthRes.found && strengthRes.data) {
    return {
      canonicalId: strengthRes.data.id,
      canonicalName: strengthRes.data.name,
      shortName: strengthRes.data.shortName,
      tla: strengthRes.data.tla,
      competitionCode: strengthRes.data.competitionCode,
      crestUrl: strengthRes.data.crestUrl,
      aliases: strengthRes.data.aliases,
      providerIds: { footballDataCoUk: input },
    };
  }

  // Log unmatched real team names (never pollute unresolved_teams with synthetic team_* IDs or TBD placeholders)
  if (!inputLower.startsWith('team_') && !isPlaceholderName(input)) {
    UNMATCHED_NAMES_LOG.add(input);
    recordUnresolvedTeam(input, 'canonical-lookup');
  }
  return null;
}

export function lookupCanonicalTeamByProviderId(
  provider: ExternalTeamProviderKey,
  providerId: string | number | undefined | null
): CanonicalTeam | null {
  if (providerId === undefined || providerId === null) return null;
  const raw = String(providerId).trim();
  if (!raw) return null;
  const idx = PROVIDER_ID_INDEX[provider];
  if (!idx) return null;
  return idx.get(raw) || idx.get(raw.toLowerCase()) || null;
}

/**
 * Resolves a fixture's provider team payload deterministically to one canonical team
 * using (1) provider-scoped external team ID, then (2) exact alias/name lookup.
 */
export function resolveFixtureTeamCanonical(params: {
  provider: ExternalTeamProviderKey;
  providerTeamId?: string | number | null;
  canonicalOrLegacyTeamId?: string | null;
  name?: string | null;
  shortName?: string | null;
  displayName?: string | null;
  competitionCode?: string;
}): CanonicalTeam | null {
  if (params.canonicalOrLegacyTeamId) {
    const idStr = String(params.canonicalOrLegacyTeamId).trim();
    const numericMatch = idStr.match(/^team_(\d+)$/);
    if (numericMatch && !params.providerTeamId) {
      const byNumeric = lookupCanonicalTeamByProviderId(params.provider, numericMatch[1]);
      if (byNumeric) return byNumeric;
    } else if (!numericMatch && idStr.startsWith('team_')) {
      const direct = lookupCanonicalTeam(idStr, params.competitionCode);
      if (direct) return direct;
    }
  }

  if (params.providerTeamId !== undefined && params.providerTeamId !== null) {
    const byPid = lookupCanonicalTeamByProviderId(params.provider, params.providerTeamId);
    if (byPid) return byPid;
  }

  const nameCandidates = [params.displayName, params.name, params.shortName];
  for (const cand of nameCandidates) {
    if (cand && cand.trim()) {
      const byName = lookupCanonicalTeam(cand, params.competitionCode);
      if (byName) return byName;
    }
  }

  return null;
}

export function getUnmatchedNames(): string[] {
  return Array.from(UNMATCHED_NAMES_LOG).sort();
}

export function clearUnmatchedNames(): void {
  UNMATCHED_NAMES_LOG.clear();
}
