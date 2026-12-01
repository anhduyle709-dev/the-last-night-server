
import express from "express";
import http from "http";
import cors from "cors";
import { Server } from "socket.io";

// ================================================
// THE LAST NIGHT - MULTIPLAYER SERVER
// Maximum 4 players per room
// Room system + Player sync + Game events + Chat
// ================================================

const app = express();

app.use(cors({ origin: "*" }));
app.use(express.json());

const rooms = new Map();
const MAX = 4;

app.get("/", (_, res) => {
  res.json({
    name: "THE LAST NIGHT Socket.IO server",
    status: "online",
    rooms: rooms.size
  });
});

const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  },
  pingInterval: 25000,
  pingTimeout: 20000
});

// ================================================
// ROOM UTILITIES
// ================================================

const code = () =>
  Math.random().toString(36).slice(2, 8).toUpperCase();

function publicRoom(r) {
  return {
    code: r.code,
    visibility: r.visibility,
    count: r.players.size,
    hostId: r.hostId,
    players: [...r.players.values()].map(p => ({
      id: p.id,
      name: p.name,
      host: p.id === r.hostId,
      ready: p.ready
    }))
  };
}

function emitRoom(r) {
  io.to(r.code).emit("room:updated", publicRoom(r));
}

function err(s, msg) {
  s.emit("room:error", { message: msg });
}

function roomFor(s) {
  return s.data.room ? rooms.get(s.data.room) : null;
}

function leave(s) {
  const r = roomFor(s);
  if (!r) return;

  s.leave(r.code);
  r.players.delete(s.id);
  s.data.room = null;

  if (r.players.size === 0) {
    rooms.delete(r.code);
    return;
  }

  if (r.hostId === s.id) {
    r.hostId = r.players.keys().next().value;
  }

  io.to(r.code).emit("player:left", {
    id: s.id
  });

  emitRoom(r);
}

function roomState(r) {
  const players = {};

  for (const [id, p] of r.players) {
    players[id] = {
      x: p.x,
      z: p.z,
      yaw: p.yaw,
      name: p.name,
      ready: p.ready
    };
  }

  return {
    players,
    items: [...r.items],
    objective: r.objective,
    started: r.started
  };
}

// ================================================
// SOCKET CONNECTION
// ================================================

io.on("connection", s => {
  s.data.room = null;

  // CHAT RATE LIMIT
  let lastChatTime = 0;

  // ==============================================
  // CREATE ROOM
  // ==============================================

  s.on("room:create", ({ name = "Player", visibility = "private" } = {}) => {
    if (roomFor(s)) leave(s);

    let c;

    do {
      c = code();
    } while (rooms.has(c));

    const r = {
      code: c,
      visibility: visibility === "public" ? "public" : "private",
      hostId: s.id,
      players: new Map(),
      started: false,
      items: new Set(),
      objective: 0
    };

    r.players.set(s.id, {
      id: s.id,
      name: String(name).trim().slice(0, 18) || "Player",
      ready: true,
      x: 0,
      z: 13,
      yaw: 0
    });

    rooms.set(c, r);

    s.data.room = c;
    s.join(c);

    s.emit("room:created", publicRoom(r));
  });

  // ==============================================
  // LIST PUBLIC ROOMS
  // ==============================================

  s.on("room:list", () => {
    const list = [...rooms.values()]
      .filter(r =>
        r.visibility === "public" &&
        !r.started &&
        r.players.size < MAX
      )
      .map(r => ({
        code: r.code,
        count: r.players.size
      }));

    s.emit("room:list", list);
  });

  // ==============================================
  // JOIN ROOM
  // ==============================================

  s.on("room:join", ({ code: c, name = "Player" } = {}) => {
    c = String(c || "").trim().toUpperCase();

    const r = rooms.get(c);

    if (!r) return err(s, "Không tìm thấy phòng.");
    if (r.started) return err(s, "Phòng đã bắt đầu.");
    if (r.players.size >= MAX) return err(s, "Phòng đã đủ 4 người.");

    if (roomFor(s)) leave(s);

    const player = {
      id: s.id,
      name: String(name).trim().slice(0, 18) || "Player",
      ready: false,
      x: 0,
      z: 13,
      yaw: 0
    };

    r.players.set(s.id, player);

    s.data.room = c;
    s.join(c);

    s.emit("room:joined", publicRoom(r));

    s.to(c).emit("player:update", {
      id: s.id,
      ...player
    });

    emitRoom(r);
  });

  // ==============================================
  // PLAYER READY
  // ==============================================

  s.on("room:ready", ({ ready = false } = {}) => {
    const r = roomFor(s);
    if (!r) return;

    const p = r.players.get(s.id);
    if (!p) return;

    p.ready = !!ready;

    emitRoom(r);
  });

  // ==============================================
  // START GAME
  // ==============================================

  s.on("room:start", () => {
    const r = roomFor(s);
    if (!r) return;

    if (r.hostId !== s.id) {
      return err(s, "Chỉ chủ phòng mới bắt đầu.");
    }

    if (r.started) return;

    r.started = true;
    r.objective = 0;

    io.to(r.code).emit("game:started", {
      code: r.code
    });

    io.to(r.code).emit("game:state", roomState(r));

    io.to(r.code).emit("game:event", {
      type: "message",
      text: "Đêm bắt đầu. Hãy tìm chiếc chìa khóa bên giếng."
    });
  });

  // ==============================================
  // PLAYER MOVEMENT
  // ==============================================

  s.on("player:move", d => {
    const r = roomFor(s);

    if (!r || !r.started) return;

    const p = r.players.get(s.id);
    if (!p || !d) return;

    if (Number.isFinite(d.x)) {
      p.x = Math.max(-35, Math.min(35, d.x));
    }

    if (Number.isFinite(d.z)) {
      p.z = Math.max(-49, Math.min(42, d.z));
    }

    if (Number.isFinite(d.yaw)) {
      p.yaw = d.yaw;
    }

    s.to(r.code).volatile.emit("player:update", {
      id: s.id,
      x: p.x,
      z: p.z,
      yaw: p.yaw,
      name: p.name
    });

    const state = {};

    for (const [id, v] of r.players) {
      state[id] = {
        x: v.x,
        z: v.z,
        yaw: v.yaw
      };
    }

    s.to(r.code).volatile.emit("player:state", state);
  });

  // ==============================================
  // GAME ACTIONS
  // ==============================================

  s.on("game:action", ({ type, item } = {}) => {
    const r = roomFor(s);

    if (!r || !r.started) return;

    if (type === "pickup" && item === "key") {
      r.items.add("key");
      r.objective = Math.max(r.objective, 1);

      io.to(r.code).emit("game:state", roomState(r));

      io.to(r.code).emit("game:event", {
        type: "objective",
        text: "Đọc lá thư gần căn nhà đầu làng."
      });
    }

    if (type === "read-letter" && r.objective >= 1) {
      r.objective = Math.max(r.objective, 2);

      io.to(r.code).emit("game:event", {
        type: "objective",
        text: "Tìm chiếc radio trong căn nhà có ánh đèn."
      });

      io.to(r.code).emit("game:event", {
        type: "message",
        text: "Lá thư: “Nếu nghe thấy tiếng gõ ba lần, đừng nhìn qua cửa sổ.”"
      });
    }

    if (type === "radio" && r.objective >= 2) {
      r.objective = Math.max(r.objective, 3);

      io.to(r.code).emit("game:event", {
        type: "figure"
      });

      io.to(r.code).emit("game:event", {
        type: "objective",
        text: "Đi đến ngôi miếu cuối con đường."
      });

      io.to(r.code).emit("game:event", {
        type: "message",
        text: "BĂNG GHI ÂM: “Chú đang đứng ngoài sân...”"
      });
    }

    if (type === "ending" && r.objective >= 3) {
      io.to(r.code).emit("game:event", {
        type: "ending",
        text: "Bạn đến ngôi miếu. Điện thoại của chú đang gọi từ chính số của bạn. Từ phía sau vang lên: “Cháu về muộn quá.”"
      });
    }
  });

  // ==============================================
  // MULTIPLAYER CHAT
  // ==============================================

  s.on("chat:send", (data = {}) => {
    const r = roomFor(s);
    if (!r) return;

    const p = r.players.get(s.id);
    if (!p) return;

    const now = Date.now();

    // Limit: 1 message every 700ms
    if (now - lastChatTime < 700) return;

    const text = String(data.text || "")
      .replace(/[<>]/g, "")
      .trim()
      .slice(0, 240);

    if (!text) return;

    lastChatTime = now;

    // Only players in this room receive the message
    io.to(r.code).emit("chat:message", {
      id: s.id,
      name: p.name,
      text,
      time: new Date().toISOString()
    });
  });

  // ==============================================
  // LEAVE ROOM / DISCONNECT
  // ==============================================

  s.on("room:leave", () => leave(s));

  s.on("disconnect", () => {
    leave(s);
  });
});

// ================================================
// START SERVER
// ================================================

const PORT = process.env.PORT || 3000;

server.listen(PORT, "0.0.0.0", () => {
  console.log(`THE LAST NIGHT server listening on ${PORT}`);
});
