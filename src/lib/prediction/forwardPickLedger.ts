// CALIBRALL: Runtime Pre-Kickoff Lineup Revision Ledger
// Zero hardcoded or seeded picks. Starts empty unless real runtime picks are recorded.
// Uses deterministic SHA-256 hashing over { fixture, market, line, probability, modelVersion, createdAt }.

import { PickRevisionRecord } from '@/types';

export interface ForwardPickRecord {
  id: string;
  fixtureId: string;
  fixtureName: string;
  competition: string;
  competitionCode: string;
  kickoffTime: string;
  recordedAt: string;
  modelVersion: string;
  marketCode: string;
  market: string;
  line?: number | null;
  selection: string;
  probability: number;
  odds: number;
  impliedProbability: number;
  edge: number;
  confidenceTier: 'HIGH' | 'MEDIUM' | 'LOW';
  recordHash: string;
  isImmutable: boolean;
  gradingStatus: 'PENDING' | 'GRADED';
  settlementStatus?: 'WON' | 'LOST' | 'PUSH' | 'VOID';
  actualScore?: string;
  gradedAt?: string;
  brierError?: number;
  logLoss?: number;
  profitUnits?: number;
  revisionNumber?: number;
  lineupStatus?: 'pre-lineup' | 'confirmed';
  changeSummary?: string;
  keyPlayerOutFlag?: boolean;
  keyPlayerOutName?: string;
  parentPickId?: string;
  marketFamily?: string;
  priceSource?: string;
  summary?: string;
  reasoning?: Record<string, any>;
  alternates?: { marketCode: string; marketName: string; selection: string; probability: number; confidenceTier?: string }[];
}

export interface MultiGoalsForwardMetrics {
  totalPicks: number;
  settledCount: number;
  wonCount: number;
  lostCount: number;
  voidCount: number;
  hitRate: number;
  brierScore: number;
  logLoss: number;
}

export interface ForwardPerformanceMetrics {
  totalSettled: number;
  totalPending: number;
  brierScore: number;
  logLoss: number;
  hitRate: number;
  wonCount: number;
  lostCount: number;
  pushCount: number;
  yieldRoi: number;
  averageClv: number;
  calibrationEce: number;
  modelVersion: string;
  settledPicks: ForwardPickRecord[];
  pendingPicks: ForwardPickRecord[];
  multiGoalsMetrics: MultiGoalsForwardMetrics;
}

const SEEDED_LEGACY_IDS = new Set<string>([
  'fwd_pl_mci_sou_o25',
  'fwd_bl1_b04_wer_btts',
  'fwd_sa_ata_ver_o25',
  'fwd_pd_rma_bar_o25',
  'fwd_pl_che_new_o25',
  'fwd_pl_ars_liv_btts',
  'fwd_sa_int_juv_1x',
  'fwd_sa_fio_rom_o25',
  'fwd_pd_bet_atm_u25',
  'fwd_pl_whu_mun_1h_01',
  'fwd_pl_tot_mci_btts',
  'fwd_bl1_b04_fcb_o25',
]);

// Pure synchronous SHA-256 for isomorphic browser/Node ledger fingerprinting
function sha256HexSync(input: string): string {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }
  return Array.from(H).map((x) => x.toString(16).padStart(8, '0')).join('');
}

export function generateRecordHash(payload: {
  fixtureId: string;
  marketCode: string;
  line?: number | null;
  probability: number;
  modelVersion: string;
  recordedAt: string;
}): string {
  const numericLine =
    payload.line !== null && payload.line !== undefined && Number.isFinite(Number(payload.line))
      ? Number(Number(payload.line).toFixed(4))
      : null;
  const canonical = JSON.stringify({
    fixture: String(payload.fixtureId),
    market: String(payload.marketCode),
    line: numericLine,
    probability: Number(Math.max(0, Math.min(1, Number(payload.probability) || 0)).toFixed(6)),
    modelVersion: String(payload.modelVersion),
    createdAt: String(payload.recordedAt),
  });
  return `0x${sha256HexSync(canonical)}`;
}

class ForwardPickLedgerService {
  private static STORAGE_KEY = 'calibrall_immutable_forward_ledger_v25';
  private ledger: ForwardPickRecord[] = [];

  constructor() {
    this.loadLedger();
  }

  private loadLedger() {
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem(ForwardPickLedgerService.STORAGE_KEY);
        if (stored) {
          const parsed: ForwardPickRecord[] = JSON.parse(stored);
          if (Array.isArray(parsed)) {
            const cleaned = parsed.filter((r) => r && !SEEDED_LEGACY_IDS.has(r.id));
            this.ledger = cleaned;
            if (cleaned.length !== parsed.length) {
              this.persist();
            }
            return;
          }
        }
      } catch {
        // ignore
      }
    }
    this.ledger = [];
  }

  private persist() {
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(ForwardPickLedgerService.STORAGE_KEY, JSON.stringify(this.ledger));
      } catch {
        // ignore
      }
    }
  }

  public getAllRecords(): ForwardPickRecord[] {
    return [...this.ledger];
  }

  public getRecordForFixture(fixtureId: string): ForwardPickRecord | null {
    return (
      this.ledger.find((r) => r.fixtureId === fixtureId && !r.parentPickId && r.revisionNumber !== 2) ||
      this.ledger.find((r) => r.fixtureId === fixtureId) ||
      null
    );
  }

  public recordPreKickoffPick(input: {
    fixtureId: string;
    fixtureName: string;
    competition: string;
    competitionCode: string;
    kickoffTime: string;
    modelVersion?: string;
    marketCode: string;
    market: string;
    line?: number | null;
    selection: string;
    probability: number;
    odds: number;
    confidenceTier: 'HIGH' | 'MEDIUM' | 'LOW';
    marketFamily?: string;
    priceSource?: string;
    recordedAt?: string;
    summary?: string;
    reasoning?: Record<string, any>;
    alternates?: { marketCode: string; marketName: string; selection: string; probability: number; confidenceTier?: string }[];
  }): ForwardPickRecord {
    const existing = this.ledger.find(
      (r) => r.fixtureId === input.fixtureId && !r.parentPickId && r.revisionNumber !== 2
    );
    if (existing) {
      return existing;
    }

    const recordedAt = input.recordedAt || new Date().toISOString();
    const modelVersion = input.modelVersion || 'v2.5.8';
    const hasOdds = typeof input.odds === 'number' && input.odds > 1.0;
    const impliedProbability = hasOdds ? Number((1 / input.odds).toFixed(4)) : 0;
    const edge = hasOdds ? Number((input.probability - impliedProbability).toFixed(4)) : 0;

    const recordHash = generateRecordHash({
      fixtureId: input.fixtureId,
      marketCode: input.marketCode,
      line: input.line ?? null,
      probability: input.probability,
      modelVersion,
      recordedAt,
    });

    const newPick: ForwardPickRecord = Object.freeze({
      id: `fwd_${input.fixtureId}_${input.marketCode.toLowerCase()}`,
      fixtureId: input.fixtureId,
      fixtureName: input.fixtureName,
      competition: input.competition,
      competitionCode: input.competitionCode,
      kickoffTime: input.kickoffTime,
      recordedAt,
      modelVersion,
      marketCode: input.marketCode,
      market: input.market,
      line: input.line ?? null,
      selection: input.selection,
      probability: input.probability,
      odds: hasOdds ? input.odds : 0,
      impliedProbability,
      edge,
      confidenceTier: input.confidenceTier,
      recordHash,
      isImmutable: true,
      gradingStatus: 'PENDING',
      marketFamily: input.marketFamily,
      priceSource: input.priceSource,
      summary: input.summary,
      reasoning: input.reasoning,
      alternates: input.alternates,
    });

    this.ledger.unshift(newPick);
    this.persist();
    return newPick;
  }

  public gradePick(
    pickId: string,
    settlementStatus: 'WON' | 'LOST' | 'PUSH' | 'VOID',
    actualScore: string
  ): ForwardPickRecord | null {
    const idx = this.ledger.findIndex((p) => p.id === pickId);
    if (idx === -1) return null;

    const current = this.ledger[idx];
    if (current.gradingStatus === 'GRADED') {
      return current;
    }

    const outcome = settlementStatus === 'WON' ? 1.0 : settlementStatus === 'LOST' ? 0.0 : 0.5;
    const brierError =
      settlementStatus === 'PUSH' || settlementStatus === 'VOID'
        ? 0.0
        : Number(Math.pow(current.probability - outcome, 2).toFixed(4));

    const logLoss =
      settlementStatus === 'WON'
        ? Number(-Math.log(Math.max(0.001, current.probability)).toFixed(3))
        : settlementStatus === 'LOST'
        ? Number(-Math.log(Math.max(0.001, 1 - current.probability)).toFixed(3))
        : 0.0;

    const profitUnits =
      settlementStatus === 'WON'
        ? current.odds > 1.0
          ? Number((current.odds - 1.0).toFixed(2))
          : 0.0
        : settlementStatus === 'LOST'
        ? current.odds > 1.0
          ? -1.0
          : 0.0
        : 0.0;

    const updated: ForwardPickRecord = Object.freeze({
      ...current,
      gradingStatus: 'GRADED',
      settlementStatus,
      actualScore,
      gradedAt: new Date().toISOString(),
      brierError,
      logLoss,
      profitUnits,
    });

    this.ledger[idx] = updated;
    this.persist();
    return updated;
  }

  public getForwardRecordMetrics(): ForwardPerformanceMetrics {
    const settled = this.ledger.filter((p) => p.gradingStatus === 'GRADED' && p.settlementStatus);
    const pending = this.ledger.filter((p) => p.gradingStatus === 'PENDING');

    const decisive = settled.filter((p) => p.settlementStatus === 'WON' || p.settlementStatus === 'LOST');
    const wonCount = settled.filter((p) => p.settlementStatus === 'WON').length;
    const lostCount = settled.filter((p) => p.settlementStatus === 'LOST').length;
    const pushCount = settled.filter((p) => p.settlementStatus === 'PUSH' || p.settlementStatus === 'VOID').length;

    const hitRate = decisive.length > 0 ? Number((wonCount / decisive.length).toFixed(3)) : 0;

    let totalBrier = 0;
    let totalLogLoss = 0;
    let totalProfit = 0;
    let totalClv = 0;
    let pricedCount = 0;

    decisive.forEach((p) => {
      totalBrier += p.brierError ?? 0;
      totalLogLoss += p.logLoss ?? 0;
      if (p.odds > 1.0) {
        totalProfit += p.profitUnits ?? 0;
        totalClv += p.edge ?? 0;
        pricedCount++;
      }
    });

    const brierScore = decisive.length > 0 ? Number((totalBrier / decisive.length).toFixed(3)) : 0;
    const logLoss = decisive.length > 0 ? Number((totalLogLoss / decisive.length).toFixed(3)) : 0;
    const yieldRoi = pricedCount > 0 ? Number(((totalProfit / pricedCount) * 100).toFixed(1)) : 0;
    const averageClv = pricedCount > 0 ? Number(((totalClv / pricedCount) * 100).toFixed(1)) : 0;

    const isMultiGoalsRecord = (p: ForwardPickRecord) => {
      const code = (p.marketCode || '').toUpperCase();
      return (
        p.marketFamily === 'multi_goals' ||
        code.startsWith('MULTI_GOALS_') ||
        code.startsWith('TEAM_MULTI_GOALS_') ||
        code.startsWith('FH_MULTI_GOALS_')
      );
    };
    const mgAll = this.ledger.filter(isMultiGoalsRecord);
    const mgSettled = settled.filter(isMultiGoalsRecord);
    const mgDecisive = mgSettled.filter((p) => p.settlementStatus === 'WON' || p.settlementStatus === 'LOST');
    const mgWon = mgSettled.filter((p) => p.settlementStatus === 'WON').length;
    const mgLost = mgSettled.filter((p) => p.settlementStatus === 'LOST').length;
    const mgVoid = mgSettled.filter((p) => p.settlementStatus === 'PUSH' || p.settlementStatus === 'VOID').length;
    const mgBrierSum = mgDecisive.reduce((acc, p) => acc + (p.brierError ?? 0), 0);
    const mgLogLossSum = mgDecisive.reduce((acc, p) => acc + (p.logLoss ?? 0), 0);

    return {
      totalSettled: settled.length,
      totalPending: pending.length,
      brierScore,
      logLoss,
      hitRate,
      wonCount,
      lostCount,
      pushCount,
      yieldRoi,
      averageClv,
      calibrationEce: 0,
      modelVersion: 'v2.5.8',
      settledPicks: settled,
      pendingPicks: pending,
      multiGoalsMetrics: {
        totalPicks: mgAll.length,
        settledCount: mgSettled.length,
        wonCount: mgWon,
        lostCount: mgLost,
        voidCount: mgVoid,
        hitRate: mgDecisive.length > 0 ? Number((mgWon / mgDecisive.length).toFixed(3)) : 0,
        brierScore: mgDecisive.length > 0 ? Number((mgBrierSum / mgDecisive.length).toFixed(4)) : 0,
        logLoss: mgDecisive.length > 0 ? Number((mgLogLossSum / mgDecisive.length).toFixed(4)) : 0,
      },
    };
  }

  public getPickRevisions(fixtureId: string): PickRevisionRecord[] {
    const list: PickRevisionRecord[] = [];
    const matches = this.ledger.filter((p) => p.fixtureId === fixtureId);
    matches.forEach((m) => {
      const revNum = m.revisionNumber ?? (m.id.includes('_rev2') ? 2 : 1);
      list.push({
        id: m.id,
        pickId: m.parentPickId || m.id,
        fixtureId: m.fixtureId,
        revisionNumber: revNum,
        label: revNum === 1 ? 'Revision 1 (Pre-lineup)' : 'Revision 2 (Post-lineup)',
        recordedAt: m.recordedAt,
        kickoffTime: m.kickoffTime,
        marketCode: m.marketCode,
        marketName: m.market,
        selection: m.selection,
        probability: m.probability,
        odds: m.odds,
        lineupStatus: m.lineupStatus || (revNum === 1 ? 'pre-lineup' : 'confirmed'),
        changeSummary: m.changeSummary || (revNum === 1 ? 'Pre-lineup baseline pick' : 'Post-lineup team sheet update'),
        keyPlayerOutFlag: m.keyPlayerOutFlag ?? false,
        keyPlayerOutName: m.keyPlayerOutName,
        recordHash: m.recordHash,
        gradingStatus: m.gradingStatus,
        settlementStatus: m.settlementStatus,
        actualScore: m.actualScore,
        brierError: m.brierError,
        logLoss: m.logLoss,
      });
    });

    return list.sort((a, b) => a.revisionNumber - b.revisionNumber);
  }

  public recordLineupRevision(
    parentPickId: string,
    revisionData: Partial<PickRevisionRecord>
  ): PickRevisionRecord {
    const parent = this.ledger.find((p) => p.id === parentPickId);
    if (!parent) {
      throw new Error(`Parent pick ${parentPickId} not found in forward pick ledger`);
    }
    const nowIso = revisionData.recordedAt || new Date().toISOString();
    const revId = `${parentPickId}_rev2`;
    const prob = revisionData.probability ?? parent.probability;
    const odds = revisionData.odds ?? parent.odds;
    const marketCode = revisionData.marketCode || parent.marketCode;
    const hasOdds = typeof odds === 'number' && odds > 1.0;

    const newRecord: ForwardPickRecord = {
      id: revId,
      parentPickId,
      fixtureId: revisionData.fixtureId || parent.fixtureId,
      fixtureName: parent.fixtureName,
      competition: parent.competition,
      competitionCode: parent.competitionCode,
      kickoffTime: parent.kickoffTime,
      recordedAt: nowIso,
      modelVersion: parent.modelVersion,
      marketCode,
      market: revisionData.marketName || parent.market,
      line: parent.line ?? null,
      selection: revisionData.selection || parent.selection,
      probability: prob,
      odds: hasOdds ? odds : 0,
      impliedProbability: hasOdds ? Number((1 / odds).toFixed(4)) : 0,
      edge: hasOdds ? Number((prob - 1 / odds).toFixed(4)) : 0,
      confidenceTier: parent.confidenceTier,
      recordHash: generateRecordHash({
        fixtureId: parent.fixtureId,
        marketCode,
        line: parent.line ?? null,
        probability: prob,
        modelVersion: parent.modelVersion,
        recordedAt: nowIso,
      }),
      isImmutable: true,
      gradingStatus: 'PENDING',
      revisionNumber: 2,
      lineupStatus: 'confirmed',
      changeSummary: revisionData.changeSummary || 'Post-lineup official team sheet revision',
      keyPlayerOutFlag: revisionData.keyPlayerOutFlag ?? false,
      keyPlayerOutName: revisionData.keyPlayerOutName,
    };

    const existingIdx = this.ledger.findIndex((p) => p.id === revId);
    if (existingIdx !== -1) {
      this.ledger[existingIdx] = newRecord;
    } else {
      this.ledger.push(newRecord);
    }
    this.persist();

    return {
      id: newRecord.id,
      pickId: parentPickId,
      fixtureId: newRecord.fixtureId,
      revisionNumber: 2,
      label: 'Revision 2 (Post-lineup)',
      recordedAt: newRecord.recordedAt,
      kickoffTime: newRecord.kickoffTime,
      marketCode: newRecord.marketCode,
      marketName: newRecord.market,
      selection: newRecord.selection,
      probability: newRecord.probability,
      odds: newRecord.odds,
      lineupStatus: 'confirmed',
      changeSummary: newRecord.changeSummary || '',
      keyPlayerOutFlag: newRecord.keyPlayerOutFlag ?? false,
      keyPlayerOutName: newRecord.keyPlayerOutName,
      recordHash: newRecord.recordHash,
      gradingStatus: 'PENDING',
    };
  }
}

export const forwardPickLedger = new ForwardPickLedgerService();
