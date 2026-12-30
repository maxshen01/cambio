import assert from 'node:assert/strict';
import test from 'node:test';
import { parseBotCount } from '../../src/bots/config.js';

test('missing, blank or zero BOT_COUNT leaves all seats available to humans', () => {
  for (const value of [undefined, '', '  ', '0']) assert.equal(parseBotCount(value), 0);
});

test('BOT_COUNT permits one to three bots and always reserves a human seat', () => {
  for (const count of [1, 2, 3]) assert.equal(parseBotCount(` ${count} `), count);
  for (const value of ['-1', '1.5', '4', '10', '2bots', 'three']) {
    assert.throws(() => parseBotCount(value), /BOT_COUNT/);
  }
});
