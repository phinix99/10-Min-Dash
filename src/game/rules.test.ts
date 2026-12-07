import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  GAME_CONFIG,
  getComboMultiplier,
  computeDiscountOffer,
  applyEssentialCatch,
  applyTimeBoostCatch,
  applyHazardHit,
  getDifficultyAtElapsed,
  computeDeliveryMinutes,
  computeCrateTilt,
  checkCrateCollision,
} from './rules';

test('combo multiplier steps cleanly from x1 to x4', () => {
  assert.equal(getComboMultiplier(0), 1);
  assert.equal(getComboMultiplier(2), 1);
  assert.equal(getComboMultiplier(3), 2);
  assert.equal(getComboMultiplier(5), 2);
  assert.equal(getComboMultiplier(6), 3);
  assert.equal(getComboMultiplier(9), 3);
  assert.equal(getComboMultiplier(10), 4);
  assert.equal(getComboMultiplier(15), 4);
});

test('discount scales smoothly from 15% to 25% based on score (max at 1000+)', () => {
  assert.deepEqual(computeDiscountOffer(-10), {
    percent: 15,
    code: 'ZIP15',
    isMax: false,
    nextPercentScore: 100,
  });
  assert.deepEqual(computeDiscountOffer(0), {
    percent: 15,
    code: 'ZIP15',
    isMax: false,
    nextPercentScore: 100,
  });
  assert.deepEqual(computeDiscountOffer(99), {
    percent: 15,
    code: 'ZIP15',
    isMax: false,
    nextPercentScore: 100,
  });
  assert.deepEqual(computeDiscountOffer(100), {
    percent: 16,
    code: 'ZIP16',
    isMax: false,
    nextPercentScore: 200,
  });
  assert.deepEqual(computeDiscountOffer(500), {
    percent: 20,
    code: 'ZIP20',
    isMax: false,
    nextPercentScore: 600,
  });
  assert.deepEqual(computeDiscountOffer(1000), {
    percent: 25,
    code: 'ZIP25',
    isMax: true,
    nextPercentScore: null,
  });
  assert.deepEqual(computeDiscountOffer(1600), {
    percent: 25,
    code: 'ZIP25',
    isMax: true,
    nextPercentScore: null,
  });
});

test('catching essentials increments score with active combo multiplier', () => {
  let state = { streak: 0, score: 0, itemsDelivered: 0, maxCombo: 1 };
  const c1 = applyEssentialCatch(state);
  assert.equal(c1.pointsAwarded, 10);
  assert.equal(c1.combo, 1);
  assert.equal(c1.comboTierIncreased, false);

  state = { streak: 2, score: 20, itemsDelivered: 2, maxCombo: 1 };
  const c3 = applyEssentialCatch(state);
  assert.equal(c3.streak, 3);
  assert.equal(c3.combo, 2);
  assert.equal(c3.pointsAwarded, 20);
  assert.equal(c3.score, 40);
  assert.equal(c3.maxCombo, 2);
  assert.equal(c3.comboTierIncreased, true);
});

test('catching +3s Express Clock extends playtime up to 3x (24s to 36s) and awards bonus points', () => {
  assert.equal(GAME_CONFIG.DURATION_SECONDS, 24);
  assert.equal(
    GAME_CONFIG.DURATION_SECONDS + GAME_CONFIG.MAX_TIME_BOOSTS * GAME_CONFIG.TIME_BOOST_SECONDS,
    36,
  );
  const out = applyTimeBoostCatch({
    remaining: 11.5,
    totalDuration: 24,
    score: 240,
    timeBoostsCollected: 0,
  });
  assert.equal(out.remaining, 14.5);
  assert.equal(out.totalDuration, 27);
  assert.equal(out.bonusSeconds, 3);
  assert.equal(out.pointsAwarded, 20);
  assert.equal(out.score, 260);
  assert.equal(out.timeBoostsCollected, 1);
});

test('hazard hit resets combo and deducts -20 traffic penalty without ending game', () => {
  const out = applyHazardHit({ streak: 7, score: 80, hazardsHit: 0 });
  assert.equal(out.streak, 0);
  assert.equal(out.combo, 1);
  assert.equal(out.score, 60);
  assert.equal(out.hazardsHit, 1);
  assert.equal(out.hadCombo, true);

  // Never drops score below zero
  const lowOut = applyHazardHit({ streak: 0, score: 15, hazardsHit: 1 });
  assert.equal(lowOut.score, 0);
});

test('difficulty ramps cleanly across extended 24s-36s sessions', () => {
  const start = getDifficultyAtElapsed(0);
  const mid = getDifficultyAtElapsed(16);
  const end = getDifficultyAtElapsed(32);

  assert.ok(end.fallSpeedMultiplier > mid.fallSpeedMultiplier);
  assert.ok(mid.fallSpeedMultiplier > start.fallSpeedMultiplier);
  assert.ok(end.fallSpeedMultiplier >= 2.05 && end.fallSpeedMultiplier <= 2.15);
  assert.ok(end.spawnIntervalSec < start.spawnIntervalSec);
  assert.ok(end.hazardProbability > start.hazardProbability);
  assert.ok(end.hazardProbability >= 0.44 && end.hazardProbability <= 0.5);
});

test('simulated delivery time stays realistic and beats 10-min clock', () => {
  const zeroRun = computeDeliveryMinutes(0, 0);
  const midRun = computeDeliveryMinutes(22, 500);
  const proRun = computeDeliveryMinutes(45, 1150);

  assert.ok(zeroRun < 10 && zeroRun >= 8.5);
  assert.ok(midRun < zeroRun && midRun > proRun);
  assert.ok(proRun >= GAME_CONFIG.MIN_DELIVERY_MINS && proRun <= 5.8);
});

test('crate tilt clamps smoothly within bounds', () => {
  assert.equal(computeCrateTilt(0), 0);
  assert.equal(computeCrateTilt(10000), GAME_CONFIG.CRATE_MAX_TILT_RAD);
  assert.equal(computeCrateTilt(-10000), -GAME_CONFIG.CRATE_MAX_TILT_RAD);
});

test('collision detection is crisp for essentials and fair on cone grazes', () => {
  // Dead center hit
  assert.equal(checkCrateCollision(200, 600, 22, 200, 600, 84, 44, false), true);
  assert.equal(checkCrateCollision(200, 600, 22, 200, 600, 84, 44, true), true);
  // Far miss
  assert.equal(checkCrateCollision(50, 600, 22, 200, 600, 84, 44, false), false);
  // Grazing edge: caught for essential (42+3+19.8=64.8), spared for hazard (42-3+17.8=56.8)
  assert.equal(checkCrateCollision(261, 600, 22, 200, 600, 84, 44, false), true);
  assert.equal(checkCrateCollision(261, 600, 22, 200, 600, 84, 44, true), false);
});

test('index.html is a self-contained single-file playable ad with zero external CDNs', () => {
  const htmlPath = path.resolve(process.cwd(), 'index.html');
  const html = fs.readFileSync(htmlPath, 'utf-8');

  // Required brand & copy elements
  assert.match(html, /ZIP10/);
  assert.match(html, /BEAT THE/i);
  assert.match(html, /10-MIN/i);
  assert.match(html, /Catch essentials\. Dodge traffic\. Unlock 15–25% OFF\./i);
  assert.match(html, /TAP TO PLAY/i);
  assert.match(html, /computeDiscountOffer/);
  assert.match(html, /PLAY AGAIN/i);
  assert.match(html, /Playable Ads Lab #01 — Spec Concept by Pritam Roy/);
  assert.match(html, /https:\/\/pritam-visual-roi-portfolio\.vercel\.app/);

  // Zero external scripts, stylesheets, CDN links, or external images
  assert.doesNotMatch(html, /<script[^>]+src=/i, 'No external script tags allowed');
  assert.doesNotMatch(html, /<link[^>]+rel=["']stylesheet["']/i, 'No external CSS stylesheets allowed');
  assert.doesNotMatch(html, /fonts\.googleapis\.com|cdn\.|unpkg\.com|jsdelivr/i, 'No CDN URLs allowed');
  assert.doesNotMatch(html, /<img[^>]+src=["']https?:/i, 'No external images allowed');
});
