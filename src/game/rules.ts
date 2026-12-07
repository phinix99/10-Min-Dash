export const GAME_CONFIG = {
  DURATION_SECONDS: 24,
  TIME_BOOST_SECONDS: 3,
  MAX_TIME_BOOSTS: 4,
  TIME_BOOST_POINTS: 20,
  BASE_POINTS: 10,
  MAX_COMBO: 4,
  HAZARD_SCORE_PENALTY: 20,
  MIN_DELIVERY_MINS: 4.2,
  MAX_DELIVERY_MINS: 9.6,
  CRATE_MAX_TILT_RAD: 0.24,
  DISCOUNT_MIN_PERCENT: 15,
  DISCOUNT_MAX_PERCENT: 25,
  DISCOUNT_MAX_SCORE: 1000,
} as const;

export interface DiscountOffer {
  percent: number;
  code: string;
  isMax: boolean;
  nextPercentScore: number | null;
}

export type ItemCategory = 'coffee' | 'snacks' | 'produce' | 'charger' | 'timeboost' | 'hazard';

export interface SpawnCurveParams {
  fallSpeedMultiplier: number;
  spawnIntervalSec: number;
  hazardProbability: number;
}

export interface CatchOutcome {
  streak: number;
  combo: number;
  pointsAwarded: number;
  score: number;
  itemsDelivered: number;
  maxCombo: number;
  comboTierIncreased: boolean;
}

export interface TimeBoostOutcome {
  remaining: number;
  totalDuration: number;
  bonusSeconds: number;
  pointsAwarded: number;
  score: number;
  timeBoostsCollected: number;
}

export interface HazardOutcome {
  streak: number;
  combo: number;
  score: number;
  hazardsHit: number;
  hadCombo: boolean;
}

/**
 * Computes combo multiplier (x1..x4) from consecutive catch streak.
 * 0-2 -> x1, 3-5 -> x2, 6-9 -> x3, 10+ -> x4
 */
export function getComboMultiplier(streak: number): number {
  if (streak >= 10) return 4;
  if (streak >= 6) return 3;
  if (streak >= 3) return 2;
  return 1;
}

/**
 * Computes score-dependent discount offer from 15% up to 25% (+1% per 100 pts).
 */
export function computeDiscountOffer(score: number): DiscountOffer {
  const safeScore = Math.max(0, Math.floor(score));
  const span = GAME_CONFIG.DISCOUNT_MAX_PERCENT - GAME_CONFIG.DISCOUNT_MIN_PERCENT;
  const ptsPerPercent = GAME_CONFIG.DISCOUNT_MAX_SCORE / span;
  const extra = Math.min(span, Math.floor(safeScore / ptsPerPercent));
  const percent = GAME_CONFIG.DISCOUNT_MIN_PERCENT + extra;
  const isMax = percent >= GAME_CONFIG.DISCOUNT_MAX_PERCENT;
  return {
    percent,
    code: `ZIP${percent}`,
    isMax,
    nextPercentScore: isMax ? null : (extra + 1) * ptsPerPercent,
  };
}

/**
 * Applies catching an essential item and returns updated score/combo state.
 */
export function applyEssentialCatch(state: {
  streak: number;
  score: number;
  itemsDelivered: number;
  maxCombo: number;
}): CatchOutcome {
  const prevCombo = getComboMultiplier(state.streak);
  const nextStreak = state.streak + 1;
  const nextCombo = getComboMultiplier(nextStreak);
  const pointsAwarded = GAME_CONFIG.BASE_POINTS * nextCombo;
  return {
    streak: nextStreak,
    combo: nextCombo,
    pointsAwarded,
    score: state.score + pointsAwarded,
    itemsDelivered: state.itemsDelivered + 1,
    maxCombo: Math.max(state.maxCombo, nextCombo),
    comboTierIncreased: nextCombo > prevCombo,
  };
}

/**
 * Applies catching an Express +3s Clock boost: extends remaining time (up to 36s total)
 * and awards +20 bonus points without disrupting combo streak.
 */
export function applyTimeBoostCatch(state: {
  remaining: number;
  totalDuration: number;
  score: number;
  timeBoostsCollected: number;
}): TimeBoostOutcome {
  const bonusSeconds = GAME_CONFIG.TIME_BOOST_SECONDS;
  const pointsAwarded = GAME_CONFIG.TIME_BOOST_POINTS;
  return {
    remaining: state.remaining + bonusSeconds,
    totalDuration: state.totalDuration + bonusSeconds,
    bonusSeconds,
    pointsAwarded,
    score: state.score + pointsAwarded,
    timeBoostsCollected: state.timeBoostsCollected + 1,
  };
}

/**
 * Applies hitting a hazard cone: resets streak/combo and deducts a -20 traffic score penalty
 * without ever ending the playable ad early.
 */
export function applyHazardHit(state: {
  streak: number;
  score: number;
  hazardsHit: number;
}): HazardOutcome {
  const hadCombo = getComboMultiplier(state.streak) > 1 || state.streak > 0;
  return {
    streak: 0,
    combo: 1,
    score: Math.max(0, state.score - GAME_CONFIG.HAZARD_SCORE_PENALTY),
    hazardsHit: state.hazardsHit + 1,
    hadCombo,
  };
}

/**
 * Smooth 3-phase arcade ramp across extended 24s-36s sessions (normalized over 32s).
 * Keeps opening brisk and readable while building into a sharp late-run sprint for 1000+ (25% OFF).
 */
export function getDifficultyAtElapsed(elapsedSec: number): SpawnCurveParams {
  const progress = Math.max(0, Math.min(1, elapsedSec / 32));
  const fallSpeedMultiplier = 1.22 + progress * 0.88;
  const spawnIntervalSec = 0.46 - progress * 0.21;
  const hazardProbability = progress < 0.08 ? 0.2 : 0.3 + progress * 0.17;
  return {
    fallSpeedMultiplier,
    spawnIntervalSec,
    hazardProbability,
  };
}

/**
 * Computes realistic simulated quick-commerce delivery time under 10 mins.
 */
export function computeDeliveryMinutes(itemsDelivered: number, score: number): number {
  const performance = Math.min(1, (itemsDelivered * 14 + score * 0.55) / 1500);
  const raw =
    GAME_CONFIG.MAX_DELIVERY_MINS -
    performance * (GAME_CONFIG.MAX_DELIVERY_MINS - GAME_CONFIG.MIN_DELIVERY_MINS);
  return Math.round(raw * 10) / 10;
}

/**
 * Computes horizontal crate tilt in radians from horizontal velocity (px/s).
 */
export function computeCrateTilt(vx: number): number {
  const maxTilt = GAME_CONFIG.CRATE_MAX_TILT_RAD;
  return Math.max(-maxTilt, Math.min(maxTilt, vx * 0.00034));
}

/**
 * Circle-vs-rounded-crate hitbox check (crisp essential catch, fair cone graze).
 */
export function checkCrateCollision(
  itemX: number,
  itemY: number,
  itemRadius: number,
  crateX: number,
  crateY: number,
  crateW: number,
  crateH: number,
  isHazard: boolean,
): boolean {
  const padX = isHazard ? -3 : 3;
  const padY = isHazard ? -2 : 3;
  const halfW = Math.max(10, crateW * 0.5 + padX);
  const halfH = Math.max(10, crateH * 0.5 + padY);
  const closestX = Math.max(crateX - halfW, Math.min(itemX, crateX + halfW));
  const closestY = Math.max(crateY - halfH, Math.min(itemY, crateY + halfH));
  const dx = itemX - closestX;
  const dy = itemY - closestY;
  const effectiveR = isHazard ? itemRadius * 0.81 : itemRadius * 0.9;
  return dx * dx + dy * dy <= effectiveR * effectiveR;
}
