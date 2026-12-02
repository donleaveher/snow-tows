import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { steps, stormLayout, scatterLayout, placeLabels, topMovers, gapCategory, diverging } from '../src/lib/story/storyModel.mjs';

const story = JSON.parse(readFileSync(new URL('../static/data/story.json', import.meta.url)));

test('story data reconciles with the FP2 analysis', () => {
  assert.equal(story.storms.length, 29);
  assert.equal(story.storms.reduce((n, s) => n + s.tows, 0), 27839);
  assert.equal(story.neighborhoods.reduce((n, h) => n + h.snowTows, 0), 5355);
  assert.equal(story.neighborhoods.reduce((n, h) => n + h.ordinaryTows, 0), 1262);
  assert.ok(Math.abs(story.neighborhoods.reduce((n, h) => n + h.gap, 0)) < 1e-6);
});

test('poverty groups keep tied rates together and share city-wide denominators', () => {
  const ungrouped = story.neighborhoods.filter(h => !h.povertyGroup);
  assert.deepEqual(ungrouped.map(h => h.name), ['Humboldt Industrial Area']);
  for (const key of ['snowShare', 'ordinaryShare']) {
    const total = story.povertyGroups.reduce((n, g) => n + g[key], 0) + ungrouped.reduce((n, h) => n + h[key], 0);
    assert.ok(Math.abs(total - 100) < 1e-6, key);
  }
  const groupsByRate = new Map();
  for (const h of story.neighborhoods.filter(h => h.povertyGroup)) {
    const rate = Math.round(h.poverty * 1e6);
    groupsByRate.set(rate, new Set([...(groupsByRate.get(rate) ?? []), h.povertyGroup]));
  }
  assert.ok([...groupsByRate.values()].every(groups => groups.size === 1));
});

test('storm columns stack to their totals and leave one gap slot for quarantined storms', () => {
  const { columns, gapX, y } = stormLayout(story.storms);
  for (const c of columns) {
    const h = c.segments.reduce((n, s) => n + s.h, 0);
    assert.ok(Math.abs((430 - h) - y(c.tows)) < 1e-6);
  }
  assert.ok(gapX > columns.find(c => !c.late && c.name === 'Spruce').x);
  assert.ok(gapX < columns.find(c => c.late).x);
});

test('scatter keeps neighborhoods with data and uses a square-root y scale', () => {
  const { points, y, yMax, xTicks } = scatterLayout(story.neighborhoods, 'noVehicle');
  assert.equal(points.length, 86);
  assert.ok(yMax >= Math.max(30, ...story.neighborhoods.map(h => h.perStreetKm ?? 0)));
  assert.ok(points.every(p => p.y >= 90));
  assert.equal(y(0), 470);
  assert.equal(y(yMax), 90);
  assert.ok(Math.abs(y(yMax / 4) - (470 - 0.5 * 380)) < 1e-9);
  assert.equal(scatterLayout(story.neighborhoods, 'noVehicle', { yMax: 30 }).y(30), 90);
  assert.deepEqual(xTicks, [0, 20, 40, 60]);
});

test('annotated scatter labels never overlap each other, on desktop or phone type, for every x-axis', () => {
  const names = ["Steven's Square - Loring Heights", 'East Bde Maka Ska', 'South Uptown', 'Marcy Holmes', 'Camden Industrial', 'Jordan'];
  const cross = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
  const right = 560;
  // Desktop type on the full plot, phone type on the shorter phone plot.
  for (const [fontSize, bottom] of [[12, 470], [18, 340]]) for (const xKey of ['noVehicle', 'renters', 'poverty', 'age1824']) {
    const { points } = scatterLayout(story.neighborhoods, xKey, { bottom });
    const items = points.filter(p => names.includes(p.name)).map(p => ({ ...p, label: p.name.split(' - ')[0] }));
    const labels = placeLabels(items, { fontSize, xMax: right + 16, obstacles: points.filter(p => gapCategory(p.row.gap) !== 'flat' || names.includes(p.name)) });
    assert.equal(labels.length, 6);
    labels.forEach((a, i) => labels.slice(i + 1).forEach(b => assert.ok(!cross(a.box, b.box), `${xKey} ${fontSize}px: ${a.label} / ${b.label}`)));
    assert.ok(labels.every(l => l.box.x0 >= 84 && l.box.x1 <= right + 16), `${xKey} ${fontSize}px stays inside the plot`);
  }
});

test('movers, categories and colors follow the share gap', () => {
  const movers = topMovers(story.neighborhoods);
  assert.equal(movers[0].name, 'Marcy Holmes');
  assert.equal(movers.at(-1).name, 'Jordan');
  assert.equal(gapCategory(2), 'gain');
  assert.equal(gapCategory(-2.5), 'loss');
  assert.equal(gapCategory(0.4), 'flat');
  assert.notEqual(diverging(5, 10), diverging(-5, 10));
});

test('every step names a known view and each scene starts with a title', () => {
  const views = new Set(['year', 'year-slice', 'storms', 'storms-avg', 'storms-snow', 'map-snow', 'map-ordinary', 'map-gap', 'dumbbell', 'scatter', 'scatter-notes', 'groups', 'phillips', 'explore']);
  assert.ok(steps.every(s => views.has(s.view)));
  for (const scene of [1, 2, 3, 4, 5]) assert.ok(steps.find(s => s.scene === scene).sceneTitle);
});
