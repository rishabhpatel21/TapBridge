import test from 'node:test';
import assert from 'node:assert/strict';
import { DOC_AUTH, DOC_CHALLENGE, DOC_PASSWORD, DOC_SALT, startFakeObs } from './helpers/fakeObs';
import {
  OBS_AUTH_FAILED_CLOSE_CODE,
  OBS_DEFAULT_PORT,
  OBS_REQUEST_TIMEOUT_MS,
  ObsAuthError,
  ObsClient,
  ObsUnconfirmedError,
  computeObsAuth
} from '../src/obsClient';

test('computeObsAuth matches the worked example in the protocol doc', () => {
  assert.equal(computeObsAuth(DOC_PASSWORD, DOC_SALT, DOC_CHALLENGE), DOC_AUTH);
  assert.notEqual(computeObsAuth('wrong', DOC_SALT, DOC_CHALLENGE), DOC_AUTH);
});

test('constants match obs-websocket v5 defaults', () => {
  assert.equal(OBS_DEFAULT_PORT, 4455);
  assert.equal(OBS_REQUEST_TIMEOUT_MS, 5_000);
  assert.equal(OBS_AUTH_FAILED_CLOSE_CODE, 4009);
});

test('connect without authentication sends Identify with rpcVersion 1 and no auth string', async () => {
  const obs = await startFakeObs({});
  const client = new ObsClient({ port: obs.port });
  try {
    await client.connect();
    assert.equal(client.connected, true);
    assert.equal(obs.identifies.length, 1);
    assert.equal(obs.identifies[0].rpcVersion, 1);
    assert.equal('authentication' in obs.identifies[0], false);
    assert.ok(obs.protocols.includes('obswebsocket.json'));
  } finally {
    client.close();
    await obs.close();
  }
});

test('connect with authentication answers the challenge', async () => {
  const obs = await startFakeObs({ requireAuth: true });
  const client = new ObsClient({ port: obs.port, password: DOC_PASSWORD });
  try {
    await client.connect();
    assert.equal(obs.identifies[0].authentication, DOC_AUTH);
    assert.equal(obs.identifies[0].rpcVersion, 1);
  } finally {
    client.close();
    await obs.close();
  }
});

test('requests are matched to replies by requestId', async () => {
  const obs = await startFakeObs({
    respond: (req) => ({ echo: req.requestType, data: req.requestData ?? null })
  });
  const client = new ObsClient({ port: obs.port });
  try {
    await client.connect();
    const [a, b] = await Promise.all([
      client.request<{ echo: string }>('GetSceneList'),
      client.request<{ echo: string; data: { sceneName: string } }>('SetCurrentProgramScene', {
        sceneName: 'Game'
      })
    ]);
    assert.equal(a.echo, 'GetSceneList');
    assert.equal(b.echo, 'SetCurrentProgramScene');
    assert.deepEqual(b.data, { sceneName: 'Game' });
    assert.notEqual(obs.requests[0].requestId, obs.requests[1].requestId);
  } finally {
    client.close();
    await obs.close();
  }
});

test('a failed request status rejects with the OBS comment', async () => {
  const obs = await startFakeObs({ failRequests: true });
  const client = new ObsClient({ port: obs.port });
  try {
    await client.connect();
    await assert.rejects(
      () => client.request('SetCurrentProgramScene', { sceneName: 'Nope' }),
      /No scene was found/
    );
  } finally {
    client.close();
    await obs.close();
  }
});

test('a request with no reply rejects after the timeout', async () => {
  const obs = await startFakeObs({ silent: true });
  const client = new ObsClient({ port: obs.port, requestTimeoutMs: 80 });
  try {
    await client.connect();
    await assert.rejects(() => client.request('GetSceneList'), /timed out/i);
  } finally {
    client.close();
    await obs.close();
  }
});

test('a wrong password rejects connect without leaking the password', async () => {
  const obs = await startFakeObs({ requireAuth: true });
  const secret = 'hunter2-not-the-password';
  const client = new ObsClient({ port: obs.port, password: secret });
  try {
    await assert.rejects(
      () => client.connect(),
      (error: Error) => {
        assert.ok(error instanceof ObsAuthError);
        assert.match(error.message, /authentication failed/i);
        assert.equal(error.message.includes(secret), false);
        return true;
      }
    );
    assert.equal(client.connected, false);
  } finally {
    client.close();
    await obs.close();
  }
});

test('a server that needs a password but gets none fails cleanly', async () => {
  const obs = await startFakeObs({ requireAuth: true });
  const client = new ObsClient({ port: obs.port });
  try {
    await assert.rejects(
      () => client.connect(),
      (error: Error) => error instanceof ObsAuthError && /password/i.test(error.message)
    );
  } finally {
    client.close();
    await obs.close();
  }
});

test('connect rejects when nothing is listening', async () => {
  const obs = await startFakeObs({});
  const { port } = obs;
  await obs.close();
  const client = new ObsClient({ port, connectTimeoutMs: 500 });
  await assert.rejects(() => client.connect());
  assert.equal(client.connected, false);
});

test('request before connect rejects, and close fails pending requests', async () => {
  const idle = new ObsClient({ port: 1 });
  await assert.rejects(() => idle.request('GetSceneList'), /not connected/i);

  const obs = await startFakeObs({ silent: true });
  const client = new ObsClient({ port: obs.port });
  try {
    await client.connect();
    const pending = client.request('GetSceneList');
    client.close();
    await assert.rejects(() => pending, /closed/i);
    assert.equal(client.connected, false);
  } finally {
    await obs.close();
  }
});

test('connected turns false when OBS closes the socket', async () => {
  const obs = await startFakeObs({});
  const client = new ObsClient({ port: obs.port });
  await client.connect();
  await obs.close();
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(client.connected, false);
});

test('a request that timed out after sending is unconfirmed', async () => {
  const obs = await startFakeObs({ silent: true });
  const client = new ObsClient({ port: obs.port, requestTimeoutMs: 80 });
  try {
    await client.connect();
    await assert.rejects(
      () => client.request('ToggleRecord'),
      (error: Error) => error instanceof ObsUnconfirmedError
    );
  } finally {
    client.close();
    await obs.close();
  }
});

test('losing the connection after sending is unconfirmed', async () => {
  const obs = await startFakeObs({ silent: true });
  const client = new ObsClient({ port: obs.port });
  try {
    await client.connect();
    const pending = client.request('ToggleRecord');
    client.close();
    await assert.rejects(
      () => pending,
      (error: Error) => error instanceof ObsUnconfirmedError
    );
  } finally {
    await obs.close();
  }
});

test('a clear refusal and a request never sent are not unconfirmed', async () => {
  const obs = await startFakeObs({ failRequests: true });
  const client = new ObsClient({ port: obs.port });
  try {
    await client.connect();
    await assert.rejects(
      () => client.request('ToggleRecord'),
      (error: Error) => !(error instanceof ObsUnconfirmedError)
    );
  } finally {
    client.close();
    await obs.close();
  }
  await assert.rejects(
    () => new ObsClient({ port: 1 }).request('ToggleRecord'),
    (error: Error) => !(error instanceof ObsUnconfirmedError)
  );
});
