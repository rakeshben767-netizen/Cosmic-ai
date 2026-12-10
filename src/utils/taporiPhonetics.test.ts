import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTaporiTextForSpeech } from './taporiPhonetics.ts';

test('normalizeTaporiTextForSpeech converts Tapori words into unambiguous Devanagari for Badmash TTS', () => {
  const input = 'Abe Bhidu, apun ka kadak jawab sun—jhakaas rapchik logic hai, lafda aur shaanapati band kar daaba aur dabba mat ban!';
  const normalized = normalizeTaporiTextForSpeech(input, 'badmash');

  assert.match(normalized, /अबे/);
  assert.match(normalized, /भिडू/);
  assert.match(normalized, /अपुन/);
  assert.match(normalized, /कड़क/);
  assert.match(normalized, /झकास/);
  assert.match(normalized, /रपचिक/);
  assert.match(normalized, /लफड़ा/);
  assert.match(normalized, /शाणापती/);
  assert.match(normalized, /डाबा/);
  assert.match(normalized, /डब्बा/);
  assert.doesNotMatch(normalized, /\bbhiru\b/i);
});

test('normalizeTaporiTextForSpeech fixes common multi-word Tapori idioms while preserving English words', () => {
  const input = 'Patli gali se satak le bantai, Kaccha Limbu ban ke Bol Bachchan mat kar over YouTube!';
  const normalized = normalizeTaporiTextForSpeech(input, 'badmash');

  assert.match(normalized, /पतली गली से सटक ले/);
  assert.match(normalized, /बंटाई/);
  assert.match(normalized, /कच्चा लिंबू/);
  assert.match(normalized, /बोल बच्चन/);
  assert.match(normalized, /YouTube/);
});

test('normalizeTaporiTextForSpeech keeps Normal mode text clean without Tapori conversion', () => {
  const input = 'Hello! Main aapki help kar sakti hoon.';
  const normalized = normalizeTaporiTextForSpeech(input, 'normal');
  assert.equal(normalized, input);
});
