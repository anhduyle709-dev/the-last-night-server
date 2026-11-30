import express from "express";
import http from "http";
import cors from "cors";
import { Server } from "socket.io";
const app=express();app.use(cors({origin:"*"}));app.get("/",(_,res)=>res.json({name:"THE LAST NIGHT Socket.IO server",status:"online",rooms:rooms.size}));
const server=http.createServer(app);const io=new Server(server,{cors:{origin:"*",methods:["GET","POST"]},pingInterval:25000,pingTimeout:20000});
const rooms=new Map();const MAX=4;
const code=()=>Math.random().toString(36).slice(2,8).toUpperCase();
function publicRoom(r){return {code:r.code,visibility:r.visibility,count:r.players.size,hostId:r.hostId,players:[...r.players.values()].map(p=>({id:p.id,name:p.name,host:p.id===r.hostId,ready:p.ready}))}}
function emitRoom(r){io.to(r.code).emit("room:updated",publicRoom(r))}
function err(s,msg){s.emit("room:error",{message:msg})}
function roomFor(s){return s.data.room?rooms.get(s.data.room):null}
function leave(s){const r=roomFor(s);if(!r)return;s.leave(r.code);r.players.delete(s.id);s.data.room=null;if(!r.players.size){rooms.delete(r.code);return}if(r.hostId===s.id)r.hostId=r.players.keys().next().value;io.to(r.code).emit("player:left",{id:s.id});emitRoom(r)}
function roomState(r){const players={};for(const [id,p] of r.players)players[id]={x:p.x,z:p.z,yaw:p.yaw,name:p.name,ready:p.ready};return {players,items:[...r.items],objective:r.objective,started:r.started}}
io.on("connection",s=>{
 s.data.room=null;
 s.on("room:create",({name="Player",visibility="private"}={})=>{if(roomFor(s))leave(s);let c;do{c=code()}while(rooms.has(c));const r={code:c,visibility:visibility==="public"?"public":"private",hostId:s.id,players:new Map(),started:false,items:new Set(),objective:0};r.players.set(s.id,{id:s.id,name:String(name).slice(0,18)||"Player",ready:true,x:0,z:13,yaw:0});rooms.set(c,r);s.data.room=c;s.join(c);s.emit("room:created",publicRoom(r));});
 s.on("room:list",()=>s.emit("room:list",[...rooms.values()].filter(r=>r.visibility==="public"&&!r.started&&r.players.size<MAX).map(r=>({code:r.code,count:r.players.size})) ));
 s.on("room:join",({code:c,name="Player"}={})=>{c=String(c||"").toUpperCase();const r=rooms.get(c);if(!r)return err(s,"Không tìm thấy phòng.");if(r.started)return err(s,"Phòng đã bắt đầu.");if(r.players.size>=MAX)return err(s,"Phòng đã đủ 4 người.");if(roomFor(s))leave(s);r.players.set(s.id,{id:s.id,name:String(name).slice(0,18)||"Player",ready:false,x:0,z:13,yaw:0});s.data.room=c;s.join(c);s.emit("room:joined",publicRoom(r));s.to(c).emit("player:update",{id:s.id,...r.players.get(s.id)});emitRoom(r)});
 s.on("room:ready",({ready=false}={})=>{const r=roomFor(s);if(!r)return;const p=r.players.get(s.id);if(p)p.ready=!!ready;emitRoom(r)});
 s.on("room:start",()=>{const r=roomFor(s);if(!r)return;if(r.hostId!==s.id)return err(s,"Chỉ chủ phòng mới bắt đầu.");if(r.players.size<1)return; r.started=true;r.objective=0;io.to(r.code).emit("game:started",{code:r.code});io.to(r.code).emit("game:state",roomState(r));io.to(r.code).emit("game:event",{type:"message",text:"Đêm bắt đầu. Hãy tìm chiếc chìa khóa bên giếng."})});
 s.on("player:move",d=>{const r=roomFor(s);if(!r||!r.started)return;const p=r.players.get(s.id);if(!p)return;p.x=Number.isFinite(d.x)?Math.max(-35,Math.min(35,d.x)):p.x;p.z=Number.isFinite(d.z)?Math.max(-49,Math.min(42,d.z)):p.z;p.yaw=Number.isFinite(d.yaw)?d.yaw:p.yaw; s.to(r.code).volatile.emit("player:update",{id:s.id,...p});const state={};for(const [id,v] of r.players)state[id]={x:v.x,z:v.z,yaw:v.yaw};s.to(r.code).volatile.emit("player:state",state)});
 s.on("game:action",({type,item}={})=>{const r=roomFor(s);if(!r||!r.started)return;if(type==="pickup"&&item==="key"){r.items.add("key");r.objective=Math.max(r.objective,1);io.to(r.code).emit("game:state",roomState(r));io.to(r.code).emit("game:event",{type:"objective",text:"Đọc lá thư gần căn nhà đầu làng."});}if(type==="read-letter"){r.objective=Math.max(r.objective,2);io.to(r.code).emit("game:event",{type:"objective",text:"Tìm chiếc radio trong căn nhà có ánh đèn."});io.to(r.code).emit("game:event",{type:"message",text:"Lá thư: “Nếu nghe thấy tiếng gõ ba lần, đừng nhìn qua cửa sổ.”"});}if(type==="radio"){r.objective=Math.max(r.objective,3);io.to(r.code).emit("game:event",{type:"figure"});io.to(r.code).emit("game:event",{type:"objective",text:"Đi đến ngôi miếu cuối con đường."});io.to(r.code).emit("game:event",{type:"message",text:"BĂNG GHI ÂM: “Chú đang đứng ngoài sân...”"});}if(type==="ending"){io.to(r.code).emit("game:event",{type:"ending",text:"Bạn đến ngôi miếu. Điện thoại của chú đang gọi từ chính số của bạn. Từ phía sau vang lên: “Cháu về muộn quá.”"});}});
 s.on("room:leave",()=>leave(s));s.on("disconnect",()=>leave(s));
});

 // CHAT MULTIPLAYER
 let lastChatTime = 0;

 s.on("chat:send", (data = {}) => {
   const r = roomFor(s);
   if (!r) return;

   const p = r.players.get(s.id);
   if (!p) return;

   const now = Date.now();

   // Chống spam: tối thiểu 700ms giữa hai tin
   if (now - lastChatTime < 700) return;

   const text = String(data.text || "")
     .replace(/[<>]/g, "")
     .trim()
     .slice(0, 240);

   if (!text) return;

   lastChatTime = now;

   // Chỉ gửi đến người trong cùng phòng
   io.to(r.code).emit("chat:message", {
     id: s.id,
     name: p.name,
     text,
     time: new Date().toISOString()
   });
 });

const PORT=process.env.PORT||3000;server.listen(PORT,"0.0.0.0",()=>console.log(`THE LAST NIGHT server listening on ${PORT}`));
