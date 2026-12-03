import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { config } from './config.js';

let io = null;

export function initRealtime(httpServer) {
  io = new Server(httpServer, { cors: { origin: false } });
  io.use((socket, next) => {
    try {
      const user = jwt.verify(socket.handshake.auth?.token || '', config.jwtSecret);
      socket.data.user = user;
      next();
    } catch {
      next(new Error('unauthorised'));
    }
  });
  io.on('connection', (socket) => {
    socket.join(`role:${socket.data.user.role}`);
    socket.join(`user:${socket.data.user.uid}`);
  });
  return io;
}

// Broadcast to every signed-in screen. Payloads carry summaries only; details come through role-checked APIs.
export function broadcast(channel, payload) {
  if (io) io.emit(channel, payload);
}

// Send to one person's screens only (every tab and device they are signed in on).
export function toUser(userId, channel, payload) {
  if (io) io.to(`user:${userId}`).emit(channel, payload);
}
