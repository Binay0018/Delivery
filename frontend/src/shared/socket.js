import { io } from 'socket.io-client';
import { SOCKET_URL } from './config.js';

export function createRealtimeSocket(token) {
  return io(SOCKET_URL, {
    transports: ['websocket'],
    auth: { token },
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
  });
}

export function emitWithAck(socket, event, payload, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    if (!socket?.connected) {
      reject(new Error('Socket is not connected'));
      return;
    }

    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for "${event}" acknowledgement`));
    }, timeoutMs);

    socket.emit(event, payload, (ack) => {
      clearTimeout(timer);
      resolve(ack);
    });
  });
}
