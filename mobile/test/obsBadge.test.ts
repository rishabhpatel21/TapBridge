import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BADGE_POLL_INTERVAL_MS,
  NO_BADGE,
  badgeInfo,
  badgeLabel,
  describeSpan,
  formatBadgeTime,
  hasBadge,
  isObsControlOn,
  shouldAskBadge,
  shouldAskOnResume,
  shouldPollBadge
} from '../src/services/obsBadge';
import type { ObsState } from '../src/services/obsState';

const state = (overrides: Partial<ObsState> = {}): ObsState => ({
  available: true,
  streaming: false,
  recording: false,
  currentScene: 'Game',
  scenes: ['Game'],
  inputs: [],
  streamMs: null,
  recordMs: null,
  recordPaused: false,
  virtualCam: null,
  replayBuffer: null,
  micInput: null,
  ...overrides
});

const HOUR = 3_600_000;
const MIN = 60_000;
const SEC = 1_000;
const clock = { receivedAt: 1_000, now: 1_000 };

test('the time has no leading zero on the hours', () => {
  assert.equal(formatBadgeTime(HOUR + 24 * MIN + 8 * SEC), '1:24:08');
  assert.equal(formatBadgeTime(12 * MIN + 40 * SEC), '0:12:40');
  assert.equal(formatBadgeTime(0), '0:00:00');
  assert.equal(formatBadgeTime(10 * HOUR + 5 * SEC), '10:00:05');
  assert.equal(formatBadgeTime(Number.NaN), '0:00:00');
  assert.equal(formatBadgeTime(-5), '0:00:00');
  assert.equal(formatBadgeTime(null), '0:00:00');
});

test('the badge shows live, recording, both, or nothing', () => {
  const live = state({ streaming: true, streamMs: HOUR + 24 * MIN + 8 * SEC });
  assert.equal(badgeInfo(live, clock).live, 'LIVE 1:24:08');
  assert.equal(badgeInfo(live, clock).rec, null);
  const rec = state({ recording: true, recordMs: 12 * MIN + 40 * SEC });
  assert.equal(badgeInfo(rec, clock).rec, 'REC 0:12:40');
  assert.equal(badgeInfo(rec, clock).live, null);
  const both = state({ ...live, recording: true, recordMs: 12 * MIN + 40 * SEC });
  const info = badgeInfo(both, clock);
  assert.deepEqual([info.live, info.rec], ['LIVE 1:24:08', 'REC 0:12:40']);
  assert.equal(hasBadge(info), true);
  assert.deepEqual(badgeInfo(state(), clock), NO_BADGE);
  assert.equal(hasBadge(NO_BADGE), false);
  assert.deepEqual(badgeInfo(null, clock), NO_BADGE);
  assert.deepEqual(badgeInfo(state({ available: false, reason: 'not_running' }), clock), NO_BADGE);
});

test('the time moves on between answers, and a pause or a missing time holds it', () => {
  const live = state({ streaming: true, streamMs: 10 * SEC });
  assert.equal(badgeInfo(live, { receivedAt: 1_000, now: 6_000 }).live, 'LIVE 0:00:15');
  assert.equal(badgeInfo(live, { receivedAt: 6_000, now: 1_000 }).live, 'LIVE 0:00:10');
  const paused = state({ recording: true, recordPaused: true, recordMs: 10 * SEC });
  assert.equal(badgeInfo(paused, { receivedAt: 1_000, now: 61_000 }).rec, 'REC 0:00:10');
  const noTime = state({ streaming: true, streamMs: null, recording: true, recordMs: null });
  const info = badgeInfo(noTime, clock);
  assert.deepEqual([info.live, info.rec], ['LIVE', 'REC']);
});

test('a screen reader hears how long, and that it opens OBS controls', () => {
  const live = badgeInfo(state({ streaming: true, streamMs: HOUR + 24 * MIN + 8 * SEC }), clock);
  assert.equal(badgeLabel(live), 'Live for 1 hour 24 minutes. Open OBS controls');
  const rec = badgeInfo(state({ recording: true, recordMs: 12 * MIN }), clock);
  assert.equal(badgeLabel(rec), 'Recording for 12 minutes. Open OBS controls');
  const both = badgeInfo(
    state({ streaming: true, streamMs: 2 * HOUR, recording: true, recordMs: 30 * SEC }),
    clock
  );
  assert.equal(
    badgeLabel(both),
    'Live for 2 hours, Recording for less than a minute. Open OBS controls'
  );
  assert.equal(describeSpan(HOUR), '1 hour');
  assert.equal(describeSpan(MIN), '1 minute');
  assert.equal(describeSpan(null), 'a moment');
});

const here = { connected: true, appActive: true, homeVisible: true };

test('Home asks once per connection, only while it is on screen and the app is in front', () => {
  assert.equal(shouldAskBadge({ ...here, askedThisConnection: false }), true);
  assert.equal(shouldAskBadge({ ...here, askedThisConnection: true }), false);
  assert.equal(shouldAskBadge({ ...here, connected: false, askedThisConnection: false }), false);
  assert.equal(shouldAskBadge({ ...here, appActive: false, askedThisConnection: false }), false);
  assert.equal(shouldAskBadge({ ...here, homeVisible: false, askedThisConnection: false }), false);
});

test('polling every 10 seconds needs an answer, OBS control on, Home visible and nothing else polling', () => {
  const ok = { ...here, answered: true, controlOn: true, panelPolling: false };
  assert.equal(BADGE_POLL_INTERVAL_MS, 10_000);
  assert.equal(shouldPollBadge(ok), true);
  assert.equal(shouldPollBadge({ ...ok, answered: false }), false);
  assert.equal(shouldPollBadge({ ...ok, controlOn: false }), false);
  assert.equal(shouldPollBadge({ ...ok, panelPolling: true }), false);
  assert.equal(shouldPollBadge({ ...ok, homeVisible: false }), false);
  assert.equal(shouldPollBadge({ ...ok, appActive: false }), false);
  assert.equal(shouldPollBadge({ ...ok, connected: false }), false);
});

test('OBS control counts as on unless the PC says it is turned off', () => {
  assert.equal(isObsControlOn(null), false);
  assert.equal(isObsControlOn(state()), true);
  assert.equal(isObsControlOn(state({ available: false, reason: 'not_running' })), true);
  assert.equal(isObsControlOn(state({ available: false, reason: 'disabled' })), false);
});

test('coming back asks at once when the last answer is older than 10 seconds', () => {
  const base = { polling: true, answered: true, lastAnswerAt: 1_000, now: 1_000 + 10_001 };
  assert.equal(shouldAskOnResume(base), true);
  assert.equal(shouldAskOnResume({ ...base, now: 1_000 + 10_000 }), false);
  assert.equal(shouldAskOnResume({ ...base, now: 1_500 }), false);
  assert.equal(shouldAskOnResume({ ...base, polling: false }), false);
  // Before the PC has answered for the first time, only the one tracked ask goes out.
  assert.equal(shouldAskOnResume({ ...base, answered: false }), false);
  assert.equal(shouldAskOnResume({ ...base, lastAnswerAt: null }), false);
});

test('the badge polls on the Media tab and Home, but not while the OBS panel polls itself', () => {
  const ok = { ...here, answered: true, controlOn: true, panelPolling: false };
  assert.equal(shouldPollBadge(ok), true);
  assert.equal(shouldPollBadge({ ...ok, panelPolling: true }), false);
});
