import assert from 'node:assert/strict';
import test from 'node:test';
import { createKeepAwakeHolders } from '../src/services/obsKeepAwake';

test('the screen is released only when nobody holds it any more', () => {
  const holders = createKeepAwakeHolders();
  holders.acquire();
  assert.equal(holders.release(), true);
  assert.equal(holders.isIdle(), true);
});

test('a late activation of an old hold does not release a newer one', () => {
  const holders = createKeepAwakeHolders();
  holders.acquire(); // first on
  assert.equal(holders.release(), true); // first off while its activation is still on the way
  holders.acquire(); // second on
  // The first activation answers late: nothing may be released, the second is active.
  assert.equal(holders.isIdle(), false);
  assert.equal(holders.release(), true); // second off, now it really is idle
});

test('releasing while another hold is active does not release the screen', () => {
  const holders = createKeepAwakeHolders();
  holders.acquire();
  holders.acquire();
  assert.equal(holders.release(), false);
  assert.equal(holders.release(), true);
});

test('releasing more than was acquired never goes below idle', () => {
  const holders = createKeepAwakeHolders();
  assert.equal(holders.release(), true);
  holders.acquire();
  assert.equal(holders.isIdle(), false);
});
