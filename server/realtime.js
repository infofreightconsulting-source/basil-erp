import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { config } from './config.js';

let io = null;

export function initRealtime(httpServer) {
  io = new Server(httpServer, { cors: { origin: false } });
  io.use((socket, next) => {
    // The waiting-hall TV signs in with nothing: it only ever receives token numbers.
    if (socket.handshake.auth?.display === true) { socket.data.display = true; return next(); }
    const token = socket.handshake.auth?.token || '';
    try {
      socket.data.user = jwt.verify(token, config.jwtSecret);
      return next();
    } catch { /* not a staff session */ }
    try {
      socket.data.patient = jwt.verify(token, config.patientSecret);
      return next();
    } catch {
      return next(new Error('unauthorised'));
    }
  });
  io.on('connection', (socket) => {
    // A patient's phone only ever joins its own account's room: it never receives hospital-wide events.
    if (socket.data.display) return socket.join('display');
    if (socket.data.patient) return socket.join(`acct:${socket.data.patient.aid}`);
    socket.join('staff');
    socket.join(`role:${socket.data.user.role}`);
    socket.join(`user:${socket.data.user.uid}`);
  });
  return io;
}

// Broadcast to every signed-in screen. Payloads carry summaries only; details come through role-checked APIs.
export function broadcast(channel, payload) {
  if (io) io.to('staff').emit(channel, payload);
}

// Send to a patient account's phones (the patient app).
export function toAccount(accountId, channel, payload) {
  if (io) io.to(`acct:${accountId}`).emit(channel, payload);
}

// The waiting-hall screens: token numbers only, never names.
export function toDisplays(channel, payload) {
  if (io) io.to('display').emit(channel, payload);
}

// Send to one person's screens only (every tab and device they are signed in on).
export function toUser(userId, channel, payload) {
  if (io) io.to(`user:${userId}`).emit(channel, payload);
}
