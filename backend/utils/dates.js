
export function todayText() {
  return new Date().toLocaleDateString('en-CA');
}

export function daysBetween(from, to) {
  const millisecondsPerDay = 24 * 60 * 60 * 1000;
  return Math.round((Date.parse(to) - Date.parse(from)) / millisecondsPerDay);
}