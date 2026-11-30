export function getTeamInitials(name: string): string {
  if (!name) return 'FC';
  const cleaned = name
    .replace(/\b(FC|CF|BSC|AFC|SC|FK|AC|AS|SS)\b/gi, '')
    .trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  return cleaned.slice(0, 3).toUpperCase();
}

export function getTeamBadgeColor(teamIdOrName: string): string {
  const key = (teamIdOrName || 'team').trim();
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = key.charCodeAt(i) + ((hash << 5) - hash);
  }
  const colors = [
    '#253346',
    '#3D242B',
    '#1B3838',
    '#3B3120',
    '#2E2741',
    '#1B2E3E',
  ];
  return colors[Math.abs(hash) % colors.length];
}
