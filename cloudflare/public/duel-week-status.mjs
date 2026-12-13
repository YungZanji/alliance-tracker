export function duelWeekStatus(outcome) {
  const won = Number(outcome.pointsWon || 0);
  const lost = Number(outcome.pointsLost || 0);
  const settledPoints = won + lost;
  const totalPoints = Number(outcome.totalPoints || 13);
  const threshold = Number(outcome.winThreshold || 7);
  let label;
  if (settledPoints === totalPoints || outcome.scoringEnded) {
    if (won >= threshold) label = 'Week won';
    else if (lost >= threshold) label = 'Week lost';
    else label = 'Results pending';
  } else if (settledPoints === 0) {
    label = 'Awaiting results';
  } else {
    label = won > lost ? 'Leading' : won < lost ? 'Losing' : 'Tied';
  }
  return `${won}–${lost} · ${label}`;
}
