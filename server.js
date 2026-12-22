'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const ROOT = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT || 3000);
const WS_MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

const rooms = new Map();

function randomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 5; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

function send(ws, obj) {
  if (!ws || ws.destroyed) return;
  let payload;
  try {
    payload = Buffer.from(JSON.stringify(obj), 'utf8');
  } catch (e) {
    return;
  }
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  try {
    ws.write(Buffer.concat([header, payload]));
  } catch (e) {
    /* ignore broken socket */
  }
}

function broadcast(room, obj, exceptSeat) {
  for (const [seat, ws] of Object.entries(room.seats)) {
    if (exceptSeat !== undefined && Number(seat) === Number(exceptSeat)) continue;
    send(ws, obj);
  }
}

function roomInfo(room) {
  return {
    code: room.code,
    gameId: room.gameId,
    playerCount: Object.keys(room.seats).length,
    maxPlayers: room.maxPlayers
  };
}

function closeRoom(room, reason) {
  broadcast(room, { type: 'roomClosed', reason: reason || '房主已离开' });
  rooms.delete(room.code);
}

function handleMessage(ws, msg) {
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'create') {
    const code = randomCode();
    const room = {
      code,
      gameId: String(msg.gameId || ''),
      maxPlayers: Math.max(2, Math.min(4, Number(msg.maxPlayers || 2))),
      state: msg.state || null,
      seats: { 0: ws },
      nextSeat: 1
    };
    ws.roomCode = code;
    ws.seat = 0;
    rooms.set(code, room);
    send(ws, { type: 'created', code, seat: 0, state: room.state, ...roomInfo(room) });
    return;
  }

  if (msg.type === 'join') {
    const code = String(msg.code || '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      send(ws, { type: 'error', message: '房间不存在或已关闭' });
      return;
    }
    if (Object.keys(room.seats).length >= room.maxPlayers) {
      send(ws, { type: 'error', message: '房间已满' });
      return;
    }
    const seat = room.nextSeat++;
    ws.roomCode = code;
    ws.seat = seat;
    room.seats[seat] = ws;
    send(ws, { type: 'joined', code, seat, state: room.state, gameId: room.gameId, ...roomInfo(room) });
    broadcast(room, { type: 'playerJoined', seat, ...roomInfo(room) }, seat);
    return;
  }

  if (msg.type === 'action') {
    const room = rooms.get(ws.roomCode);
    if (!room) {
      send(ws, { type: 'error', message: '不在房间中' });
      return;
    }
    const host = room.seats[0];
    if (!host || host === ws) {
      if (host === ws) {
        send(ws, { type: 'error', message: '房主请直接操作' });
      }
      return;
    }
    send(host, { type: 'action', seat: ws.seat, action: msg.action });
    return;
  }

  if (msg.type === 'state') {
    const room = rooms.get(ws.roomCode);
    if (!room || ws.seat !== 0) return;
    room.state = msg.state;
    broadcast(room, { type: 'state', state: msg.state }, 0);
    return;
  }

  if (msg.type === 'leave') {
    const room = rooms.get(ws.roomCode);
    if (!room) return;
    delete room.seats[ws.seat];
    broadcast(room, { type: 'playerLeft', seat: ws.seat, ...roomInfo(room) }, ws.seat);
    if (ws.seat === 0) closeRoom(room, '房主已离开，房间关闭');
    ws.roomCode = null;
    ws.seat = null;
  }
}

function handleSocketClose(ws) {
  const room = rooms.get(ws.roomCode);
  if (!room) return;
  delete room.seats[ws.seat];
  broadcast(room, { type: 'playerLeft', seat: ws.seat, ...roomInfo(room) });
  if (ws.seat === 0) closeRoom(room, '房主已离开，房间关闭');
}

function parseFrames(ws, buffer) {
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const b0 = buffer[offset];
    const b1 = buffer[offset + 1];
    const fin = (b0 & 0x80) !== 0;
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let len = b1 & 0x7f;
    let pos = offset + 2;

    if (len === 126) {
      if (pos + 2 > buffer.length) return buffer.slice(offset);
      len = buffer.readUInt16BE(pos);
      pos += 2;
    } else if (len === 127) {
      if (pos + 8 > buffer.length) return buffer.slice(offset);
      const big = buffer.readBigUInt64BE(pos);
      len = Number(big);
      pos += 8;
    }

    let mask = null;
    if (masked) {
      if (pos + 4 > buffer.length) return buffer.slice(offset);
      mask = buffer.slice(pos, pos + 4);
      pos += 4;
    }
    if (pos + len > buffer.length) return buffer.slice(offset);

    let payload = buffer.slice(pos, pos + len);
    if (mask) {
      const unmasked = Buffer.allocUnsafe(len);
      for (let i = 0; i < len; i++) unmasked[i] = payload[i] ^ mask[i % 4];
      payload = unmasked;
    }
    offset = pos + len;

    if (opcode === 8) {
      try { ws.end(); } catch (e) {}
      return Buffer.alloc(0);
    }
    if (opcode === 9) {
      try { ws.write(Buffer.from([0x8a, 0x00])); } catch (e) {}
      continue;
    }
    if (opcode === 10) continue;
    if (opcode === 1 && fin) {
      try {
        handleMessage(ws, JSON.parse(payload.toString('utf8')));
      } catch (e) {
        send(ws, { type: 'error', message: '消息格式错误' });
      }
    }
  }
  return buffer.slice(offset);
}

const server = http.createServer((req, res) => {
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch (e) {
    res.writeHead(400);
    res.end('Bad request');
    return;
  }
  if (urlPath === '/') urlPath = '/index.html';
  const filePath = path.join(ROOT, path.normalize(urlPath).replace(/^(\.\.[/\\])+/, ''));
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
});

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.destroy();
    return;
  }
  const accept = crypto.createHash('sha1').update(key + WS_MAGIC).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n'
  );
  socket.setNoDelay(true);
  socket.buf = Buffer.alloc(0);
  socket.on('data', (chunk) => {
    socket.buf = parseFrames(socket, Buffer.concat([socket.buf, chunk]));
  });
  socket.on('close', () => handleSocketClose(socket));
  socket.on('error', () => handleSocketClose(socket));
});

server.listen(PORT, '0.0.0.0', () => {
  const ips = [];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) ips.push(net.address);
    }
  }
  console.log('游戏大厅已启动:');
  console.log('  本机: http://localhost:' + PORT);
  ips.forEach((ip) => console.log('  局域网: http://' + ip + ':' + PORT));
});
