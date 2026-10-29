// Prestige levels, achievements, guided goals and daily challenges.
import { PRESTIGE_LEVELS } from '../data/museum.js';
import { ACHIEVEMENTS, GOALS, CHALLENGES } from '../data/progress.js';
import { rand } from '../core/rng.js';
import { niceRound } from '../core/format.js';

export function levelFor(points) {
  let lvl = PRESTIGE_LEVELS[0];
  for (const l of PRESTIGE_LEVELS) if (points >= l.points) lvl = l;
  return lvl;
}
export function nextLevel(level) { return PRESTIGE_LEVELS.find(l => l.level === level + 1) || null; }
export function levelName(level) { return (PRESTIGE_LEVELS.find(l => l.level === level) || PRESTIGE_LEVELS[0]).name; }

// Returns the new level object when a level-up happened.
export function addPrestige(state, pts) {
  if (!pts) return null;
  state.prestige.points = Math.max(0, state.prestige.points + pts);
  const lvl = levelFor(state.prestige.points);
  if (lvl.level > state.prestige.level) {
    state.prestige.level = lvl.level;
    return lvl;
  }
  return null;
}

export function checkAchievements(state) {
  const unlocked = [];
  for (const a of ACHIEVEMENTS) {
    if (state.achievements[a.id]) continue;
    try {
      if (a.check(state)) { state.achievements[a.id] = state.time.day; unlocked.push(a); }
    } catch (e) { /* a broken check must never break the game */ }
  }
  return unlocked;
}

export function currentGoal(state) { return GOALS[state.goals.index] || null; }

export function checkGoals(state) {
  const done = [];
  let guard = 0;
  while (guard++ < GOALS.length) {
    const g = GOALS[state.goals.index];
    if (!g) break;
    let ok = false;
    try { ok = g.check(state); } catch (e) { ok = false; }
    if (!ok) break;
    state.goals.index++;
    done.push(g);
  }
  return done;
}

export function challengeReward(level) { return niceRound(220 * Math.pow(2.7, level - 1)); }

export function makeChallenges(state, rng = rand) {
  const picks = rng.shuffle(CHALLENGES).slice(0, 3);
  const lvl = state.prestige.level;
  const list = picks.map(c => {
    let n = rng.int(c.n[0], c.n[1]);
    if (c.metric === 'visitors') n = Math.round(n * (1 + (lvl - 1) * 0.6));
    if (c.metric === 'tickets') n = niceRound(n * Math.pow(2.2, lvl - 1));
    const base = c.metric === 'bestRatingToday' || c.metric === 'premiumSales' ? 0 : metricValue(state, c.metric);
    return {
      id: c.id, metric: c.metric, n, base, money: !!c.money,
      text: c.text.replace('{n}', c.money ? `€${n.toLocaleString('en-US')}` : n),
      reward: niceRound(challengeReward(lvl) * c.reward), done: false,
    };
  });
  state.challenges = { day: state.time.day, list };
}

export function metricValue(state, metric) {
  switch (metric) {
    case 'sales': return state.stats.sales;
    case 'visitors': return state.stats.visitors;
    case 'created': return state.stats.created;
    case 'reviews': return state.stats.reviews;
    case 'tickets': return state.stats.ticketIncome;
    case 'bestRatingToday': return state.today.bestRating || 0;
    case 'premiumSales': return state.today.premiumSales || 0;
    default: return 0;
  }
}

export function challengeProgress(state, c) {
  const v = metricValue(state, c.metric);
  if (c.metric === 'bestRatingToday') return v >= c.n ? c.n : 0;
  return Math.max(0, Math.round(v - c.base));
}

export function checkChallenges(state) {
  const done = [];
  for (const c of state.challenges.list) {
    if (c.done) continue;
    if (challengeProgress(state, c) >= c.n) { c.done = true; done.push(c); }
  }
  return done;
}
