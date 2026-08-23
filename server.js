const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const url = require("url");

const PORT = process.env.PORT || 3000;
const DB_FILE = path.join(__dirname, "data", "db.json");
const PUBLIC = path.join(__dirname, "public");

function readDB() {
  try { return JSON.parse(fs.readFileSync(DB_FILE, "utf8")); }
  catch { return {users:[], sessions:{}, memories:[], goals:[], reflections:[], journal:[]}; }
}
function writeDB(db) { fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2)); }
function id(prefix="id") { return prefix + "_" + crypto.randomBytes(7).toString("hex"); }
function hash(password, salt) { return crypto.scryptSync(password, salt, 64).toString("hex"); }
function send(res, status, data, type="application/json") {
  res.writeHead(status, {"Content-Type": type, "Cache-Control":"no-store"});
  res.end(type === "application/json" ? JSON.stringify(data) : data);
}
function body(req) {
  return new Promise((resolve,reject)=>{
    let raw=""; req.on("data", c=>raw+=c); req.on("end",()=>{ try{resolve(raw?JSON.parse(raw):{});}catch(e){reject(e)} });
  });
}
function auth(req, db) {
  const token = (req.headers.authorization || "").replace("Bearer ","").trim();
  return token && db.sessions[token] ? db.users.find(u=>u.id===db.sessions[token]) : null;
}
function userView(u) {
  return {id:u.id,name:u.name,email:u.email,createdAt:u.createdAt,flow:{love:u.flow?.love||"",strengths:u.flow?.strengths||"",needs:u.flow?.needs||"",work:u.flow?.work||""}};
}
function seedForUser(db, userId) {
  if (!db.reflections.some(x=>x.userId===userId)) db.reflections.push({
    id:id("reflection"),userId,date:new Date().toISOString().slice(0,10),
    focus:"Protect one meaningful block of time.",insight:"Your flow grows when intention is stronger than noise.",
    step:"Choose one task that matters and give it your full presence."
  });
}
async function api(req,res,pathname) {
  const db=readDB();
  if (req.method==="POST" && pathname==="/api/auth/register") {
    const b=await body(req); if(!b.name||!b.email||!b.password) return send(res,400,{error:"Name, email and password are required."});
    if(db.users.some(u=>u.email.toLowerCase()===b.email.toLowerCase())) return send(res,409,{error:"An account with this email already exists."});
    const salt=crypto.randomBytes(16).toString("hex");
    const u={id:id("user"),name:b.name.trim(),email:b.email.trim().toLowerCase(),salt,passwordHash:hash(b.password,salt),createdAt:new Date().toISOString(),flow:{love:"",strengths:"",needs:"",work:""}};
    db.users.push(u); const token=id("sess"); db.sessions[token]=u.id; seedForUser(db,u.id); writeDB(db);
    return send(res,201,{token,user:userView(u)});
  }
  if (req.method==="POST" && pathname==="/api/auth/login") {
    const b=await body(req),u=db.users.find(x=>x.email===String(b.email||"").toLowerCase());
    if(!u || hash(b.password||"",u.salt)!==u.passwordHash) return send(res,401,{error:"Invalid email or password."});
    const token=id("sess");db.sessions[token]=u.id;seedForUser(db,u.id);writeDB(db);
    return send(res,200,{token,user:userView(u)});
  }
  const u=auth(req,db); if(!u) return send(res,401,{error:"Please enter VYANA first."});
  seedForUser(db,u.id);
  if(req.method==="GET" && pathname==="/api/me") return send(res,200,{user:userView(u)});
  if(req.method==="GET" && pathname==="/api/dashboard") {
    return send(res,200,{
      user:userView(u),
      reflection:db.reflections.filter(x=>x.userId===u.id).slice(-1)[0],
      goals:db.goals.filter(x=>x.userId===u.id),
      memories:db.memories.filter(x=>x.userId===u.id),
      journal:db.journal.filter(x=>x.userId===u.id).slice(-10).reverse()
    });
  }
  if(req.method==="PUT" && pathname==="/api/flow"){
    const b=await body(req);u.flow={...u.flow,...b};writeDB(db);return send(res,200,{user:userView(u)});
  }
  if(req.method==="POST" && pathname==="/api/goals"){
    const b=await body(req);if(!b.title)return send(res,400,{error:"Goal title required."});
    const g={id:id("goal"),userId:u.id,title:b.title.trim(),category:b.category||"Purpose",progress:Math.max(0,Math.min(100,Number(b.progress)||0)),createdAt:new Date().toISOString()};
    db.goals.push(g);writeDB(db);return send(res,201,g);
  }
  if(req.method==="PATCH" && pathname.startsWith("/api/goals/")){
    const gid=pathname.split("/").pop(),g=db.goals.find(x=>x.id===gid&&x.userId===u.id);if(!g)return send(res,404,{error:"Goal not found."});
    const b=await body(req);g.progress=Math.max(0,Math.min(100,Number(b.progress)||0));writeDB(db);return send(res,200,g);
  }
  if(req.method==="POST" && pathname==="/api/memories"){
    const b=await body(req);if(!b.text)return send(res,400,{error:"Memory text required."});
    const m={id:id("memory"),userId:u.id,text:b.text.trim(),category:b.category||"Personal",createdAt:new Date().toISOString()};
    db.memories.push(m);writeDB(db);return send(res,201,m);
  }
  if(req.method==="DELETE" && pathname.startsWith("/api/memories/")){
    const mid=pathname.split("/").pop();db.memories=db.memories.filter(x=>!(x.id===mid&&x.userId===u.id));writeDB(db);return send(res,200,{ok:true});
  }
  if(req.method==="POST" && pathname==="/api/journal"){
    const b=await body(req);if(!b.text)return send(res,400,{error:"Journal text required."});
    const j={id:id("journal"),userId:u.id,text:b.text.trim(),createdAt:new Date().toISOString()};
    db.journal.push(j);writeDB(db);return send(res,201,j);
  }
  if(req.method==="POST" && pathname==="/api/reflect"){
    const b=await body(req);
    const r={id:id("reflection"),userId:u.id,date:new Date().toISOString().slice(0,10),focus:b.focus||"Return to what matters.",insight:b.insight||"Notice what gives you energy today.",step:b.step||"Take one meaningful next step."};
    db.reflections.push(r);writeDB(db);return send(res,201,r);
  }
  if(req.method==="POST" && pathname==="/api/logout"){
    const token=(req.headers.authorization||"").replace("Bearer ","").trim();delete db.sessions[token];writeDB(db);return send(res,200,{ok:true});
  }
  return send(res,404,{error:"Not found"});
}
const mime={".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",".js":"application/javascript; charset=utf-8",".json":"application/json"};
const server=http.createServer(async(req,res)=>{
  const pathname=url.parse(req.url).pathname;
  if(pathname.startsWith("/api/")) { try{return await api(req,res,pathname)}catch(e){console.error(e);return send(res,500,{error:"Something went wrong."})} }
  let file=pathname==="/" ? "/index.html" : pathname;
  const full=path.normalize(path.join(PUBLIC,file));
  if(!full.startsWith(PUBLIC))return send(res,403,"Forbidden","text/plain");
  fs.readFile(full,(err,data)=>{if(err)return send(res,404,"Not found","text/plain");send(res,200,data,mime[path.extname(full)]||"application/octet-stream")});
});
server.listen(PORT,()=>console.log(`VYANA is running at http://localhost:${PORT}`));
