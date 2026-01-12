// js/views/concesionario.js
import {
  ensureDBSeed, loadDB, saveDB, nextId,
  PRODUCTOS, PROVINCIAS_AR,
  getClienteById, getConcesionarioById,
  pushNotificacion, periodKey
} from "../db.js";

/* Compat */
export function renderConcesionario(session, route){ return renderView(session, route); }
export function mountConcesionario(session, route){ return mountView(session, route); }

function esc(s){ return String(s ?? "").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;"); }
function money(n){ return `$${Number(n||0).toFixed(2)}`; }

const PROD_COL = {
  "Infinia Diesel": "var(--p-idiesel)",
  "N Super": "var(--p-nsuper)",
  "Infinia": "var(--p-infinia)",
  "D500": "var(--p-d500)"
};

function inRangeISO(dtISO, from, to){
  const dt = new Date(dtISO);
  if(from){
    const dFrom = new Date(from+"T00:00:00");
    if(dt < dFrom) return false;
  }
  if(to){
    const dTo = new Date(to+"T23:59:59");
    if(dt > dTo) return false;
  }
  return true;
}
function inRangePago(p, from, to){
  const base = (p.fecha ? p.fecha+"T12:00:00" : (p.creadoEn || new Date().toISOString()));
  return inRangeISO(base, from, to);
}
function fmtDT(iso){
  if(!iso) return "—";
  try{ return new Date(iso).toLocaleString(); }catch{ return "—"; }
}
function daysSince(iso){
  if(!iso) return null;
  try{
    const d = new Date(iso);
    const now = new Date();
    const ms = now - d;
    return Math.floor(ms / (1000*60*60*24));
  }catch{ return null; }
}
function donutGradientLitros(litrosByProd){
  const total = Object.values(litrosByProd||{}).reduce((a,b)=>a+Number(b||0),0);
  if(total <= 0) return `conic-gradient(rgba(255,255,255,.14) 0 100%)`;
  let acc = 0;
  const parts = [];
  for(const p of PRODUCTOS){
    const v = Number(litrosByProd[p]||0);
    if(v<=0) continue;
    const from = (acc/total)*100;
    acc += v;
    const to = (acc/total)*100;
    parts.push(`${PROD_COL[p] || "rgba(255,255,255,.25)"} ${from.toFixed(2)}% ${to.toFixed(2)}%`);
  }
  return `conic-gradient(${parts.join(",")})`;
}

/* ========= Usuarios en DB (sin depender de helpers) ========= */
function ensureUsers(db){ db.usuarios ||= []; }
function findUserClient(db, clienteId){
  ensureUsers(db);
  return db.usuarios.find(u=>u.activo!==false && u.rol==="CLIENTE" && Number(u.clienteId)===Number(clienteId)) || null;
}
function findVendorUsersByConc(db, concId){
  ensureUsers(db);
  return db.usuarios.filter(u=>u.activo!==false && u.rol==="VENDEDOR" && Number(u.concesionarioId)===Number(concId));
}
function usernameExists(db, username){
  ensureUsers(db);
  const u = String(username||"").trim().toLowerCase();
  return db.usuarios.some(x=>String(x.username||"").toLowerCase()===u);
}
function resetPass(db, userId, pass="1234"){
  ensureUsers(db);
  const u = db.usuarios.find(x=>Number(x.id||x.userId)===Number(userId));
  if(!u) return false;
  u.password = pass;
  return true;
}

/* ========= Scope concesionario ========= */
function getScopeConcesionarioId(session, db){
  if(session?.rol !== "ADMIN") return session?.concesionarioId || null;
  const key = "admin_conc_ctx";
  const raw = sessionStorage.getItem(key);
  const v = raw ? Number(raw) : 0; // 0=todos
  if(v === 0) return 0;
  const exists = db.concesionarios?.some(c=>c.id===v);
  return exists ? v : 0;
}
function setScopeConcesionarioIdForAdmin(id){
  sessionStorage.setItem("admin_conc_ctx", String(Number(id||0)));
}

/* ================= CSV helpers ================= */
function csvEscape(v){
  const s = String(v ?? "");
  if(/[",\n]/.test(s)) return `"${s.replaceAll('"','""')}"`;
  return s;
}
function downloadTextFile(filename, content, mime="text/csv"){
  const blob = new Blob([content], { type: mime + ";charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(()=>URL.revokeObjectURL(url), 500);
}

/* =========================================================
   Router
   ========================================================= */
export function renderView(session, route){
  const ok = (session?.rol === "CONCESIONARIO" || session?.rol === "ADMIN");
  if(!ok){
    return `<section class="card"><h2>Acceso denegado</h2><p class="muted">Solo CONCESIONARIO o ADMIN.</p></section>`;
  }

  const header = renderScopeHeader(session);

  if(route === "concesionario-clientes") return header + renderClientes();
  if(route === "concesionario-vendedores") return header + renderVendedores();
  if(route === "concesionario-transacciones") return header + renderTransacciones();
  if(route === "concesionario-pagos") return header + renderPagos();

  return header + `<section class="card"><h2>Concesionario</h2><p class="muted">Elegí una opción del menú.</p></section>`;
}

export function mountView(session, route){
  ensureDBSeed();

  if(session?.rol === "ADMIN"){
    document.getElementById("concScopeSel")?.addEventListener("change", (e)=>{
      setScopeConcesionarioIdForAdmin(e.target.value);
      document.querySelector(".nav-item.active")?.click();
    });
  }

  if(route === "concesionario-clientes") return mountClientes(session);
  if(route === "concesionario-vendedores") return mountVendedores(session);
  if(route === "concesionario-transacciones") return mountTransacciones(session);
  if(route === "concesionario-pagos") return mountPagos(session);
}

/* =========================================================
   Header scope (admin)
   ========================================================= */
function renderScopeHeader(session){
  const db = loadDB();
  const scope = getScopeConcesionarioId(session, db);

  if(session?.rol !== "ADMIN"){
    const c = getConcesionarioById(db, session.concesionarioId);
    return `
      <section class="card" style="margin-bottom:12px;">
        <div class="row" style="justify-content:space-between; align-items:center;">
          <div>
            <div class="tx-title">Concesionario</div>
            <div class="muted">${esc(c?.nombre || "Sin concesionario")}</div>
          </div>
          <span class="pill">Modo: CONCESIONARIO</span>
        </div>
      </section>
    `;
  }

  return `
    <section class="card" style="margin-bottom:12px;">
      <div class="row" style="justify-content:space-between; align-items:center; flex-wrap:wrap;">
        <div>
          <div class="tx-title">Concesionario (vista admin)</div>
          <div class="muted">Elegí un concesionario o “Todos”.</div>
        </div>
        <div class="row" style="flex-wrap:wrap;">
          <label class="field" style="margin:0;">
            <span class="field-label">Ver</span>
            <select id="concScopeSel" class="input">
              <option value="0" ${scope===0?"selected":""}>Todos</option>
              ${(db.concesionarios||[]).map(c=>`<option value="${c.id}" ${scope===c.id?"selected":""}>${esc(c.nombre)}</option>`).join("")}
            </select>
          </label>
          <span class="pill">Modo: ADMIN</span>
        </div>
      </div>
    </section>
  `;
}

/* =========================================================
   CLIENTES (alta + crear usuario + blanqueo)
   ========================================================= */
function renderClientes(){
  return `
    <section class="card">
      <div class="row" style="justify-content:space-between; flex-wrap:wrap;">
        <div>
          <h2 style="margin:0;">Clientes</h2>
          <div class="muted">Alta y blanqueo de acceso del cliente.</div>
        </div>
        <div class="row" style="flex-wrap:wrap;">
          <input class="input" id="concCliSearch" placeholder="Buscar cliente..." />
          <button class="btn" id="concCliRefresh">Actualizar</button>
          <button class="btn" id="concCliNuevo">+ Nuevo cliente</button>
        </div>
      </div>

      <div id="concCliList" style="margin-top:12px;"></div>
    </section>

    <div class="modal hidden" id="concCliModal">
      <div class="modal-card">
        <div class="row" style="justify-content:space-between;">
          <h3 style="margin:0;">Nuevo cliente</h3>
          <button class="btn ghost" id="concCliClose">Cerrar</button>
        </div>
        <div id="concCliBody" style="margin-top:10px;"></div>
      </div>
    </div>
  `;
}

function mountClientes(session){
  document.getElementById("concCliClose")?.addEventListener("click", ()=>document.getElementById("concCliModal").classList.add("hidden"));
  document.getElementById("concCliRefresh")?.addEventListener("click", ()=>renderClientesList(session));
  document.getElementById("concCliSearch")?.addEventListener("input", ()=>renderClientesList(session));
  document.getElementById("concCliNuevo")?.addEventListener("click", ()=>openClienteModal(session));
  renderClientesList(session);
}

function renderClientesList(session){
  const db = loadDB();
  const el = document.getElementById("concCliList");
  if(!el) return;

  const scope = getScopeConcesionarioId(session, db);
  const q = (document.getElementById("concCliSearch")?.value || "").trim().toLowerCase();

  const list = (db.clientes||[])
    .filter(c=>c.activo!==false)
    .filter(c=> scope===0 ? true : c.concesionarioId===scope)
    .filter(c=> !q ? true : String(c.nombre||"").toLowerCase().includes(q))
    .sort((a,b)=>String(a.nombre||"").localeCompare(String(b.nombre||"")));

  if(list.length===0){
    el.innerHTML = `<div class="muted">Sin clientes.</div>`;
    return;
  }

  el.innerHTML = `
    <table class="table">
      <thead><tr><th>Cliente</th><th>Contacto</th><th>Usuario</th><th>Acciones</th></tr></thead>
      <tbody>
        ${list.map(c=>{
          const u = findUserClient(db, c.id);
          return `
            <tr>
              <td><b>${esc(c.nombre||"—")}</b></td>
              <td class="muted">${esc(c.telefono||"—")} · ${esc(c.email||"—")}</td>
              <td>${u ? `<span class="pill">${esc(u.username)}</span>` : `<span class="pill bad">SIN</span>`}</td>
              <td>
                ${u
                  ? `<button class="btn ghost" data-reset="${Number(u.id||u.userId)}">Blanquear</button>`
                  : `<span class="muted small">Crear usuario desde alta</span>`
                }
              </td>
            </tr>
          `;
        }).join("")}
      </tbody>
    </table>
  `;

  el.querySelectorAll("button[data-reset]").forEach(b=>{
    b.addEventListener("click", ()=>{
      const userId = Number(b.getAttribute("data-reset"));
      if(!confirm("¿Blanquear contraseña a 1234?")) return;
      const db2 = loadDB();
      resetPass(db2, userId, "1234");
      saveDB(db2);
      alert("Listo: 1234");
    });
  });
}

function openClienteModal(session){
  const db = loadDB();
  const scope = getScopeConcesionarioId(session, db);
  if(session.rol!=="ADMIN" && !scope) return alert("No tenés concesionario asignado.");
  if(session.rol==="ADMIN" && scope===0) return alert("Elegí un concesionario (no 'Todos') para crear cliente.");

  document.getElementById("concCliBody").innerHTML = `
    <div class="grid" style="grid-template-columns: 1fr 1fr; gap:10px;">
      <label class="field"><span class="field-label">Nombre / Razón social</span><input class="input" id="newCliNombre"></label>
      <label class="field"><span class="field-label">Teléfono</span><input class="input" id="newCliTel"></label>
    </div>
    <div class="grid" style="margin-top:10px; grid-template-columns: 1fr 1fr; gap:10px;">
      <label class="field"><span class="field-label">Email</span><input class="input" id="newCliEmail"></label>
      <label class="field"><span class="field-label">Dirección</span><input class="input" id="newCliDir"></label>
    </div>

    <hr class="sep" />

    <div class="muted small">Usuario del cliente (opcional)</div>
    <div class="grid" style="margin-top:10px; grid-template-columns: 1fr 1fr; gap:10px;">
      <label class="field"><span class="field-label">Usuario</span><input class="input" id="newCliUser" placeholder="cliente_xxx"></label>
      <label class="field"><span class="field-label">Contraseña</span><input class="input" id="newCliPass" value="1234"></label>
    </div>

    <div class="row" style="justify-content:flex-end; margin-top:12px;">
      <button class="btn" id="newCliSave">Crear</button>
    </div>
    <div id="newCliMsg" style="margin-top:10px;"></div>
  `;

  document.getElementById("newCliSave")?.addEventListener("click", ()=>{
    const nombre = (document.getElementById("newCliNombre").value||"").trim();
    const tel = (document.getElementById("newCliTel").value||"").trim();
    const email = (document.getElementById("newCliEmail").value||"").trim();
    const dir = (document.getElementById("newCliDir").value||"").trim();
    const user = (document.getElementById("newCliUser").value||"").trim();
    const pass = (document.getElementById("newCliPass").value||"").trim() || "1234";
    const msg = document.getElementById("newCliMsg");

    if(!nombre) return msg.innerHTML = `<div class="pill bad">Nombre obligatorio.</div>`;

    const db2 = loadDB();
    db2.clientes ||= [];
    ensureUsers(db2);

    const cliId = nextId(db2.clientes);
    db2.clientes.push({ id: cliId, concesionarioId: scope, nombre, telefono: tel, email, direccion: dir, activo:true });

    if(user){
      if(usernameExists(db2, user)) return msg.innerHTML = `<div class="pill bad">Usuario ya existe.</div>`;
      db2.usuarios.push({
        id: nextId(db2.usuarios),
        username: user,
        password: pass,
        rol: "CLIENTE",
        concesionarioId: scope,
        clienteId: cliId,
        activo: true
      });
    }

    saveDB(db2);
    msg.innerHTML = `<div class="pill ok">Cliente creado.</div>`;
    setTimeout(()=>{
      document.getElementById("concCliModal").classList.add("hidden");
      renderClientesList(session);
    }, 300);
  });

  document.getElementById("concCliModal").classList.remove("hidden");
}

/* =========================================================
   VENDEDORES (alta + blanqueo)
   ========================================================= */
function renderVendedores(){
  return `
    <section class="card">
      <div class="row" style="justify-content:space-between; flex-wrap:wrap;">
        <div>
          <h2 style="margin:0;">Vendedores</h2>
          <div class="muted">Alta y blanqueo de vendedores del concesionario.</div>
        </div>
        <div class="row" style="flex-wrap:wrap;">
          <button class="btn" id="concVendRefresh">Actualizar</button>
          <button class="btn" id="concVendNuevo">+ Nuevo vendedor</button>
        </div>
      </div>

      <div id="concVendList" style="margin-top:12px;"></div>
    </section>

    <div class="modal hidden" id="concVendModal">
      <div class="modal-card">
        <div class="row" style="justify-content:space-between;">
          <h3 style="margin:0;">Nuevo vendedor</h3>
          <button class="btn ghost" id="concVendClose">Cerrar</button>
        </div>
        <div id="concVendBody" style="margin-top:10px;"></div>
      </div>
    </div>
  `;
}

function mountVendedores(session){
  document.getElementById("concVendClose")?.addEventListener("click", ()=>document.getElementById("concVendModal").classList.add("hidden"));
  document.getElementById("concVendRefresh")?.addEventListener("click", ()=>renderVendedoresList(session));
  document.getElementById("concVendNuevo")?.addEventListener("click", ()=>openVendedorModal(session));
  renderVendedoresList(session);
}

function renderVendedoresList(session){
  const db = loadDB();
  const el = document.getElementById("concVendList");
  if(!el) return;

  const scope = getScopeConcesionarioId(session, db);
  if(scope===0) return el.innerHTML = `<div class="muted">Elegí un concesionario (no "Todos").</div>`;

  const list = findVendorUsersByConc(db, scope).sort((a,b)=>String(a.username||"").localeCompare(String(b.username||"")));

  if(list.length===0) return el.innerHTML = `<div class="muted">Sin vendedores.</div>`;

  el.innerHTML = `
    <table class="table">
      <thead><tr><th>Usuario</th><th>Nombre</th><th>Acciones</th></tr></thead>
      <tbody>
        ${list.map(u=>`
          <tr>
            <td><b>${esc(u.username)}</b></td>
            <td>${esc(u.nombre||"—")}</td>
            <td><button class="btn ghost" data-reset="${Number(u.id||u.userId)}">Blanquear</button></td>
          </tr>
        `).join("")}
      </tbody>
    </table>
  `;

  el.querySelectorAll("button[data-reset]").forEach(b=>{
    b.addEventListener("click", ()=>{
      const userId = Number(b.getAttribute("data-reset"));
      if(!confirm("¿Blanquear contraseña a 1234?")) return;
      const db2 = loadDB();
      resetPass(db2, userId, "1234");
      saveDB(db2);
      alert("Listo: 1234");
    });
  });
}

function openVendedorModal(session){
  const db = loadDB();
  const scope = getScopeConcesionarioId(session, db);
  if(session.rol!=="ADMIN" && !scope) return alert("No tenés concesionario asignado.");
  if(session.rol==="ADMIN" && scope===0) return alert("Elegí un concesionario (no 'Todos') para crear vendedor.");

  document.getElementById("concVendBody").innerHTML = `
    <div class="grid" style="grid-template-columns: 1fr 1fr; gap:10px;">
      <label class="field"><span class="field-label">Usuario</span><input class="input" id="newVendUser" placeholder="vend_pepe"></label>
      <label class="field"><span class="field-label">Nombre</span><input class="input" id="newVendNom" placeholder="Juan Pérez"></label>
    </div>
    <div class="grid" style="margin-top:10px; grid-template-columns: 1fr 1fr; gap:10px;">
      <label class="field"><span class="field-label">Contraseña</span><input class="input" id="newVendPass" value="1234"></label>
      <div></div>
    </div>

    <div class="row" style="justify-content:flex-end; margin-top:12px;">
      <button class="btn" id="newVendSave">Crear</button>
    </div>
    <div id="newVendMsg" style="margin-top:10px;"></div>
  `;

  document.getElementById("newVendSave")?.addEventListener("click", ()=>{
    const username = (document.getElementById("newVendUser").value||"").trim();
    const nombre = (document.getElementById("newVendNom").value||"").trim();
    const password = (document.getElementById("newVendPass").value||"").trim() || "1234";
    const msg = document.getElementById("newVendMsg");

    if(!username) return msg.innerHTML = `<div class="pill bad">Usuario obligatorio.</div>`;
    if(!password) return msg.innerHTML = `<div class="pill bad">Contraseña obligatoria.</div>`;

    const db2 = loadDB();
    ensureUsers(db2);
    if(usernameExists(db2, username)) return msg.innerHTML = `<div class="pill bad">Ese usuario ya existe.</div>`;

    db2.usuarios.push({
      id: nextId(db2.usuarios),
      username,
      password,
      rol: "VENDEDOR",
      concesionarioId: scope,
      nombre,
      activo: true
    });

    saveDB(db2);
    msg.innerHTML = `<div class="pill ok">Vendedor creado.</div>`;
    setTimeout(()=>{
      document.getElementById("concVendModal").classList.add("hidden");
      renderVendedoresList(session);
    }, 300);
  });

  document.getElementById("concVendModal").classList.remove("hidden");
}

/* =========================================================
   TRANSACCIONES: Export CSV (Top morosos) + Export CSV (detalle cliente)
   ========================================================= */
function renderTransacciones(){
  return `
    <section class="card">
      <div class="row" style="justify-content:space-between; flex-wrap:wrap;">
        <div>
          <h2 style="margin:0;">Transacciones</h2>
          <div class="muted">Bloques por cliente + ranking morosos con última compra/pago.</div>
        </div>
        <div class="row" style="flex-wrap:wrap;">
          <input class="input" id="concTxSearch" placeholder="Buscar cliente/patente/factura/tx..." />
          <label class="field" style="margin:0;">
            <span class="field-label">Desde</span>
            <input class="input" id="concTxFrom" type="date" />
          </label>
          <label class="field" style="margin:0;">
            <span class="field-label">Hasta</span>
            <input class="input" id="concTxTo" type="date" />
          </label>
          <button class="btn" id="concTxRefresh">Actualizar</button>
        </div>
      </div>

      <div class="card" style="margin-top:12px;">
        <div class="row" style="justify-content:space-between; align-items:center; flex-wrap:wrap;">
          <div>
            <div class="tx-title">Top morosos</div>
            <div class="muted small">Saldo = ventas – pagos aceptados (en el rango). Incluye última compra y último pago aceptado.</div>
          </div>
          <button class="btn ghost" id="btnMorCsv" type="button">Exportar CSV</button>
        </div>

        <div id="concMorTop" style="margin-top:10px;"></div>
      </div>

      <div id="concTxBlocks" class="tx-grid" style="margin-top:12px;"></div>
    </section>

    <div class="modal hidden" id="concTxModal">
      <div class="modal-card">
        <div class="row" style="justify-content:space-between; align-items:center;">
          <h3 id="concTxTitle" style="margin:0;">Detalle</h3>
          <div class="row">
            <button class="btn ghost" id="btnCliCsv" type="button">CSV cliente</button>
            <button class="btn ghost" id="concTxClose" type="button">Cerrar</button>
          </div>
        </div>
        <div id="concTxBody" style="margin-top:10px;"></div>
      </div>
    </div>
  `;
}

function mountTransacciones(session){
  document.getElementById("concTxClose")?.addEventListener("click", ()=>document.getElementById("concTxModal").classList.add("hidden"));
  document.getElementById("concTxRefresh")?.addEventListener("click", ()=>renderTxBlocks(session));
  document.getElementById("concTxSearch")?.addEventListener("input", ()=>renderTxBlocks(session));
  document.getElementById("btnMorCsv")?.addEventListener("click", ()=>exportMorososCSV());

  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth()+1).padStart(2,"0");
  document.getElementById("concTxFrom").value = `${y}-${m}-01`;
  document.getElementById("concTxTo").value = new Date().toISOString().slice(0,10);

  document.getElementById("concTxFrom")?.addEventListener("change", ()=>renderTxBlocks(session));
  document.getElementById("concTxTo")?.addEventListener("change", ()=>renderTxBlocks(session));

  document.getElementById("btnCliCsv")?.addEventListener("click", ()=>exportClienteDetalleCSV());

  renderTxBlocks(session);
}

function renderTxBlocks(session){
  const db = loadDB();
  const el = document.getElementById("concTxBlocks");
  const elMor = document.getElementById("concMorTop");
  if(!el || !elMor) return;

  const scope = getScopeConcesionarioId(session, db);
  if(scope===0) {
    el.innerHTML = `<div class="muted">Elegí un concesionario específico para rankings.</div>`;
    elMor.innerHTML = `<div class="muted">Elegí un concesionario (no "Todos").</div>`;
    window.__morosos_cache = null;
    return;
  }

  const q = (document.getElementById("concTxSearch")?.value || "").trim().toLowerCase();
  const from = document.getElementById("concTxFrom")?.value || null;
  const to = document.getElementById("concTxTo")?.value || null;

  const ventasAll = (db.transacciones||[])
    .filter(t=>t.concesionarioId===scope)
    .filter(t=>inRangeISO(t.ts||t.creadoEn, from, to));

  const pagosAll = (db.pagos||[])
    .filter(p=>p.concesionarioId===scope)
    .filter(p=>inRangePago(p, from, to));

  const byCli = new Map();

  for(const t of ventasAll){
    const id = t.clienteId;
    if(!id) continue;
    if(!byCli.has(id)) byCli.set(id, initGroup(db, id));
    const g = byCli.get(id);
    g.ventas.push(t);
    g.ventasImporte += Number(t.importe||0);
    g.ventasLitros += Number(t.litros||0);
    g.litrosByProd[t.producto] = (g.litrosByProd[t.producto]||0) + Number(t.litros||0);

    const iso = t.ts || t.creadoEn;
    if(iso && (!g.lastVentaISO || new Date(iso) > new Date(g.lastVentaISO))) g.lastVentaISO = iso;
  }

  for(const p of pagosAll){
    const id = p.clienteId;
    if(!id) continue;
    if(!byCli.has(id)) byCli.set(id, initGroup(db, id));
    const g = byCli.get(id);
    g.pagos.push(p);
    if(p.estado==="ACEPTADO"){
      g.pagosAceptados += Number(p.importe||0);
      const iso = p.confirmadoEn || (p.fecha ? p.fecha+"T12:00:00" : p.creadoEn);
      if(iso && (!g.lastPagoOkISO || new Date(iso) > new Date(g.lastPagoOkISO))) g.lastPagoOkISO = iso;
    }
    if(p.estado==="PENDIENTE") g.pagosPendientes += Number(p.importe||0);
  }

  let groups = Array.from(byCli.values());

  if(q){
    groups = groups.filter(g=>{
      const name = String(g.cliente?.nombre||"").toLowerCase();
      const anyVenta = g.ventas.some(t =>
        String(t.patente||"").toLowerCase().includes(q) ||
        String(t.factura||"").toLowerCase().includes(q)
      );
      const anyPago = g.pagos.some(p => String(p.nroTransferencia||"").toLowerCase().includes(q));
      return name.includes(q) || anyVenta || anyPago;
    });
  }

  for(const g of groups){
    g.saldo = g.ventasImporte - g.pagosAceptados;
    g.daysSincePagoOk = g.lastPagoOkISO ? daysSince(g.lastPagoOkISO) : null;
  }

  // ===== TOP MOROSOS =====
  const mor = groups
    .filter(g=>g.saldo > 0.01)
    .sort((a,b)=>b.saldo - a.saldo)
    .slice(0, 10);

  // cache para CSV
  window.__morosos_cache = {
    concId: scope,
    from, to,
    rows: mor.map(g => ({
      clienteId: g.clienteId,
      cliente: g.cliente?.nombre || "Cliente",
      saldo: g.saldo,
      ventas: g.ventasImporte,
      pagosOk: g.pagosAceptados,
      pendientes: g.pagosPendientes,
      ultimaCompraISO: g.lastVentaISO || "",
      ultimoPagoOkISO: g.lastPagoOkISO || "",
      diasDesdePagoOk: g.lastPagoOkISO ? g.daysSincePagoOk : ""
    }))
  };

  if(mor.length===0){
    elMor.innerHTML = `<div class="muted">No hay morosos en este rango.</div>`;
  }else{
    const max = Math.max(...mor.map(x=>x.saldo), 1);
    elMor.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:10px;">
        ${mor.map(g=>{
          const w = Math.round((g.saldo/max)*100);
          const lastV = g.lastVentaISO ? fmtDT(g.lastVentaISO) : "—";
          const lastP = g.lastPagoOkISO ? fmtDT(g.lastPagoOkISO) : "Sin pagos aceptados";
          const dias = g.lastPagoOkISO ? `${g.daysSincePagoOk} días` : "—";

          return `
            <div class="card tx-card">
              <div class="row" style="justify-content:space-between; align-items:flex-start;">
                <div style="min-width:0;">
                  <div class="tx-title">${esc(g.cliente?.nombre || "Cliente")}</div>
                  <div class="tx-sub">Saldo: <b>${money(g.saldo)}</b></div>
                  <div class="muted small">Última compra: <b>${esc(lastV)}</b></div>
                  <div class="muted small">Último pago OK: <b>${esc(lastP)}</b> ${g.lastPagoOkISO ? `· <span class="muted small">(${dias})</span>` : ""}</div>
                </div>
                <div class="row" style="flex-wrap:wrap; justify-content:flex-end;">
                  <button class="btn ghost" data-open-cli="${g.clienteId}">Ver detalle</button>
                </div>
              </div>

              <div class="bar" style="margin-top:10px;">
                <div style="width:${w}%; background: rgba(239,68,68,.60);"></div>
              </div>
            </div>
          `;
        }).join("")}
      </div>
    `;

    elMor.querySelectorAll("button[data-open-cli]").forEach(b=>{
      b.addEventListener("click", ()=>openTxDetalle(session, Number(b.getAttribute("data-open-cli"))));
    });
  }

  // ===== BLOQUES POR CLIENTE =====
  groups.sort((a,b)=> b.ventasImporte - a.ventasImporte);

  if(groups.length===0){
    el.innerHTML = `<div class="muted">No hay movimientos para mostrar.</div>`;
    return;
  }

  el.innerHTML = groups.map(g=>{
    const donut = donutGradientLitros(g.litrosByProd);
    return `
      <div class="card tx-card">
        <div class="row" style="justify-content:space-between;">
          <div style="min-width:0;">
            <div class="tx-title">${esc(g.cliente?.nombre || "Cliente")}</div>
            <div class="tx-sub">${g.ventas.length} ventas · ${g.pagos.length} pagos</div>
            <div class="muted small">Última compra: <b>${esc(g.lastVentaISO ? fmtDT(g.lastVentaISO) : "—")}</b></div>
            <div class="muted small">Último pago OK: <b>${esc(g.lastPagoOkISO ? fmtDT(g.lastPagoOkISO) : "—")}</b></div>
          </div>
          <div class="donut dynamic" style="background:${donut};"></div>
        </div>

        <div class="tx-kpis" style="margin-top:10px;">
          <div class="tx-kpi"><div class="k">Ventas</div><div class="v">${money(g.ventasImporte)}</div></div>
          <div class="tx-kpi"><div class="k">Pagos OK</div><div class="v">${money(g.pagosAceptados)}</div></div>
          <div class="tx-kpi"><div class="k">Pendientes</div><div class="v">${money(g.pagosPendientes)}</div></div>
          <div class="tx-kpi"><div class="k">Saldo</div><div class="v">${money(g.saldo)}</div></div>
        </div>

        <div class="row" style="margin-top:10px; justify-content:flex-end;">
          <button class="btn ghost" data-open-cli="${g.clienteId}">Ver detalle</button>
        </div>
      </div>
    `;
  }).join("");

  el.querySelectorAll("button[data-open-cli]").forEach(b=>{
    b.addEventListener("click", ()=>openTxDetalle(session, Number(b.getAttribute("data-open-cli"))));
  });
}

function initGroup(db, clienteId){
  return {
    clienteId,
    cliente: getClienteById(db, clienteId),
    ventas: [],
    pagos: [],
    litrosByProd: {},
    ventasImporte: 0,
    ventasLitros: 0,
    pagosAceptados: 0,
    pagosPendientes: 0,
    saldo: 0,
    lastVentaISO: null,
    lastPagoOkISO: null,
    daysSincePagoOk: null
  };
}

function openTxDetalle(session, clienteId){
  const db = loadDB();
  const scope = getScopeConcesionarioId(session, db);
  if(scope===0) return alert("Elegí concesionario.");

  const from = document.getElementById("concTxFrom")?.value || null;
  const to = document.getElementById("concTxTo")?.value || null;

  const cli = getClienteById(db, clienteId);

  const ventas = (db.transacciones||[])
    .filter(t=>t.concesionarioId===scope && t.clienteId===clienteId)
    .filter(t=>inRangeISO(t.ts||t.creadoEn, from, to))
    .sort((a,b)=> new Date(b.ts||b.creadoEn) - new Date(a.ts||a.creadoEn));

  const pagos = (db.pagos||[])
    .filter(p=>p.concesionarioId===scope && p.clienteId===clienteId)
    .filter(p=>inRangePago(p, from, to))
    .sort((a,b)=> new Date(b.creadoEn) - new Date(a.creadoEn));

  const ventasTotal = ventas.reduce((a,b)=>a+Number(b.importe||0),0);
  const pagosOk = pagos.filter(p=>p.estado==="ACEPTADO").reduce((a,b)=>a+Number(b.importe||0),0);
  const pagosPend = pagos.filter(p=>p.estado==="PENDIENTE").reduce((a,b)=>a+Number(b.importe||0),0);
  const saldo = ventasTotal - pagosOk;

  const lastVentaISO = ventas[0]?.ts || ventas[0]?.creadoEn || "";
  const lastPagoOkISO = pagos.find(p=>p.estado==="ACEPTADO")?.confirmadoEn || "";

  // cache para CSV cliente
  window.__cli_det_cache = {
    concId: scope,
    from, to,
    clienteId,
    cliente: cli?.nombre || "Cliente",
    ventas,
    pagos
  };

  document.getElementById("concTxTitle").textContent = `Detalle — ${cli?.nombre || "Cliente"}`;

  document.getElementById("concTxBody").innerHTML = `
    <div class="tx-kpis">
      <div class="tx-kpi"><div class="k">Ventas</div><div class="v">${money(ventasTotal)}</div></div>
      <div class="tx-kpi"><div class="k">Pagos OK</div><div class="v">${money(pagosOk)}</div></div>
      <div class="tx-kpi"><div class="k">Pendientes</div><div class="v">${money(pagosPend)}</div></div>
      <div class="tx-kpi"><div class="k">Saldo</div><div class="v">${money(saldo)}</div></div>
    </div>

    <div class="muted small" style="margin-top:10px;">
      Última compra: <b>${esc(lastVentaISO ? fmtDT(lastVentaISO) : "—")}</b> ·
      Último pago OK: <b>${esc(lastPagoOkISO ? fmtDT(lastPagoOkISO) : "—")}</b>
    </div>

    <hr class="sep" />

    <h3>Ventas</h3>
    ${ventas.length ? `
      <table class="table">
        <thead><tr><th>Fecha</th><th>Patente</th><th>Producto</th><th>Litros</th><th>Factura</th><th>Importe</th></tr></thead>
        <tbody>
          ${ventas.map(t=>`
            <tr>
              <td>${new Date(t.ts||t.creadoEn).toLocaleString()}</td>
              <td><b>${esc(t.patente||"")}</b></td>
              <td>${esc(t.producto||"")}</td>
              <td>${Number(t.litros||0).toFixed(2)}</td>
              <td>${esc(t.factura||"—")}</td>
              <td>${money(t.importe)}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    ` : `<div class="muted">Sin ventas.</div>`}

    <hr class="sep" />

    <h3>Pagos</h3>
    ${pagos.length ? `
      <table class="table">
        <thead><tr><th>Fecha</th><th>Banco</th><th>Tx</th><th>Estado</th><th>Importe</th></tr></thead>
        <tbody>
          ${pagos.map(p=>`
            <tr>
              <td>${esc(p.fecha)}</td>
              <td>${esc(p.banco)}</td>
              <td>${esc(p.nroTransferencia)}</td>
              <td><b>${esc(p.estado)}</b></td>
              <td>${money(p.importe)}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    ` : `<div class="muted">Sin pagos.</div>`}
  `;

  document.getElementById("concTxModal").classList.remove("hidden");
}

function exportMorososCSV(){
  const db = loadDB();
  const cache = window.__morosos_cache;
  if(!cache || !cache.rows || cache.rows.length===0){
    alert("No hay ranking para exportar. Entrá a Transacciones y generá el Top morosos.");
    return;
  }
  const conc = getConcesionarioById(db, cache.concId);
  const concName = conc?.nombre || `Concesionario_${cache.concId}`;
  const from = cache.from || "";
  const to = cache.to || "";

  const header = [
    "Concesionario","Desde","Hasta",
    "Cliente","Saldo","Ventas","Pagos_OK","Pendientes",
    "Ultima_compra","Ultimo_pago_OK","Dias_desde_pago_OK"
  ];
  const lines = [header.join(",")];

  for(const r of cache.rows){
    lines.push([
      csvEscape(concName),
      csvEscape(from),
      csvEscape(to),
      csvEscape(r.cliente),
      csvEscape(Number(r.saldo||0).toFixed(2)),
      csvEscape(Number(r.ventas||0).toFixed(2)),
      csvEscape(Number(r.pagosOk||0).toFixed(2)),
      csvEscape(Number(r.pendientes||0).toFixed(2)),
      csvEscape(r.ultimaCompraISO ? fmtDT(r.ultimaCompraISO) : ""),
      csvEscape(r.ultimoPagoOkISO ? fmtDT(r.ultimoPagoOkISO) : ""),
      csvEscape(r.diasDesdePagoOk==null ? "" : String(r.diasDesdePagoOk))
    ].join(","));
  }

  const safe = concName.replaceAll(" ","_").replaceAll("/","-");
  const fname = `morosos_${safe}_${from||"all"}_${to||"all"}.csv`;
  downloadTextFile(fname, lines.join("\n"));
}

function exportClienteDetalleCSV(){
  const db = loadDB();
  const cache = window.__cli_det_cache;
  if(!cache || !cache.ventas || !cache.pagos){
    alert("Abrí primero el detalle de un cliente (Ver detalle) y luego exportá.");
    return;
  }
  const conc = getConcesionarioById(db, cache.concId);
  const concName = conc?.nombre || `Concesionario_${cache.concId}`;
  const from = cache.from || "";
  const to = cache.to || "";

  // CSV con una columna "Tipo" (VENTA/PAGO)
  const header = [
    "Concesionario","Desde","Hasta",
    "Cliente","Tipo","FechaHora","Patente","Producto","Litros","Factura",
    "Banco","Tx","EstadoPago","Importe"
  ];
  const lines = [header.join(",")];

  for(const t of cache.ventas){
    lines.push([
      csvEscape(concName),
      csvEscape(from),
      csvEscape(to),
      csvEscape(cache.cliente),
      "VENTA",
      csvEscape(fmtDT(t.ts||t.creadoEn)),
      csvEscape(t.patente||""),
      csvEscape(t.producto||""),
      csvEscape(Number(t.litros||0).toFixed(2)),
      csvEscape(t.factura||""),
      "", "", "", // banco/tx/estado
      csvEscape(Number(t.importe||0).toFixed(2))
    ].join(","));
  }

  for(const p of cache.pagos){
    lines.push([
      csvEscape(concName),
      csvEscape(from),
      csvEscape(to),
      csvEscape(cache.cliente),
      "PAGO",
      csvEscape(p.fecha || fmtDT(p.creadoEn)),
      "", "", "", "", // patente/producto/litros/factura
      csvEscape(p.banco||""),
      csvEscape(p.nroTransferencia||""),
      csvEscape(p.estado||""),
      csvEscape(Number(p.importe||0).toFixed(2))
    ].join(","));
  }

  const safeCli = String(cache.cliente).replaceAll(" ","_").replaceAll("/","-");
  const fname = `cliente_detalle_${safeCli}_${from||"all"}_${to||"all"}.csv`;
  downloadTextFile(fname, lines.join("\n"));
}

/* =========================================================
   PAGOS (aceptar/rechazar)
   ========================================================= */
function renderPagos(){
  return `
    <section class="card">
      <div class="row" style="justify-content:space-between; flex-wrap:wrap;">
        <div>
          <h2 style="margin:0;">Pagos</h2>
          <div class="muted">Aceptá o rechazá pagos pendientes.</div>
        </div>
        <button class="btn" id="concPayRefresh">Actualizar</button>
      </div>

      <div id="concPayList" style="margin-top:12px;"></div>
    </section>
  `;
}

function mountPagos(session){
  document.getElementById("concPayRefresh")?.addEventListener("click", ()=>renderPagosList(session));
  renderPagosList(session);
}

function renderPagosList(session){
  const db = loadDB();
  const el = document.getElementById("concPayList");
  if(!el) return;

  const scope = getScopeConcesionarioId(session, db);
  if(scope===0) return el.innerHTML = `<div class="muted">Elegí un concesionario (no "Todos").</div>`;

  const list = (db.pagos||[])
    .filter(p=>p.concesionarioId===scope)
    .sort((a,b)=> new Date(b.creadoEn) - new Date(a.creadoEn));

  if(list.length===0) return el.innerHTML = `<div class="muted">No hay pagos.</div>`;

  el.innerHTML = list.map(p=>{
    const cli = getClienteById(db, p.clienteId);
    const pend = p.estado==="PENDIENTE";
    return `
      <div class="card tx-card" style="margin-bottom:10px;">
        <div class="row" style="justify-content:space-between; align-items:flex-start;">
          <div>
            <div class="tx-title">${esc(cli?.nombre||"Cliente")} · ${money(p.importe)}</div>
            <div class="tx-sub">Fecha: ${esc(p.fecha)} · Banco: ${esc(p.banco)} · Tx: <b>${esc(p.nroTransferencia)}</b></div>
            <div class="tx-sub">Estado: <b>${esc(p.estado)}</b></div>
          </div>
          <div class="row" style="flex-wrap:wrap;">
            ${pend ? `
              <button class="btn" data-acc="${p.id}">Aceptar</button>
              <button class="btn danger" data-rej="${p.id}">Rechazar</button>
            ` : `<span class="pill">OK</span>`}
          </div>
        </div>
      </div>
    `;
  }).join("");

  el.querySelectorAll("button[data-acc]").forEach(b=>b.addEventListener("click", ()=>setPagoEstado(session, Number(b.getAttribute("data-acc")), "ACEPTADO")));
  el.querySelectorAll("button[data-rej]").forEach(b=>b.addEventListener("click", ()=>setPagoEstado(session, Number(b.getAttribute("data-rej")), "RECHAZADO")));
}

function setPagoEstado(session, pagoId, estado){
  const db = loadDB();
  const scope = getScopeConcesionarioId(session, db);
  const p = (db.pagos||[]).find(x=>x.id===pagoId);
  if(!p) return;
  if(p.concesionarioId !== scope) return alert("No autorizado.");
  if(!confirm(`¿Marcar pago como ${estado}?`)) return;

  p.estado = estado;
  p.confirmadoEn = new Date().toISOString();
  p.confirmadoPor = session.userId || null;

  pushNotificacion(db, {
    tipo: "PAGO_"+estado,
    paraRol: "CLIENTE",
    paraClienteId: p.clienteId,
    mensaje: `Tu pago ${money(p.importe)} (Tx ${p.nroTransferencia}) fue ${estado}.`
  });

  saveDB(db);
  renderPagosList(session);
}
