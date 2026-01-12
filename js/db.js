// js/db.js
export const DB_KEY = "concesionarios_db_v2"; // no lo cambio para no perder datos

export const PRODUCTOS = ["Infinia", "N Super", "Infinia Diesel", "D500"];

export const BANCOS_AR = [
  "Banco de la Nación Argentina","Banco Provincia","Banco Ciudad","Banco Galicia","Santander Argentina",
  "BBVA Argentina","Banco Macro","Banco Credicoop","ICBC Argentina","Banco Patagonia","Banco Hipotecario",
  "Supervielle","Comafi","Brubank","Ualá / Uilo","Naranja X","Reba"
];

export const PROVINCIAS_AR = [
  "Buenos Aires","CABA","Catamarca","Chaco","Chubut","Córdoba","Corrientes","Entre Ríos","Formosa","Jujuy","La Pampa","La Rioja",
  "Mendoza","Misiones","Neuquén","Río Negro","Salta","San Juan","San Luis","Santa Cruz","Santa Fe","Santiago del Estero","Tierra del Fuego","Tucumán"
];

export function nowISO(){ return new Date().toISOString(); }
export function periodKey(d = new Date()){
  const dt = (d instanceof Date) ? d : new Date(d);
  return `${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,"0")}`;
}

export function loadDB(){
  try{
    const raw = localStorage.getItem(DB_KEY);
    if(!raw) return null;
    return JSON.parse(raw);
  }catch(e){
    console.error("DB load error", e);
    return null;
  }
}

export function saveDB(db){ localStorage.setItem(DB_KEY, JSON.stringify(db)); }

export function nextId(arr){
  if(!Array.isArray(arr) || arr.length === 0) return 1;
  return Math.max(...arr.map(x => Number(x?.id || 0))) + 1;
}

export function nombreConcesionario(db, concesionarioId){
  if(!concesionarioId) return "Sin concesionario";
  const c = db?.concesionarios?.find(x => x.id === concesionarioId);
  return c?.nombre || "Concesionario desconocido";
}

/* =========================
   Usuarios (auth en DB)
   ========================= */

export function getUserByUsername(db, username){
  const u = (username || "").trim().toLowerCase();
  return db.usuarios.find(x => (x.username||"").toLowerCase() === u) || null;
}

export function getUserById(db, userId){
  return db.usuarios.find(x => x.id === userId) || null;
}

export function addUser(db, { username, password, rol, concesionarioId=null, clienteId=null, vendedorId=null }){
  const u = (username || "").trim();
  if(!u) throw new Error("username vacío");
  if(getUserByUsername(db, u)) throw new Error("username ya existe");

  const user = {
    id: nextId(db.usuarios),
    username: u,
    password: String(password || ""),
    rol,
    concesionarioId: concesionarioId ?? null,
    clienteId: clienteId ?? null,
    vendedorId: vendedorId ?? null,
    activo: true,
    creadoEn: nowISO(),
    actualizadoEn: nowISO()
  };
  db.usuarios.push(user);
  return user;
}

export function resetUserPassword(db, userId, newPass="1234"){
  const u = getUserById(db, userId);
  if(!u) throw new Error("usuario inexistente");
  u.password = String(newPass);
  u.actualizadoEn = nowISO();
  return u;
}

export function setUserActive(db, userId, activo){
  const u = getUserById(db, userId);
  if(!u) throw new Error("usuario inexistente");
  u.activo = !!activo;
  u.actualizadoEn = nowISO();
  return u;
}

export function findUserForConcesionario(db, concesionarioId){
  return db.usuarios.find(u => u.rol==="CONCESIONARIO" && u.concesionarioId===concesionarioId && u.activo!==false) || null;
}
export function findUserForCliente(db, clienteId){
  return db.usuarios.find(u => u.rol==="CLIENTE" && u.clienteId===clienteId && u.activo!==false) || null;
}
export function findUserForVendedor(db, vendedorId){
  return db.usuarios.find(u => u.rol==="VENDEDOR" && u.vendedorId===vendedorId && u.activo!==false) || null;
}

/* =========================
   Seed + migración suave
   ========================= */

export function ensureDBSeed(){
  let db = loadDB();
  if(!db){
    db = seedDB();
    saveDB(db);
    return db;
  }

  // estructuras base
  db.meta ||= { version: 2, createdAt: nowISO() };
  db.concesionarios ||= [];
  db.vendedores ||= [];
  db.clientes ||= [];
  db.vehiculos ||= [];
  db.transacciones ||= [];
  db.pagos ||= [];
  db.notificaciones ||= [];
  db.usuarios ||= [];

  // migración campos
  for(const c of db.concesionarios){
    c.cuit ??= "";
    c.domicilio ??= "";
    c.provincia ??= "";
    c.localidad ??= "";
    c.tel ??= "";
    c.email ??= "";
    c.alias ??= "";
    c.cbu ??= "";
    c.activo ??= true;
    c.creadoEn ??= nowISO();
  }
  for(const cli of db.clientes){
    cli.direccion ??= "";
    cli.provincia ??= "";
    cli.localidad ??= "";
    cli.tel ??= "";
    cli.email ??= "";
    cli.activo ??= true;
  }
  for(const v of db.vehiculos){
    v.descripcion ??= "";
    v.productosHabilitados ??= ["Infinia","N Super"];
    v.limiteLitrosMensualTotal ??= 0;
    v.activo ??= true;
  }
  for(const t of db.transacciones){
    t.creadoEn ??= t.ts || nowISO();
    t.factura ??= "";
    t.importe ??= 0;
    t.editableHasta ??= t.editableHasta || addMinutesISO(t.creadoEn, 15);
  }
  for(const p of db.pagos){
    p.estado ??= "PENDIENTE";
    p.creadoEn ??= nowISO();
    p.confirmadoEn ??= null;
    p.confirmadoPor ??= null;
    p.banco ??= "";
    p.nroTransferencia ??= "";
    p.fecha ??= p.fecha || p.creadoEn?.slice(0,10);
  }

  // seed de usuarios si faltan (sin borrar existentes)
  seedDefaultUsersIfMissing(db);

  saveDB(db);
  return db;
}

function seedDefaultUsersIfMissing(db){
  // Admin
  if(!getUserByUsername(db, "admin")){
    db.usuarios.push({
      id: nextId(db.usuarios),
      username: "admin",
      password: "admin123",
      rol: "ADMIN",
      concesionarioId: null,
      clienteId: null,
      vendedorId: null,
      activo: true,
      creadoEn: nowISO(),
      actualizadoEn: nowISO()
    });
  }

  // Auditor
  if(!getUserByUsername(db, "auditor")){
    db.usuarios.push({
      id: nextId(db.usuarios),
      username: "auditor",
      password: "1234",
      rol: "AUDITOR",
      concesionarioId: null,
      clienteId: null,
      vendedorId: null,
      activo: true,
      creadoEn: nowISO(),
      actualizadoEn: nowISO()
    });
  }

  // Compatibilidad con demos anteriores (si existen IDs)
  const hasConc1 = db.concesionarios.some(c=>c.id===1);
  const hasConc2 = db.concesionarios.some(c=>c.id===2);
  if(hasConc1 && !getUserByUsername(db, "conc_central")){
    db.usuarios.push({
      id: nextId(db.usuarios),
      username: "conc_central",
      password: "1234",
      rol: "CONCESIONARIO",
      concesionarioId: 1,
      clienteId: null,
      vendedorId: null,
      activo: true,
      creadoEn: nowISO(),
      actualizadoEn: nowISO()
    });
  }
  if(hasConc2 && !getUserByUsername(db, "conc_norte")){
    db.usuarios.push({
      id: nextId(db.usuarios),
      username: "conc_norte",
      password: "1234",
      rol: "CONCESIONARIO",
      concesionarioId: 2,
      clienteId: null,
      vendedorId: null,
      activo: true,
      creadoEn: nowISO(),
      actualizadoEn: nowISO()
    });
  }

  // Vendedores demo si existen
  const vend1 = db.vendedores.find(v=>v.id===1);
  const vend2 = db.vendedores.find(v=>v.id===2);
  if(vend1 && !getUserByUsername(db, "vend_central")){
    db.usuarios.push({
      id: nextId(db.usuarios),
      username: "vend_central",
      password: "1234",
      rol: "VENDEDOR",
      concesionarioId: vend1.concesionarioId,
      vendedorId: vend1.id,
      clienteId: null,
      activo: true,
      creadoEn: nowISO(),
      actualizadoEn: nowISO()
    });
  }
  if(vend2 && !getUserByUsername(db, "vend_norte")){
    db.usuarios.push({
      id: nextId(db.usuarios),
      username: "vend_norte",
      password: "1234",
      rol: "VENDEDOR",
      concesionarioId: vend2.concesionarioId,
      vendedorId: vend2.id,
      clienteId: null,
      activo: true,
      creadoEn: nowISO(),
      actualizadoEn: nowISO()
    });
  }

  // Cliente demo si existe
  const cli10 = db.clientes.find(c=>c.id===10);
  if(cli10 && !getUserByUsername(db, "cliente_maria")){
    db.usuarios.push({
      id: nextId(db.usuarios),
      username: "cliente_maria",
      password: "1234",
      rol: "CLIENTE",
      concesionarioId: cli10.concesionarioId,
      clienteId: cli10.id,
      vendedorId: null,
      activo: true,
      creadoEn: nowISO(),
      actualizadoEn: nowISO()
    });
  }
}

function addMinutesISO(iso, minutes){
  const d = new Date(iso);
  d.setMinutes(d.getMinutes() + minutes);
  return d.toISOString();
}

function seedDB(){
  const db = {
    meta: { version: 2, createdAt: nowISO() },
    concesionarios: [
      { id: 1, nombre: "Concesionario Central", cuit:"30-00000000-0", domicilio:"Av. Principal 123", provincia:"Buenos Aires", localidad:"La Plata", tel:"221-0000000", email:"central@demo.com", alias:"CENTRAL.DEMO", cbu:"0000000000000000000000", activo:true, creadoEn: nowISO() },
      { id: 2, nombre: "Concesionario Norte",   cuit:"30-11111111-1", domicilio:"Calle Norte 456",   provincia:"Buenos Aires", localidad:"San Isidro", tel:"11-0000000",  email:"norte@demo.com",   alias:"NORTE.DEMO",   cbu:"0000000000000000000001", activo:true, creadoEn: nowISO() }
    ],
    vendedores: [
      { id: 1, nombre: "Vendedor Central", concesionarioId: 1, activo: true },
      { id: 2, nombre: "Vendedor Norte",   concesionarioId: 2, activo: true }
    ],
    clientes: [
      { id: 10, concesionarioId: 1, nombre: "María López", direccion:"Calle 1", provincia:"Buenos Aires", localidad:"La Plata", tel:"11-1111", email:"maria@demo.com", activo:true },
      { id: 11, concesionarioId: 2, nombre: "Carlos Pérez", direccion:"Calle 2", provincia:"Buenos Aires", localidad:"San Isidro", tel:"11-2222", email:"carlos@demo.com", activo:true }
    ],
    vehiculos: [
      { id: 100, clienteId: 10, patente: "AA123BB", descripcion: "Camioneta", productosHabilitados: ["Infinia","N Super"], limiteLitrosMensualTotal: 200, activo: true },
      { id: 101, clienteId: 10, patente: "AB456CD", descripcion: "Auto",      productosHabilitados: ["Infinia Diesel","D500"], limiteLitrosMensualTotal: 150, activo: true }
    ],
    transacciones: [],
    pagos: [],
    notificaciones: [],
    usuarios: [] // se completa en ensure
  };

  seedDefaultUsersIfMissing(db);
  return db;
}

/* ===== Helpers existentes ===== */
export function findVehiculoByPatente(db, patente){
  const p = (patente || "").trim().toUpperCase();
  if(!p) return null;
  return db.vehiculos.find(v => (v.patente || "").toUpperCase() === p && v.activo !== false) || null;
}
export function getClienteById(db, id){ return db.clientes.find(x=>x.id===id) || null; }
export function getConcesionarioById(db, id){ return db.concesionarios.find(x=>x.id===id) || null; }

export function litrosConsumidosVehiculoMes(db, vehiculoId, period = periodKey()){
  const tx = db.transacciones.filter(t => t.vehiculoId === vehiculoId && periodKey(t.ts||t.creadoEn) === period);
  return tx.reduce((a,b)=> a + Number(b.litros||0), 0);
}

export function pushNotificacion(db, payload){
  const n = {
    id: nextId(db.notificaciones),
    creadoEn: nowISO(),
    leido: false,
    ...payload
  };
  db.notificaciones.push(n);
  return n;
}
