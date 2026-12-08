// Personal settings (src/config.js). Fake values only. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULTS, browserConfig, graduationLabel, resolveConfig } from '../src/config.js';

test('the committed example file matches the code defaults', () => {
  const example = JSON.parse(readFileSync(new URL('../momentum.config.example.json', import.meta.url), 'utf8'));
  assert.deepEqual(example, DEFAULTS);
});

test('no config file means the defaults', () => {
  assert.deepEqual(resolveConfig(undefined), DEFAULTS);
  assert.deepEqual(resolveConfig({}), DEFAULTS);
});

test('valid values are used, bad ones fall back one by one', () => {
  const c = resolveConfig({
    graduation: '2028-13',
    payFloor: -5,
    payTarget: 90000,
    maxYears: '4',
    homeZone: 'Not/AZone',
    keywords: { titleStrong: '(unclosed', titleRelated: 'example' },
    roleLabels: { primary: 'Example Co roles', work: '' },
  });
  assert.equal(c.graduation, DEFAULTS.graduation);
  assert.equal(c.payFloor, DEFAULTS.payFloor);
  assert.equal(c.payTarget, 90000);
  assert.equal(c.maxYears, DEFAULTS.maxYears);
  assert.equal(c.homeZone, DEFAULTS.homeZone);
  assert.equal(c.keywords.titleStrong, DEFAULTS.keywords.titleStrong);
  assert.equal(c.keywords.titleRelated, 'example');
  assert.equal(c.roleLabels.primary, 'Example Co roles');
  assert.equal(c.roleLabels.work, DEFAULTS.roleLabels.work);
});

test('the browser never gets the career-ops or job-bot paths', () => {
  const b = browserConfig({ careerOpsDir: '../example', jobBotFeed: '../example.json', graduation: '2027-01' });
  assert.equal('careerOpsDir' in b, false);
  assert.equal('jobBotFeed' in b, false);
  assert.equal(b.graduation, '2027-01');
});

test('graduation label', () => {
  assert.equal(graduationLabel('2027-08'), 'August 2027');
});
