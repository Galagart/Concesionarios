// js/views/cliente.js (CSV + banner ACA)
import {
  ensureDBSeed, loadDB, saveDB, nextId,
  PRODUCTOS, getConcesionarioById,
  pushNotificacion,
  litrosConsumidosVehiculoMes,
  periodKey
} from "../db.js";

const BANCOS_AR = [
  "Banco de la Nación Argentina","Banco Provincia","Banco Ciudad","Banco Galicia","Santander Argentina",
  "BBVA Argentina","Banco Macro","Banco Credicoop","ICBC Argentina","Banco Patagonia","Banco Hipotecario",
  "Supervielle","Comafi","Brubank","Ualá / Uilo","Naranja X","Reba"
];

const PROD_COL = {
  "Infinia Diesel": "var(--p-idiesel)",
  "N Super": "var(--p-nsuper)",
  "Infinia": "var(--p-infinia)",
  "D500": "var(--p-d500)"
};

const ACA_IMG_DATA_URI =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAWgAAAFoBAMAAACIy3zmAAAAMFBMVEXu7u7/8PD/7+/5+fn09PTy8vLx8fH19fX///+0tLTZ2dnk5OTn5+eMWmN9AAABXUlEQVR4nO3YwW3CMBQF0VYQvQkKk0mJxYzS4gkz2qg5Qm8bS0n9c+0mJmKx8GfH8gZlQAAAAAAAAAAAAAAAAAAAAAAAOAqv3U9Yl2p7n3vH4b9r1d0V1p7o9kqv9k3c8mK0m0q3n2c1n4v2o4zq9Vb1w8kqk1o8bY0f1bQmJpYQ3Y8r8y3g0r1o0b9wJpQ8sS8p6m0t3t9m2rQ0m3p7pQy2d5xw1bZkq3b6m0ZtqJ5q0m0q2m0p7yqf4cZy3qH8d2m5rK2gVZkq3Wb0q0r1u1V2k8m3u0bqY0c1bqf6nZp2b7m8s7Qm8bqU0bqY0c1bqf6nZp2b7m8s7Qm8bqU0bqY0c1bqf6nZp2b7m8s7Qm8bqU0bqY0c1bqf6nZp2b7m8s7Qm8bqU0bqY0c1bqf6nZp2b7m8s7Qm8bqU0bqY0c1bqf6nZp2b7m8s7Qm8bqU0bqY0c1bqf6nZp2b7m8s7Qm8bqU0bqY0c1bqf6nZp2b7m8s7Qm8bqU0bqY0c1bqf6nZp2b7m8s7Qm8bqU0bqY0c1bqf6nZp2b7m8s7Qm8bqU0bqY0c1bqf6nZp2b7m8s7Qm8bqU0bqY0c1bqf6nZp2b7m8s7Qm8bqU0bqY0c1bqf6nZp2b7m8s7Qm8bqU0bqY0c1bqf6nZp2b7m8s7Qm8bqU0bqY0c1bqf6nZp2b7m8s7Qm8bqU0bqY0c1bqf6nZp2b7m8s7Qm8bqU0bqY0c0AAAAAAAAAAAAAAAAAAAAAAAD4P+8AqYc2b8yV8t8AAAAASUVORK5CYII=";

function esc(s){ return String(s ?? "").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;"); }
function money(n){ return `$${Number(n||0).toFixed(2)}`; }

function lastMonths(n=12){
  const out = [];
  const d = new Date();
  for(let i=0;i<n;i++){
    const x = new Date(d);
    x.setMonth(d.getMonth()-i);
    out.push(periodKey(x));
  }
  return out;
}

// ÚNICA definición
function inMonth(isoOrDateStr, mes){
  if(!mes) return true;
  try{ return periodKey(isoOrDateStr) === mes; }
  catch{ return true; }
}

function clienteIdFromSession(db, session){
  return session.rol === "ADMIN"
    ? (db.clientes.find(c=>c.activo!==false)?.id || null)
    : session.clienteId;
}

function donutGradient(totByProd){
  const total = Object.values(totByProd).reduce((a,b)=>a+Number(b||0),0);
  if(total <= 0) return `conic-gradient(rgba(255,255,255,.14) 0 100%)`;
  let acc = 0;
  const stops = [];
  for(const p of PRODUCTOS){
    const v = Number(totByProd[p]||0);
    if(v<=0) continue;
    const from = (acc/total)*100;
    acc += v;
    const to = (acc/total)*100;
    stops.push(`${PROD_COL[p] || "rgba(255,255,255,.25)"} ${from.toFixed(2)}% ${to.toFixed(2)}%`);
  }
  return `conic-gradient(${stops.join(",")})`;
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
  const isCliente = (session?.rol === "CLIENTE" || session?.rol === "ADMIN");
  if(!isCliente){
    return `<section class="card"><h2>Acceso denegado</h2><p class="muted">Solo CLIENTE o ADMIN.</p></section>`;
  }

  if(route === "cliente-vehiculos") return renderVehiculos();
  if(route === "cliente-cuenta" || route === "cliente" || route === "cliente-transacciones") return renderCuenta();

  return `<section class="card"><h2>Cliente</h2><p class="muted">Seleccioná una opción del menú.</p></section>`;
}

export function mountView(session, route){
  ensureDBSeed();
  if(route === "cliente-vehiculos") return mountVehiculos(session);
  if(route === "cliente-cuenta" || route === "cliente" || route === "cliente-transacciones") return mountCuenta(session);
}

/* =========================================================
   VEHÍCULOS
   ========================================================= */
function renderVehiculos(){
  return `
    <section class="card">
      <div class="row" style="justify-content:space-between; flex-wrap:wrap;">
        <div>
          <h2 style="margin:0;">Mis vehículos</h2>
          <div class="muted">Patentes, descripción, productos y límite mensual total.</div>
        </div>
        <div class="row" style="flex-wrap:wrap;">
          <span class="pill">Mes: <b>${periodKey()}</b></span>
          <button class="btn" id="cliVehRefresh">Actualizar</button>
          <button class="btn" id="cliVehNuevo">+ Agregar vehículo</button>
        </div>
      </div>

      <div id="cliVehList" style="margin-top:12px;"></div>
    </section>

    <div class="modal hidden" id="cliVehModal">
      <div class="modal-card">
        <div class="row" style="justify-content:space-between;">
          <h3 id="cliVehModalTitle" style="margin:0;">Vehículo</h3>
          <button class="btn ghost" id="cliVehModalClose">Cerrar</button>
        </div>
        <div id="cliVehModalBody" style="margin-top:10px;"></div>
      </div>
    </div>
  `;
}

function mountVehiculos(session){
  document.getElementById("cliVehModalClose")?.addEventListener("click", ()=>{
    document.getElementById("cliVehModal")?.classList.add("hidden");
  });
  document.getElementById("cliVehRefresh")?.addEventListener("click", ()=>renderVehList(session));
  document.getElementById("cliVehNuevo")?.addEventListener("click", ()=>openVehModal(session, null));
  renderVehList(session);
}

function renderVehList(session){
  const db = loadDB();
  const el = document.getElementById("cliVehList");
  if(!el) return;

  const clienteId = clienteIdFromSession(db, session);
  if(!clienteId) return el.innerHTML = `<div class="muted">No hay cliente asociado.</div>`;

  const vehs = (db.vehiculos||[])
    .filter(v=>v.clienteId===clienteId && v.activo!==false)
    .sort((a,b)=>String(a.patente||"").localeCompare(String(b.patente||"")));

  if(vehs.length===0) return el.innerHTML = `<div class="muted">Todavía no cargaste vehículos.</div>`;

  const mes = periodKey();

  el.innerHTML = vehs.map(v=>{
    const lim = Number(v.limiteLitrosMensualTotal||0);
    const cons = litrosConsumidosVehiculoMes(db, v.id, mes);
    const rest = lim>0 ? Math.max(0, lim-cons) : null;
    const pct = lim>0 ? Math.max(0, Math.min(100, (cons/lim)*100)) : 0;

    return `
      <div class="card tx-card" style="margin-bottom:10px;">
        <div class="row" style="justify-content:space-between; align-items:flex-start;">
          <div style="min-width:0;">
            <div class="tx-title">${esc(v.patente)}</div>
            <div class="tx-sub">Descripción: ${esc(v.descripcion||"—")}</div>
            <div class="tx-sub">Productos: <b>${esc((v.productosHabilitados||[]).join(" · ")||"—")}</b></div>
            <div class="tx-sub">${lim>0 ? `Límite mensual: <b>${lim} L</b>` : `Sin límite mensual.`}</div>

            ${lim>0 ? `
              <div style="margin-top:8px;">
                <div class="muted small">Consumido: <b>${cons.toFixed(2)} L</b> · Restante: <b>${rest.toFixed(2)} L</b></div>
                <div class="bar" style="margin-top:6px;"><div style="width:${pct.toFixed(1)}%; background: rgba(59,130,246,.65);"></div></div>
              </div>
            ` : `
              <div class="muted small" style="margin-top:8px;">Consumido este mes: <b>${cons.toFixed(2)} L</b></div>
            `}
          </div>
          <div class="row" style="flex-wrap:wrap; justify-content:flex-end;">
            <button class="btn ghost" data-edit-veh="${v.id}">Editar</button>
            <button class="btn danger" data-del-veh="${v.id}">Eliminar</button>
          </div>
        </div>
      </div>
    `;
  }).join("");

  el.querySelectorAll("button[data-edit-veh]").forEach(b=>b.addEventListener("click", ()=>openVehModal(session, Number(b.getAttribute("data-edit-veh")))));
  el.querySelectorAll("button[data-del-veh]").forEach(b=>b.addEventListener("click", ()=>deleteVeh(session, Number(b.getAttribute("data-del-veh")))));
}

function openVehModal(session, vehId){
  const db = loadDB();
  const clienteId = clienteIdFromSession(db, session);
  if(!clienteId) return;

  const isEdit = !!vehId;
  const veh = isEdit ? (db.vehiculos||[]).find(v=>v.id===vehId) : null;

  document.getElementById("cliVehModalTitle").textContent = isEdit ? "Editar vehículo" : "Nuevo vehículo";

  const checked = (p)=> (veh?.productosHabilitados||[]).includes(p) ? "checked" : "";

  document.getElementById("cliVehModalBody").innerHTML = `
    <div class="grid" style="grid-template-columns: 1fr 1fr; gap:10px;">
      <label class="field"><span class="field-label">Patente</span>
        <input class="input" id="vehPatente" value="${esc(veh?.patente||"")}" />
      </label>
      <label class="field"><span class="field-label">Límite mensual total (L)</span>
        <input class="input" id="vehLim" type="number" min="0" step="0.01" value="${veh?.limiteLitrosMensualTotal ?? ""}" placeholder="0" />
      </label>
    </div>

    <label class="field" style="margin-top:10px;"><span class="field-label">Descripción</span>
      <input class="input" id="vehDesc" value="${esc(veh?.descripcion||"")}" />
    </label>

    <div class="muted small" style="margin-top:10px;">Productos habilitados (máximo 2)</div>
    <div class="grid" style="grid-template-columns: 1fr 1fr; gap:8px; margin-top:8px;">
      ${PRODUCTOS.map(p=>`
        <label class="field" style="margin:0;">
          <span class="row" style="gap:8px; align-items:center;">
            <input type="checkbox" class="chkProd" value="${esc(p)}" ${checked(p)} />
            <span>${esc(p)}</span>
          </span>
        </label>
      `).join("")}
    </div>

    <div class="row" style="justify-content:flex-end; margin-top:12px;">
      <button class="btn" id="vehSave">${isEdit ? "Guardar cambios" : "Crear vehículo"}</button>
    </div>
    <div id="vehMsg" style="margin-top:10px;"></div>
  `;

  const syncLimit = ()=>{
    const chks = Array.from(document.querySelectorAll(".chkProd"));
    const sel = chks.filter(c=>c.checked);
    if(sel.length <= 2) return;
    sel[sel.length-1].checked = false;
  };
  document.querySelectorAll(".chkProd").forEach(c=>c.addEventListener("change", syncLimit));

  document.getElementById("vehSave")?.addEventListener("click", ()=>{
    const msg = document.getElementById("vehMsg");
    const patente = (document.getElementById("vehPatente").value||"").trim().toUpperCase();
    const desc = (document.getElementById("vehDesc").value||"").trim();
    const lim = Number(document.getElementById("vehLim").value||0);
    const prods = Array.from(document.querySelectorAll(".chkProd")).filter(c=>c.checked).map(c=>c.value);

    if(!patente) return msg.innerHTML = `<div class="pill bad">Patente obligatoria.</div>`;
    if(prods.length < 1) return msg.innerHTML = `<div class="pill bad">Elegí al menos 1 producto.</div>`;
    if(prods.length > 2) return msg.innerHTML = `<div class="pill bad">Máximo 2 productos.</div>`;
    if(lim < 0) return msg.innerHTML = `<div class="pill bad">Límite inválido.</div>`;

    const db2 = loadDB();
    const dup = (db2.vehiculos||[]).find(v => v.activo!==false && (v.patente||"").toUpperCase()===patente && v.id!==vehId);
    if(dup) return msg.innerHTML = `<div class="pill bad">Ya existe un vehículo activo con esa patente.</div>`;

    if(isEdit){
      const t = (db2.vehiculos||[]).find(v=>v.id===vehId);
      if(!t) return msg.innerHTML = `<div class="pill bad">No se encontró el vehículo.</div>`;
      t.patente = patente; t.descripcion = desc; t.limiteLitrosMensualTotal = lim; t.productosHabilitados = prods;
    }else{
      db2.vehiculos.push({ id: nextId(db2.vehiculos), clienteId, patente, descripcion: desc, limiteLitrosMensualTotal: lim, productosHabilitados: prods, activo: true });
    }

    saveDB(db2);
    msg.innerHTML = `<div class="pill ok">Guardado.</div>`;
    document.getElementById("cliVehModal")?.classList.add("hidden");
    renderVehList(session);
  });

  document.getElementById("cliVehModal")?.classList.remove("hidden");
}

function deleteVeh(session, vehId){
  if(!confirm("¿Eliminar vehículo? (No se borran transacciones históricas)")) return;
  const db = loadDB();
  const v = (db.vehiculos||[]).find(x=>x.id===vehId);
  if(!v) return;
  v.activo = false;
  saveDB(db);
  renderVehList(session);
}

/* =========================================================
   CUENTA CORRIENTE + CSV + banner
   ========================================================= */
function renderCuenta(){
  const meses = lastMonths(12);
  const cur = periodKey(new Date());

  return `
    <section class="card">
      <div class="row" style="justify-content:space-between; flex-wrap:wrap;">
        <div>
          <h2 style="margin:0;">Cuenta corriente</h2>
          <div class="muted">Con gráficos por concesionario y export CSV.</div>
        </div>
        <div class="row" style="flex-wrap:wrap;">
          <label class="field" style="margin:0;">
            <span class="field-label">Mes</span>
            <select class="input" id="cliMes">
              <option value="">Todos</option>
              ${meses.map(m=>`<option value="${m}" ${m===cur?"selected":""}>${m}</option>`).join("")}
            </select>
          </label>
          <button class="btn" id="cliRefresh">Actualizar</button>
          <button class="btn ghost" id="cliCsvResumen">Exportar CSV</button>
        </div>
      </div>

      <div id="cliTotal" style="margin-top:12px;"></div>
      <div id="cliBlocks" class="tx-grid" style="margin-top:12px;"></div>

      <!-- Banner ACA abajo, centrado -->
      <div class="aca-banner-wrap">
  <div class="aca-banner" role="note" aria-label="Promoción ACA">
    <div class="aca-banner__img">
      <img src="./img/ACA.png?v=3" alt="ACA" />
    </div>

    <div class="aca-banner__text">
      <div class="aca-line l1">Obtén un 5% de descuento extra en combustibles</div>
      <div class="aca-line l2">y un 10% en lubricantes + la mejor cobertura en auxilio mecánico</div>
      <div class="aca-line l3">Hacete Socio Corporativo del ACA</div>
    </div>
  </div>
</div>
 
<div class="ypf-banner-wrap">
  <div class="ypf-banner" role="note" aria-label="Promoción YPF BOXES">
    <div class="ypf-banner__img">
      <img src="./img/YPF.png?v=1" alt="YPF Boxes" />
    </div>
    <div class="ypf-banner__dark"></div>
    <div class="ypf-banner__text">
      <div class="ypf-line">
        El mantenimiento de tu flota es importante, consulta por nuestras promociones en YPF BOXES
      </div>
    </div>
  </div>
</div>

    


    <div class="modal hidden" id="cliPagoModal">
      <div class="modal-card">
        <div class="row" style="justify-content:space-between;">
          <h3 style="margin:0;">Registrar transferencia</h3>
          <button class="btn ghost" id="cliPagoClose">Cerrar</button>
        </div>
        <div id="cliPagoBody" style="margin-top:10px;"></div>
      </div>
    </div>

    <div class="modal hidden" id="cliDetalleModal">
      <div class="modal-card">
        <div class="row" style="justify-content:space-between; align-items:center;">
          <h3 id="cliDetTitle" style="margin:0;">Detalle</h3>
          <div class="row">
            <button class="btn ghost" id="cliCsvDetalle">CSV detalle</button>
            <button class="btn ghost" id="cliDetClose">Cerrar</button>
          </div>
        </div>
        <div id="cliDetBody" style="margin-top:10px;"></div>
      </div>
    </div>
  `;
}

// Nota: ACA_IMG_DATA_URI se define arriba, aquí no vuelve a declararse.

function mountCuenta(session){
  document.getElementById("cliRefresh")?.addEventListener("click", ()=>renderBlocksCuenta(session));
  document.getElementById("cliMes")?.addEventListener("change", ()=>renderBlocksCuenta(session));
  document.getElementById("cliPagoClose")?.addEventListener("click", ()=>document.getElementById("cliPagoModal").classList.add("hidden"));
  document.getElementById("cliDetClose")?.addEventListener("click", ()=>document.getElementById("cliDetalleModal").classList.add("hidden"));

  document.getElementById("cliCsvResumen")?.addEventListener("click", ()=>exportClienteResumenCSV(session));
  document.getElementById("cliCsvDetalle")?.addEventListener("click", ()=>exportClienteDetalleCSV(session));

  renderBlocksCuenta(session);
}

function renderBlocksCuenta(session){
  const db = loadDB();
  const clienteId = clienteIdFromSession(db, session);

  const el = document.getElementById("cliBlocks");
  const elTot = document.getElementById("cliTotal");
  if(!el || !elTot) return;

  if(!clienteId){
    el.innerHTML = `<div class="muted">No hay cliente asociado a la sesión.</div>`;
    elTot.innerHTML = "";
    window.__cli_resumen_cache = null;
    return;
  }

  const mes = document.getElementById("cliMes")?.value || "";

  const txAll = (db.transacciones||[]).filter(t=>t.clienteId===clienteId).filter(t=>inMonth(t.ts||t.creadoEn, mes));
  const pagosAll = (db.pagos||[]).filter(p=>p.clienteId===clienteId).filter(p=>inMonth(p.fecha||p.creadoEn, mes));

  const concIds = new Set();
  txAll.forEach(t=>concIds.add(t.concesionarioId));
  pagosAll.forEach(p=>concIds.add(p.concesionarioId));

  const ids = Array.from(concIds).filter(Boolean);
  if(ids.length === 0){
    el.innerHTML = `<div class="muted">Sin movimientos para este período.</div>`;
    elTot.innerHTML = "";
    window.__cli_resumen_cache = { mes, rows: [] };
    return;
  }

  const resumenRows = [];

  const totProdAll = {};
  PRODUCTOS.forEach(p=>totProdAll[p]=0);
  txAll.forEach(t=>{ totProdAll[t.producto] = (totProdAll[t.producto]||0) + Number(t.litros||0); });

  const ventasTotal = txAll.reduce((a,b)=>a+Number(b.importe||0),0);
  const pagosOkTotal = pagosAll.filter(p=>p.estado==="ACEPTADO").reduce((a,b)=>a+Number(b.importe||0),0);
  const pagosPendTotal = pagosAll.filter(p=>p.estado==="PENDIENTE").reduce((a,b)=>a+Number(b.importe||0),0);
  const saldoTotal = ventasTotal - pagosOkTotal;

  elTot.innerHTML = `
    <div class="card tx-card">
      <div class="row" style="justify-content:space-between;">
        <div>
          <div class="tx-title">TOTAL GENERAL (${mes || "Todos"})</div>
          <div class="tx-sub">Ventas: <b>${money(ventasTotal)}</b> · Pagos OK: <b>${money(pagosOkTotal)}</b> · Pend: <b>${money(pagosPendTotal)}</b> · Saldo: <b>${money(saldoTotal)}</b></div>
        </div>
        <div class="donut dynamic" style="background:${donutGradient(totProdAll)};"></div>
      </div>
    </div>
  `;

  el.innerHTML = ids.map(concId=>{
    const c = getConcesionarioById(db, concId);

    const tx = txAll.filter(t=>t.concesionarioId===concId);
    const pagos = pagosAll.filter(p=>p.concesionarioId===concId);

    const ventas = tx.reduce((a,b)=>a+Number(b.importe||0),0);
    const pagosOk = pagos.filter(p=>p.estado==="ACEPTADO").reduce((a,b)=>a+Number(b.importe||0),0);
    const pagosPend = pagos.filter(p=>p.estado==="PENDIENTE").reduce((a,b)=>a+Number(b.importe||0),0);
    const saldo = ventas - pagosOk;

    const totProd = {};
    PRODUCTOS.forEach(p=>totProd[p]=0);
    tx.forEach(t=>{ totProd[t.producto] = (totProd[t.producto]||0) + Number(t.litros||0); });

    resumenRows.push({
      mes,
      concesionarioId: concId,
      concesionario: c?.nombre || `#${concId}`,
      ventas, pagosOk, pagosPend, saldo,
      litrosInfinia: totProd["Infinia"]||0,
      litrosNSuper: totProd["N Super"]||0,
      litrosInfiniaDiesel: totProd["Infinia Diesel"]||0,
      litrosD500: totProd["D500"]||0
    });

    return `
      <div class="card tx-card">
        <div class="row" style="justify-content:space-between;">
          <div>
            <div class="tx-title">${esc(c?.nombre || "Concesionario")}</div>
            <div class="tx-sub">Alias: <b>${esc(c?.alias || "—")}</b> · CBU: <b>${esc(c?.cbu || "—")}</b></div>
          </div>
          <div class="donut dynamic" style="background:${donutGradient(totProd)};"></div>
        </div>

        <div class="tx-kpis">
          <div class="tx-kpi"><div class="k">Ventas</div><div class="v">${money(ventas)}</div></div>
          <div class="tx-kpi"><div class="k">Pagos OK</div><div class="v">${money(pagosOk)}</div></div>
          <div class="tx-kpi"><div class="k">Pendientes</div><div class="v">${money(pagosPend)}</div></div>
          <div class="tx-kpi"><div class="k">Saldo</div><div class="v">${money(saldo)}</div></div>
        </div>

        <div class="row" style="margin-top:12px; justify-content:space-between;">
          <button class="btn ghost" data-det="${concId}">Ver detalle</button>
          <button class="btn" data-pay="${concId}">Registrar transferencia</button>
        </div>
      </div>
    `;
  }).join("");

  window.__cli_resumen_cache = { mes, clienteId, rows: resumenRows };

  el.querySelectorAll("button[data-pay]").forEach(b=>b.addEventListener("click", ()=>openPagoModal(session, clienteId, Number(b.getAttribute("data-pay")))));
  el.querySelectorAll("button[data-det]").forEach(b=>b.addEventListener("click", ()=>openDetalleModal(session, clienteId, Number(b.getAttribute("data-det")))));
}

function openPagoModal(session, clienteId, concesionarioId){
  const db = loadDB();
  const c = getConcesionarioById(db, concesionarioId);

  const body = document.getElementById("cliPagoBody");
  body.innerHTML = `
    <div class="muted">Concesionario: <b>${esc(c?.nombre || "—")}</b></div>
    <div class="muted">Alias: <b>${esc(c?.alias || "—")}</b> · CBU: <b>${esc(c?.cbu || "—")}</b></div>

    <div class="grid" style="margin-top:12px; grid-template-columns: 1fr 1fr; gap:10px;">
      <label class="field"><span class="field-label">Banco</span>
        <select class="input" id="cliBanco">${BANCOS_AR.map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join("")}</select>
      </label>
      <label class="field"><span class="field-label">Fecha</span>
        <input class="input" id="cliFecha" type="date" />
      </label>
    </div>

    <div class="grid" style="margin-top:10px; grid-template-columns: 1fr 1fr; gap:10px;">
      <label class="field"><span class="field-label">Importe</span>
        <input class="input" id="cliImp" type="number" min="0" step="0.01" placeholder="0" />
      </label>
      <label class="field"><span class="field-label">Nro. de transacción</span>
        <input class="input" id="cliNro" placeholder="Ej: 123456789" />
      </label>
    </div>

    <div class="row" style="margin-top:12px; justify-content:flex-end;">
      <button class="btn" id="cliConfirmPago">Confirmar</button>
    </div>

    <div id="cliPagoMsg" style="margin-top:10px;"></div>
  `;

  document.getElementById("cliFecha").value = new Date().toISOString().slice(0,10);

  document.getElementById("cliConfirmPago")?.addEventListener("click", ()=>{
    const banco = document.getElementById("cliBanco").value;
    const fecha = document.getElementById("cliFecha").value;
    const importe = Number(document.getElementById("cliImp").value || 0);
    const nro = (document.getElementById("cliNro").value || "").trim();
    const msg = document.getElementById("cliPagoMsg");

    if(!fecha) return msg.innerHTML = `<div class="pill bad">Fecha obligatoria.</div>`;
    if(!(importe > 0)) return msg.innerHTML = `<div class="pill bad">Importe inválido.</div>`;
    if(!nro) return msg.innerHTML = `<div class="pill bad">Nro. transacción obligatorio.</div>`;

    const db2 = loadDB();
    db2.pagos ||= [];

    db2.pagos.push({
      id: nextId(db2.pagos),
      clienteId,
      concesionarioId,
      banco,
      fecha,
      importe,
      nroTransferencia: nro,
      estado: "PENDIENTE",
      creadoEn: new Date().toISOString(),
      confirmadoEn: null,
      confirmadoPor: null
    });

    pushNotificacion(db2, {
      tipo: "PAGO_PENDIENTE",
      paraRol: "CONCESIONARIO",
      paraConcesionarioId: concesionarioId,
      mensaje: `Pago pendiente: ${money(importe)} · ${banco} · Tx ${nro}`
    });

    saveDB(db2);
    msg.innerHTML = `<div class="pill ok">Pago registrado como PENDIENTE. (No descuenta hasta aceptación)</div>`;

    setTimeout(()=>{
      document.getElementById("cliPagoModal")?.classList.add("hidden");
      renderBlocksCuenta(session);
    }, 400);
  });

  document.getElementById("cliPagoModal").classList.remove("hidden");
}

function openDetalleModal(session, clienteId, concesionarioId){
  const db = loadDB();
  const c = getConcesionarioById(db, concesionarioId);
  const mes = document.getElementById("cliMes")?.value || "";

  const ventas = (db.transacciones||[])
    .filter(t=>t.clienteId===clienteId && t.concesionarioId===concesionarioId)
    .filter(t=>inMonth(t.ts||t.creadoEn, mes))
    .sort((a,b)=> new Date(b.ts||b.creadoEn) - new Date(a.ts||a.creadoEn));

  const pagos = (db.pagos||[])
    .filter(p=>p.clienteId===clienteId && p.concesionarioId===concesionarioId)
    .filter(p=>inMonth(p.fecha||p.creadoEn, mes))
    .sort((a,b)=> new Date(b.creadoEn) - new Date(a.creadoEn));

  window.__cli_det_cache = { mes, clienteId, concesionarioId, concesionario: c?.nombre||`#${concesionarioId}`, ventas, pagos };

  document.getElementById("cliDetTitle").textContent = `Detalle — ${c?.nombre || "Concesionario"} (${mes || "Todos"})`;

  const totalVentas = ventas.reduce((a,b)=>a + Number(b.importe||0), 0);
  const pagosOk = pagos.filter(p=>p.estado==="ACEPTADO").reduce((a,b)=>a + Number(b.importe||0), 0);
  const saldo = totalVentas - pagosOk;

  document.getElementById("cliDetBody").innerHTML = `
    <div class="tx-kpis">
      <div class="tx-kpi"><div class="k">Ventas</div><div class="v">${money(totalVentas)}</div></div>
      <div class="tx-kpi"><div class="k">Pagos OK</div><div class="v">${money(pagosOk)}</div></div>
      <div class="tx-kpi"><div class="k">Saldo</div><div class="v">${money(saldo)}</div></div>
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

  document.getElementById("cliDetalleModal").classList.remove("hidden");
}

function exportClienteResumenCSV(session){
  const cache = window.__cli_resumen_cache;
  if(!cache || !cache.rows) return alert("No hay resumen para exportar. Entrá a Cuenta corriente.");

  const header = [
    "Mes","Concesionario",
    "Ventas","Pagos_OK","Pendientes","Saldo",
    "Litros_Infinia","Litros_NSuper","Litros_Infinia_Diesel","Litros_D500"
  ];
  const lines = [header.join(",")];

  for(const r of cache.rows){
    lines.push([
      csvEscape(r.mes || "Todos"),
      csvEscape(r.concesionario),
      csvEscape(Number(r.ventas||0).toFixed(2)),
      csvEscape(Number(r.pagosOk||0).toFixed(2)),
      csvEscape(Number(r.pagosPend||0).toFixed(2)),
      csvEscape(Number(r.saldo||0).toFixed(2)),
      csvEscape(Number(r.litrosInfinia||0).toFixed(2)),
      csvEscape(Number(r.litrosNSuper||0).toFixed(2)),
      csvEscape(Number(r.litrosInfiniaDiesel||0).toFixed(2)),
      csvEscape(Number(r.litrosD500||0).toFixed(2)),
    ].join(","));
  }

  const fname = `cliente_resumen_${cache.mes||"all"}.csv`;
  downloadTextFile(fname, lines.join("\n"));
}

function exportClienteDetalleCSV(session){
  const cache = window.__cli_det_cache;
  if(!cache) return alert("Abrí primero un Detalle (Ver detalle) y luego exportá.");

  const header = [
    "Mes","Concesionario","Tipo","FechaHora",
    "Patente","Producto","Litros","Factura",
    "Banco","Tx","EstadoPago","Importe"
  ];
  const lines = [header.join(",")];

  for(const t of cache.ventas){
    lines.push([
      csvEscape(cache.mes||"Todos"),
      csvEscape(cache.concesionario),
      "VENTA",
      csvEscape(new Date(t.ts||t.creadoEn).toLocaleString()),
      csvEscape(t.patente||""),
      csvEscape(t.producto||""),
      csvEscape(Number(t.litros||0).toFixed(2)),
      csvEscape(t.factura||""),
      "", "", "",
      csvEscape(Number(t.importe||0).toFixed(2))
    ].join(","));
  }

  for(const p of cache.pagos){
    lines.push([
      csvEscape(cache.mes||"Todos"),
      csvEscape(cache.concesionario),
      "PAGO",
      csvEscape(p.fecha || (p.creadoEn ? new Date(p.creadoEn).toLocaleString() : "")),
      "", "", "", "",
      csvEscape(p.banco||""),
      csvEscape(p.nroTransferencia||""),
      csvEscape(p.estado||""),
      csvEscape(Number(p.importe||0).toFixed(2))
    ].join(","));
  }

  const safe = String(cache.concesionario).replaceAll(" ","_").replaceAll("/","-");
  const fname = `cliente_detalle_${safe}_${cache.mes||"all"}.csv`;
  downloadTextFile(fname, lines.join("\n"));
}
