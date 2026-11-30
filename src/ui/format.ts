const decimal = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });
const precise = new Intl.NumberFormat('zh-CN', { maximumSignificantDigits: 5 });
const deviation = new Intl.NumberFormat('zh-CN', {
  style: 'percent',
  maximumFractionDigits: 2,
  signDisplay: 'exceptZero',
});

export function formatNumber(value: number): string {
  return Math.abs(value) > 0 && Math.abs(value) < 0.01 ? precise.format(value) : decimal.format(value);
}

export function formatScale(value: number): string {
  if (value < 0.001 || value >= 1_000_000) return value.toExponential(4);
  return precise.format(value);
}

export function formatDeviation(percent: number): string {
  return deviation.format(percent / 100);
}
