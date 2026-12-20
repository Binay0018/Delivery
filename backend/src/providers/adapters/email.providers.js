import net from 'node:net';

export function createMockEmailProvider() {
  return {
    mode: 'mock',
    name: 'mock',
    async ping() {
      return {
        ok: true,
        detail: 'mock outbox ready (emails stored in the viewable outbox collection)',
      };
    },
  };
}

function probeTcp(host, port, timeoutMs) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    let settled = false;

    const finish = (error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (error) reject(error);
      else resolve();
    };

    socket.setTimeout(timeoutMs, () => finish(new Error(`TCP timeout after ${timeoutMs} ms`)));
    socket.once('connect', () => finish());
    socket.once('error', (error) => finish(error));
  });
}

export function createSmtpEmailProvider(config) {
  return {
    mode: 'live',
    name: 'smtp',
    async ping() {
      // A harmless SMTP connectivity check: open a TCP connection and close.
      // Actual message delivery is implemented in the email service using
      // the same selected provider.
      await probeTcp(config.SMTP_HOST, Number(config.SMTP_PORT), 7000);
      return {
        ok: true,
        detail: `SMTP server reachable at ${config.SMTP_HOST}:${config.SMTP_PORT} (TCP connect)`,
      };
    },
  };
}
