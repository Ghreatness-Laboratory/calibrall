// CALIBRALL: Loaded Walk-Forward Basketball Calibration Parameters & Runtime Calibrator
import calibratedData from './calibratedParams.json';
import { BasketballLeague, BasketballMarketCategory } from './markets';
import {
  BasketballCalibratorType,
  BasketballExtendedMarket,
  CalibratedBasketballParamsFile,
  FamilyBacktestReport,
  applyCalibratorByType,
} from './calibration';

export const BASKETBALL_CALIBRATION_PARAMS_STEP_KEY = 'basketball_calibration_params';
export const CALIBRATED_BASKETBALL_PARAMS = calibratedData as CalibratedBasketballParamsFile;

export function getFamilyBacktestReport(
  league: BasketballLeague,
  category: BasketballExtendedMarket
): FamilyBacktestReport<BasketballExtendedMarket> | null {
  const leagueSummary = CALIBRATED_BASKETBALL_PARAMS.leagues?.[league];
  if (!leagueSummary) return null;
  const fromPrimary = leagueSummary.families?.find((f) => f.marketCategory === category);
  if (fromPrimary) return fromPrimary;
  return leagueSummary.extendedFamilies?.find((f) => f.marketCategory === category) || null;
}

export function getBasketballCalibratorVersion(
  league?: BasketballLeague,
  market?: BasketballExtendedMarket
): string {
  if (league && market) {
    const report = getFamilyBacktestReport(league, market);
    if (report?.calibratorVersion) return report.calibratorVersion;
  }
  if (league) {
    const leagueSummary = CALIBRATED_BASKETBALL_PARAMS.leagues?.[league];
    if (leagueSummary?.calibratorVersion) return leagueSummary.calibratorVersion;
  }
  return (
    CALIBRATED_BASKETBALL_PARAMS.calibratorVersion ||
    `bb_cal_v1_${String(CALIBRATED_BASKETBALL_PARAMS.generatedAt || 'unknown').slice(0, 10).replace(/-/g, '')}`
  );
}

export function calibrateBasketballExtendedProbability(
  league: BasketballLeague,
  market: BasketballExtendedMarket,
  rawProbability: number
): {
  calibratedProbability: number;
  calibratorType: BasketballCalibratorType;
  calibratorVersion: string;
  passedBaseline: boolean;
  familyReport: FamilyBacktestReport<BasketballExtendedMarket> | null;
} {
  const report = getFamilyBacktestReport(league, market);
  const calibratorVersion = getBasketballCalibratorVersion(league, market);

  if (!report || report.sampleSize < 100) {
    return {
      calibratedProbability: Math.max(0.01, Math.min(0.99, rawProbability)),
      calibratorType: 'raw',
      calibratorVersion,
      passedBaseline: false,
      familyReport: report,
    };
  }

  const cal = applyCalibratorByType(rawProbability, report.calibratorType, {
    platt: report.platt,
    beta: report.beta,
    isotonicCurve: report.isotonicCurve,
  });

  const passedEceGate =
    report.ece <= 0.05 &&
    (report.rawEce === undefined || report.ece <= report.rawEce + 0.005);

  return {
    calibratedProbability: Math.round(Math.max(0.01, Math.min(0.99, cal)) * 10000) / 10000,
    calibratorType: report.calibratorType,
    calibratorVersion,
    passedBaseline: Boolean(report.passedBaseline && passedEceGate),
    familyReport: report,
  };
}

export async function loadCalibratedBasketballParamsFromSupabase(): Promise<CalibratedBasketballParamsFile | null> {
  try {
    const { persistenceBackendInfo, supabase } = await import('@/lib/supabase/client');
    const backend = persistenceBackendInfo();
    if (!backend.isRemoteSupabase || !supabase) return null;
    const { data, error } = await supabase
      .from('calibration_state')
      .select('metadata')
      .eq('step_key', BASKETBALL_CALIBRATION_PARAMS_STEP_KEY)
      .maybeSingle();
    if (error || !data?.metadata || typeof data.metadata !== 'object') return null;
    const meta = data.metadata as CalibratedBasketballParamsFile;
    if (!meta.leagues || typeof meta.leagues !== 'object') return null;
    return meta;
  } catch {
    return null;
  }
}

export function calibrateBasketballProbability(
  league: BasketballLeague,
  category: BasketballMarketCategory,
  rawProbability: number
): {
  calibratedProbability: number;
  calibratorType: BasketballCalibratorType;
  calibratorVersion: string;
  passedBaseline: boolean;
  familyReport: FamilyBacktestReport<BasketballExtendedMarket> | null;
} {
  return calibrateBasketballExtendedProbability(league, category, rawProbability);
}
