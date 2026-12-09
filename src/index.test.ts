import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { FACTORY_NAME, getFactoryBanner } from './index.js';

describe('foundation placeholder', () => {
  it('exposes factory name', () => {
    assert.equal(FACTORY_NAME, 'ai-app-factory');
  });

  it('returns a banner string', () => {
    assert.match(getFactoryBanner(), /foundation ready/);
  });
});
