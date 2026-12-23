import { AddressInfo } from 'net';
import WebSocket, { WebSocketServer } from 'ws';
import { OBS_AUTH_FAILED_CLOSE_CODE } from '../../src/obsClient';

export const DOC_PASSWORD = 'supersecretpassword';
export const DOC_SALT = 'lM1GncleQOaCu9lT1yeUZhFYnqhsLLP1G5lAGo3ixaI=';
export const DOC_CHALLENGE = '+IxH4CnCiqpX1rM9scsNynZzbOe4KhDeYcTNS3PDaeY=';
// Worked example from the obs-websocket protocol doc, computed independently of obsClient.ts.
export const DOC_AUTH = '1Ct943GAT+6YQUUX47Ia/ncufilbe6+oD6lY+5kaCu4=';

export type FakeObs = {
  port: number;
  identifies: Array<Record<string, unknown>>;
  requests: Array<Record<string, unknown>>;
  protocols: string[];
  close: () => Promise<void>;
};

export const startFakeObs = async (opts: {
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
