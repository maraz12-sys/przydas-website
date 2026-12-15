import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../src/pages/formularz.astro', import.meta.url), 'utf8');
const whiteContrast = hex => {
  const rgb = hex.match(/../g).map(pair => parseInt(pair,16) / 255)
    .map(x => x <= 0.04045 ? x/12.92 : ((x+0.055)/1.055)**2.4);
  return 1.05 / (0.05 + rgb[0]*0.2126 + rgb[1]*0.7152 + rgb[2]*0.0722);
};
test('white public form action text stays readable on both ends of its normal and hover gradients', () => {
  for (const suffix of ['',':hover']) {
    const selector = '.submit' + suffix + ',.success-action' + suffix + '{';
    const rule = source.split(selector)[1].split('}')[0];
    const background = rule.match(/linear-gradient\(([^)]+)\)/)[1];
    if (!suffix) assert.match(rule, /(?:^|;)color:#fff(?:;|$)/);
    const stops = background.match(/#[0-9a-f]{6}/ig);
    assert.ok(stops.length >= 2);
    for (const stop of stops) assert.ok(whiteContrast(stop.slice(1)) >= 4.5, stop);
  }
});
