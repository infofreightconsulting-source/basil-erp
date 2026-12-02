import { io } from 'socket.io-client';
import { getToken } from './api.js';

let socket = null;
export function getSocket() {
  if (!socket && getToken()) socket = io({ auth: { token: getToken() }, transports: ['websocket', 'polling'] });
  return socket;
}
export function closeSocket() {
  if (socket) socket.disconnect();
  socket = null;
}
