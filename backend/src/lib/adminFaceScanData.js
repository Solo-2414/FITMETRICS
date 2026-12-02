export const firstIdAnalyzerValue = (value) => {
  if (Array.isArray(value)) {
    return value.find((entry) => typeof entry?.value === 'string')?.value || '';
  }
  return typeof value === 'string' ? value : '';
};

export const normalizedNameFromIdAnalyzerScan = (scan) => {
  const fullName = firstIdAnalyzerValue(scan?.data?.fullName);
  if (fullName) return fullName;
  return ['firstName', 'middleName', 'lastName']
    .map((field) => firstIdAnalyzerValue(scan?.data?.[field]))
    .filter(Boolean)
    .join(' ');
};
