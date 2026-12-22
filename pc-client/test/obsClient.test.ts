import test from 'node:test';
import assert from 'node:assert/strict';
import { AddressInfo } from 'net';
import WebSocket, { WebSocketServer } from 'ws';
import {
  OBS_AUTH_FAILED_CLOSE_CODE,
  OBS_DEFAULT_PORT,
  OBS_REQUEST_TIMEOUT_MS,
  ObsClient,
  computeObsAuth
} from '../src/obsClient';

const DOC_PASSWORD = 'supersecretpassword';
const DOC_SALT = 'lM1GncleQOaCu9lT1yeUZhFYnqhsLLP1G5lAGo3ixaI=';
const DOC_CHALLENGE = '+IxH4CnCiqpX1rM9scsNynZzbOe4KhDeYcTNS3PDaeY=';
// Worked example from the obs-websocket protocol doc, computed independently of obsClient.ts.
const DOC_AUTH = '1Ct943GAT+6YQUUX47Ia/ncufilbe6+oD6lY+5kaCu4=';

type FakeObs = {
  port: number;
  identifies: Array<Record<string, unknown>>;
  requests: Array<Record<string, unknown>>;
  protocols: string[];
  close: () => Promise<void>;
};

const startFakeObs = async (opts: {
  requireAuth?: boolean;
  respond?: (req: { requestType: string; requestId: string; requestData?: unknown }) => unknown;
  silent?: boolean;
  failRequests?: boolean;
}): Promise<FakeObs> => {
  const protocols: string[] = [];
  const wss = new WebSocketServer({
    port: 0,
    host: '127.0.0.1',
    handleProtocols: (set) => {
      protocols.push(...set);
      return set.has('obswebsocket.json') ? 'obswebsocket.json' : false;
    }
  });
  const identifies: Array<Record<string, unknown>> = [];
  const requests: Array<Record<string, unknown>> = [];
  wss.on('connection', (socket) => {
    const hello: Record<string, unknown> = { obsWebSocketVersion: '5.5.0', rpcVersion: 1 };
    if (opts.requireAuth) hello.authentication = { challenge: DOC_CHALLENGE, salt: DOC_SALT };
    socket.send(JSON.stringify({ op: 0, d: hello }));
    socket.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.op === 1) {
        identifies.push(msg.d);
        if (opts.requireAuth && msg.d.authentication !== DOC_AUTH) {
          socket.close(OBS_AUTH_FAILED_CLOSE_CODE, 'Authentication failed.');
          return;
        }
        socket.send(JSON.stringify({ op: 2, d: { negotiatedRpcVersion: 1 } }));
      } else if (msg.op === 6) {
        requests.push(msg.d);
        if (opts.silent) return;
        const data = opts.respond ? opts.respond(msg.d) : {};
        socket.send(
          JSON.stringify({
            op: 7,
            d: {
              requestType: msg.d.requestType,
              requestId: msg.d.requestId,
              requestStatus: opts.failRequests
                ? { result: false, code: 600, comment: 'No scene was found' }
                : { result: true, code: 100 },
              responseData: data
            }
          })
        );
      }
    });
  });
  await new Promise<void>((resolve) => wss.once('listening', () => resolve()));
  return {
    port: (wss.address() as AddressInfo).port,
    identifies,
    requests,
    protocols,
    close: () =>
      new Promise<void>((resolve) => {
        wss.clients.forEach((client: WebSocket) => client.terminate());
        wss.close(() => resolve());
      })
  };
};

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
    await assert.rejects(() => client.connect(), /password/i);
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
