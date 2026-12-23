import test from 'node:test';
import assert from 'node:assert/strict';

type Saved = { enabled: boolean; port: number; hasPassword: boolean };
type Payload = { enabled: boolean; port: number; password?: string };
type View = {
  enabled: boolean;
  port: string;
  password: string;
  revealed: boolean;
  placeholder: string;
  action: 'show' | 'hide' | 'remove' | null;
  status: { text: string; failed: boolean } | null;
  testing: boolean;
};
type Model = {
  view(): View;
  receive(obs: Saved): void;
  whenIdle(): Promise<unknown>;
  setEnabled(value: boolean): Promise<boolean>;
  setPortText(text: string): void;
  commitPort(): Promise<boolean>;
  setPassword(text: string): void;
  commitPassword(): Promise<boolean>;
  toggleReveal(): void;
  removePassword(): Promise<boolean>;
  test(): Promise<boolean>;
};

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { create } = require('../src/renderer/obsSettings.js') as {
  create(options: {
    api: {
      configureObs(p: Payload): Promise<unknown>;
      testObs(): Promise<unknown>;
    };
    onChange?: () => void;
  }): Model;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A fake main process that keeps the saved settings and answers after `delayMs`. */
const setup = (
  initial: Saved = { enabled: false, port: 4455, hasPassword: false },
  opts: { delayMs?: number; failWith?: string } = {}
) => {
  const sent: Payload[] = [];
  const state = { saved: initial };
  const model: Model = create({
    api: {
      configureObs: async (payload) => {
        sent.push(payload);
        await sleep(opts.delayMs ?? 0);
        if (opts.failWith) return { ok: false, error: opts.failWith };
        state.saved = {
          enabled: payload.enabled,
          port: payload.port,
          hasPassword:
            payload.password === undefined ? state.saved.hasPassword : payload.password !== ''
        };
        // A state update from the server arrives before the reply, as it does in the app.
        model.receive(state.saved);
        return { ok: true, data: { obs: state.saved } };
      },
      testObs: async () => ({ ok: true, message: 'Connected · 2 scenes found' })
    }
  });
  model.receive(initial);
  return { model, sent, state };
};

test('an empty password field never sends an empty password', async () => {
  const { model, sent } = setup({ enabled: false, port: 4455, hasPassword: true });
  model.setPassword('a');
  model.setPassword('');
  await model.commitPassword();
  await model.setEnabled(true);
  assert.deepEqual(sent, [{ enabled: true, port: 4455 }]);
  await model.test();
  assert.ok(sent.every((payload) => payload.password === undefined));
});

test('the field button is Remove only with a saved password and an empty field', () => {
  const none = setup();
  assert.equal(none.model.view().action, null);
  const saved = setup({ enabled: false, port: 4455, hasPassword: true });
  assert.equal(saved.model.view().action, 'remove');
  assert.equal(saved.model.view().placeholder, 'A password is saved');
  saved.model.setPassword('x');
  assert.equal(saved.model.view().action, 'show');
  saved.model.toggleReveal();
  assert.equal(saved.model.view().action, 'hide');
  assert.equal(saved.model.view().revealed, true);
  none.model.setPassword('x');
  assert.equal(none.model.view().action, 'show');
});

test('Remove sends an explicit empty password and nothing else removes it', async () => {
  const { model, sent, state } = setup({ enabled: true, port: 4466, hasPassword: true });
  assert.equal(await model.removePassword(), true);
  assert.deepEqual(sent, [{ enabled: true, port: 4466, password: '' }]);
  assert.equal(state.saved.hasPassword, false);
  assert.equal(model.view().action, null);
  assert.equal(model.view().status?.text, 'OBS password removed.');
  assert.equal(await model.removePassword(), false);
  assert.equal(sent.length, 1);
});

test('revealing keeps the typed text without saving, and a save hides it again', async () => {
  const { model, sent } = setup();
  model.setPassword('secret');
  model.toggleReveal();
  assert.equal(model.view().password, 'secret');
  assert.equal(model.view().revealed, true);
  assert.equal(sent.length, 0);
  await model.commitPassword();
  assert.deepEqual(sent, [{ enabled: false, port: 4455, password: 'secret' }]);
  const after = model.view();
  assert.equal(after.password, '');
  assert.equal(after.revealed, false);
  assert.equal(after.action, 'remove');
});

test('the last click on the switch wins even while a save is running', async () => {
  for (const clicks of [
    [true, false],
    [false, true],
    [true, false, true]
  ]) {
    const initial = { enabled: clicks[0] === false, port: 4455, hasPassword: false };
    const { model, state } = setup(initial, { delayMs: 30 });
    const pending = clicks.map((value) => model.setEnabled(value));
    assert.equal(model.view().enabled, clicks[clicks.length - 1], 'the box follows the click');
    await Promise.all(pending);
    await model.whenIdle();
    assert.equal(state.saved.enabled, clicks[clicks.length - 1], JSON.stringify(clicks));
    assert.equal(model.view().enabled, clicks[clicks.length - 1]);
  }
});

test('a failed save returns the switch, port and password to the saved values', async () => {
  const { model } = setup(
    { enabled: false, port: 4455, hasPassword: false },
    { failWith: 'TapBridge could not save the OBS settings on this PC' }
  );
  model.setPortText('4999');
  model.setPassword('pw');
  assert.equal(await model.setEnabled(true), false);
  const view = model.view();
  assert.equal(view.enabled, false);
  assert.equal(view.port, '4455');
  assert.equal(view.password, '');
  assert.deepEqual(view.status, {
    text: 'TapBridge could not save the OBS settings on this PC',
    failed: true
  });
});

test('an invalid port is refused locally and only the port is restored', async () => {
  const { model, sent } = setup();
  model.setPassword('keep-typing');
  model.setPortText('80');
  assert.equal(await model.commitPort(), false);
  assert.equal(sent.length, 0);
  assert.equal(model.view().port, '4455');
  assert.equal(model.view().password, 'keep-typing');
  assert.equal(model.view().status?.failed, true);
});

test('state updates never replace text that is being edited', () => {
  const { model } = setup();
  model.setPortText('44');
  model.setPassword('abc');
  model.receive({ enabled: true, port: 5000, hasPassword: true });
  assert.equal(model.view().port, '44');
  assert.equal(model.view().password, 'abc');
  assert.equal(model.view().enabled, true);
});

test('Test connection saves a pending edit first and reports the result', async () => {
  const { model, sent } = setup();
  model.setPortText('4470');
  assert.equal(await model.test(), true);
  assert.deepEqual(sent, [{ enabled: false, port: 4470 }]);
  assert.deepEqual(model.view().status, { text: 'Connected · 2 scenes found', failed: false });
  assert.equal(model.view().testing, false);
});

test('Test connection stops without testing when the save fails', async () => {
  let tested = 0;
  const model: Model = create({
    api: {
      configureObs: async () => ({ ok: false, error: 'nope' }),
      testObs: async () => {
        tested += 1;
        return { ok: true, message: 'x' };
      }
    }
  });
  model.receive({ enabled: false, port: 4455, hasPassword: false });
  model.setPortText('4470');
  assert.equal(await model.test(), false);
  assert.equal(tested, 0);
  assert.deepEqual(model.view().status, { text: 'nope', failed: true });
});
