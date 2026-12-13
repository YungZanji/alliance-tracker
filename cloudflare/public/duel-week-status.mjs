export function duelWeekStatus(outcome) {
  const won = Number(outcome.pointsWon || 0);
  const lost = Number(outcome.pointsLost || 0);
  const settledPoints = won + lost;
  const totalPoints = Number(outcome.totalPoints || 13);
  const threshold = Number(outcome.winThreshold || 7);
  const score = `${won}:${lost}`;
  let label;
  let tone = '';
  if (settledPoints === totalPoints || outcome.scoringEnded) {
    if (won >= threshold) {
      label = 'Win';
      tone = 'win';
    } else if (lost >= threshold) {
      label = 'Loss';
      tone = 'loss';
    } else {
      label = 'Results pending';
    }
  } else if (settledPoints === 0) {
    label = 'Awaiting results';
  } else {
    label = won > lost ? 'Leading' : won < lost ? 'Losing' : 'Tied';
    tone = won > lost ? 'win' : won < lost ? 'loss' : '';
  }
  return { score, label, tone };
}
