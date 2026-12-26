export async function getSlipCalibrationTable(_options?: any): Promise<{
  legs: any[];
  overTime: any[];
  sampleSize: number;
  brierScore: number | null;
}> {
  return {
    legs: [],
    overTime: [],
    sampleSize: 0,
    brierScore: null,
  };
}
