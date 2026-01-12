// js/views/admin.js (Dashboard + CSV)
import {
  ensureDBSeed, loadDB,
  getConcesionarioById, getClienteById, periodKey
} from "../db.js";

/* Compat con app.js */
export function renderAdmin(session){ return renderView(session); }
export function mountAdmin(session){ return mountView(session); }

function esc(s){ return String(s ?? "").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;"); }
function money(n){ return `$${Number(n||0).toFixed(2)}`; }
function litros(n){ return `${Number(n||0).toFixed(2)} L`; }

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
function inMonth(isoOrDateStr, mes){
  if(!mes) return true;
  try{ return periodKey(isoOrDateStr) === mes; }catch{ return true; }
}

/* ===== CSV helpers ===== */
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

export function renderView(session){
  if(session?.rol !== "ADMIN"){
    return `<section class="card"><h2>Acceso denegado</h2><p class="muted">Solo ADMIN.</p></section>`;
  }

  const meses = lastMonths(12);
  const cur = periodKey(new Date());

  return `
    <section class="card">
      <div class="row" style="justify-content:space-between; flex-wrap:wrap;">
        <div>
          <h2 style="margin:0;">Admin</h2>
          <div class="muted">Dashboard con gráficos + export CSV</div>
        </div>
        <div class="row" style="flex-wrap:wrap;">
          <label class="field" style="margin:0;">
            <span class="field-label">Mes</span>
            <select class="input" id="admMes">
              <option value="">Todos</option>
              ${meses.map(m=>`<option value="${m}" ${m===cur?"selected":""}>${m}</option>`).join("")}
            </select>
          </label>
          <button class="btn" id="admRefresh">Actualizar</button>
        </div>
      </div>

      <div class="row" style="margin-top:12px; flex-wrap:wrap;">
        <button class="btn" data-tab="dash">Dashboard</button>
        <button class="btn" data-tab="usuarios">Usuarios</button>
      </div>

      <div id="admBody" style="margin-top:12px;"></div>
    </section>
  `;
}

export function mountView(session){
  ensureDBSeed();

  document.getElementById("admRefresh")?.addEventListener("click", ()=>renderTab("dash"));
  document.getElementById("admMes")?.addEventListener("change", ()=>renderTab("dash"));

  document.querySelectorAll("button[data-tab]").forEach(b=>{
    b.addEventListener("click", ()=>renderTab(b.getAttribute("data-tab")));
  });

  renderTab("dash");

  function renderTab(tab){
    if(tab==="dash") return renderDashboard();
    if(tab==="usuarios") return renderUsuarios();
  }

  function renderDashboard(){
    const db = loadDB();
    const mes = document.getElementById("admMes").value;

    const txP = (db.transacciones||[]).filter(t=>inMonth(t.ts||t.creadoEn, mes));
    const pagosP = (db.pagos||[]).filter(p=>inMonth(p.fecha||p.creadoEn, mes));

    const ventasTotal = txP.reduce((a,b)=>a+Number(b.importe||0),0);
    const litrosTotal = txP.reduce((a,b)=>a+Number(b.litros||0),0);
    const pagosOk = pagosP.filter(p=>p.estado==="ACEPTADO").reduce((a,b)=>a+Number(b.importe||0),0);
    const pagosPend = pagosP.filter(p=>p.estado==="PENDIENTE").reduce((a,b)=>a+Number(b.importe||0),0);
    const saldo = ventasTotal - pagosOk;

    // ===== Ventas por concesionario (periodo) =====
    const concMap = new Map();
    for(const t of txP){
      const cid = t.concesionarioId;
      if(!cid) continue;
      if(!concMap.has(cid)) concMap.set(cid, { concId:cid, ventas:0, pagosOk:0, pagosPend:0 });
      concMap.get(cid).ventas += Number(t.importe||0);
    }
    for(const p of pagosP){
      const cid = p.concesionarioId;
      if(!cid) continue;
      if(!concMap.has(cid)) concMap.set(cid, { concId:cid, ventas:0, pagosOk:0, pagosPend:0 });
      if(p.estado==="ACEPTADO") concMap.get(cid).pagosOk += Number(p.importe||0);
      if(p.estado==="PENDIENTE") concMap.get(cid).pagosPend += Number(p.importe||0);
    }
    const concRank = Array.from(concMap.values()).map(x=>({ ...x, saldo: x.ventas - x.pagosOk }))
      .sort((a,b)=>b.ventas-a.ventas);

    // ===== Top clientes por consumo (periodo) =====
    const cliMap = new Map();
    for(const t of txP){
      const id = t.clienteId;
      if(!id) continue;
      if(!cliMap.has(id)) cliMap.set(id, { clienteId:id, litros:0, importe:0 });
      const g = cliMap.get(id);
      g.litros += Number(t.litros||0);
      g.importe += Number(t.importe||0);
    }
    const topConsumo = Array.from(cliMap.values()).sort((a,b)=>b.litros-a.litros);

    // ===== Top morosos (ALL TIME) =====
    const ventasAll = new Map();
    for(const t of (db.transacciones||[])){
      const id = t.clienteId;
      if(!id) continue;
      ventasAll.set(id, (ventasAll.get(id)||0) + Number(t.importe||0));
    }
    const pagosOkAll = new Map();
    const lastPagoOk = new Map();
    for(const p of (db.pagos||[])){
      const id = p.clienteId;
      if(!id) continue;
      if(p.estado==="ACEPTADO"){
        pagosOkAll.set(id, (pagosOkAll.get(id)||0) + Number(p.importe||0));
        const iso = p.confirmadoEn || p.creadoEn || null;
        if(iso){
          const prev = lastPagoOk.get(id);
          if(!prev || new Date(iso) > new Date(prev)) lastPagoOk.set(id, iso);
        }
      }
    }
    const nowISO = new Date().toISOString();
    const morRank = Array.from(new Set([...ventasAll.keys(), ...pagosOkAll.keys()]))
      .map(id=>{
        const v = Number(ventasAll.get(id)||0);
        const p = Number(pagosOkAll.get(id)||0);
        const saldo = v - p;
        const last = lastPagoOk.get(id) || null;
        const dias = last ? Math.floor((new Date(nowISO)-new Date(last))/(1000*60*60*24)) : null;
        return { clienteId:Number(id), ventas:v, pagosOk:p, saldo, dias };
      })
      .filter(x=>x.saldo > 0.01)
      .sort((a,b)=> b.saldo - a.saldo);

    // cache para CSV
    window.__adm_cache = { mes, concRank, topConsumo, morRank };

    const maxVentas = Math.max(1, ...concRank.map(x=>x.ventas));
    const maxLitros = Math.max(1, ...topConsumo.slice(0,10).map(x=>x.litros));
    const maxMor = Math.max(1, ...morRank.slice(0,10).map(x=>x.saldo));

    document.getElementById("admBody").innerHTML = `
      <div class="tx-kpis">
        <div class="tx-kpi"><div class="k">Período</div><div class="v">${mes || "Todos"}</div></div>
        <div class="tx-kpi"><div class="k">Ventas</div><div class="v">${money(ventasTotal)}</div></div>
        <div class="tx-kpi"><div class="k">Litros</div><div class="v">${litros(litrosTotal)}</div></div>
        <div class="tx-kpi"><div class="k">Pagos OK</div><div class="v">${money(pagosOk)}</div></div>
        <div class="tx-kpi"><div class="k">Pendientes</div><div class="v">${money(pagosPend)}</div></div>
        <div class="tx-kpi"><div class="k">Saldo</div><div class="v">${money(saldo)}</div></div>
      </div>

      <div class="tx-grid" style="margin-top:12px;">
        <div class="card tx-card">
          <div class="row" style="justify-content:space-between; align-items:center;">
            <div>
              <div class="tx-title">Ventas por concesionario</div>
              <div class="muted small">Barra = ventas del período</div>
            </div>
            <button class="btn ghost" id="admCsvConc">CSV</button>
          </div>

          <div style="margin-top:10px; display:flex; flex-direction:column; gap:10px;">
            ${concRank.slice(0,10).map(r=>{
              const name = getConcesionarioById(db, r.concId)?.nombre || `#${r.concId}`;
              const w = Math.round((r.ventas/maxVentas)*100);
              return `
                <div>
                  <div class="chart-row">
                    <div class="chart-label muted small">${esc(name)}</div>
                    <div class="chart-val muted small">${money(r.ventas)} · saldo ${money(r.saldo)}</div>
                  </div>
                  <div class="bar"><div style="width:${w}%; background: rgba(59,130,246,.65);"></div></div>
                </div>
              `;
            }).join("")}
          </div>
        </div>

        <div class="card tx-card">
          <div class="row" style="justify-content:space-between; align-items:center;">
            <div>
              <div class="tx-title">Top clientes por consumo</div>
              <div class="muted small">Barra = litros del período</div>
            </div>
            <button class="btn ghost" id="admCsvCons">CSV</button>
          </div>

          <div style="margin-top:10px; display:flex; flex-direction:column; gap:10px;">
            ${topConsumo.slice(0,10).map(r=>{
              const name = getClienteById(db, r.clienteId)?.nombre || `Cliente #${r.clienteId}`;
              const w = Math.round((r.litros/maxLitros)*100);
              return `
                <div>
                  <div class="chart-row">
                    <div class="chart-label muted small">${esc(name)}</div>
                    <div class="chart-val muted small">${litros(r.litros)} · ${money(r.importe)}</div>
                  </div>
                  <div class="bar"><div style="width:${w}%; background: rgba(34,197,94,.55);"></div></div>
                </div>
              `;
            }).join("")}
          </div>
        </div>

        <div class="card tx-card">
          <div class="row" style="justify-content:space-between; align-items:center;">
            <div>
              <div class="tx-title">Top morosos (global)</div>
              <div class="muted small">Barra = saldo all-time</div>
            </div>
            <button class="btn ghost" id="admCsvMor">CSV</button>
          </div>

          <div style="margin-top:10px; display:flex; flex-direction:column; gap:10px;">
            ${morRank.slice(0,10).map(r=>{
              const name = getClienteById(db, r.clienteId)?.nombre || `Cliente #${r.clienteId}`;
              const w = Math.round((r.saldo/maxMor)*100);
              const dias = (r.dias==null) ? "sin pagos OK" : `${r.dias} días`;
              return `
                <div>
                  <div class="chart-row">
                    <div class="chart-label muted small">${esc(name)}</div>
                    <div class="chart-val muted small">${money(r.saldo)} · ${dias}</div>
                  </div>
                  <div class="bar"><div style="width:${w}%; background: rgba(239,68,68,.60);"></div></div>
                </div>
              `;
            }).join("")}
          </div>
        </div>
      </div>
    `;

    document.getElementById("admCsvConc")?.addEventListener("click", exportConcCSV);
    document.getElementById("admCsvCons")?.addEventListener("click", exportConsCSV);
    document.getElementById("admCsvMor")?.addEventListener("click", exportMorCSV);
  }

  function renderUsuarios(){
    const db = loadDB();
    const users = (db.usuarios||[]).slice().sort((a,b)=>String(a.username||"").localeCompare(String(b.username||"")));

    document.getElementById("admBody").innerHTML = `
      <div class="card">
        <div class="tx-title">Usuarios</div>
        <div class="muted small">Vista de usuarios (solo lectura en este panel).</div>
        <table class="table">
          <thead><tr><th>Usuario</th><th>Rol</th><th>Concesionario</th><th>Activo</th></tr></thead>
          <tbody>
            ${users.map(u=>{
              const cn = u.concesionarioId ? (getConcesionarioById(db, u.concesionarioId)?.nombre || u.concesionarioId) : "—";
              return `<tr><td><b>${esc(u.username)}</b></td><td>${esc(u.rol)}</td><td>${esc(cn)}</td><td>${u.activo===false?"NO":"SI"}</td></tr>`;
            }).join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  function exportConcCSV(){
    const db = loadDB();
    const c = window.__adm_cache;
    if(!c) return alert("Actualizá primero el dashboard.");
    const lines = [["Mes","Concesionario","Ventas","Pagos_OK","Pendientes","Saldo"]];
    for(const r of c.concRank){
      const name = getConcesionarioById(db, r.concId)?.nombre || `#${r.concId}`;
      lines.push([c.mes||"Todos", name, r.ventas.toFixed(2), r.pagosOk.toFixed(2), r.pagosPend.toFixed(2), r.saldo.toFixed(2)]);
    }
    downloadTextFile(`admin_ventas_concesionarios_${c.mes||"all"}.csv`, lines.map(row=>row.map(csvEscape).join(",")).join("\n"));
  }

  function exportConsCSV(){
    const db = loadDB();
    const c = window.__adm_cache;
    if(!c) return alert("Actualizá primero el dashboard.");
    const lines = [["Mes","Cliente","Litros","Importe"]];
    for(const r of c.topConsumo){
      const name = getClienteById(db, r.clienteId)?.nombre || `Cliente #${r.clienteId}`;
      lines.push([c.mes||"Todos", name, Number(r.litros).toFixed(2), Number(r.importe).toFixed(2)]);
    }
    downloadTextFile(`admin_top_consumo_${c.mes||"all"}.csv`, lines.map(row=>row.map(csvEscape).join(",")).join("\n"));
  }

  function exportMorCSV(){
    const db = loadDB();
    const c = window.__adm_cache;
    if(!c) return alert("Actualizá primero el dashboard.");
    const lines = [["Cliente","Saldo_all_time","Ventas_all_time","PagosOK_all_time","Dias_desde_ultimo_pago_ok"]];
    for(const r of c.morRank){
      const name = getClienteById(db, r.clienteId)?.nombre || `Cliente #${r.clienteId}`;
      lines.push([name, Number(r.saldo).toFixed(2), Number(r.ventas).toFixed(2), Number(r.pagosOk).toFixed(2), r.dias==null?"":String(r.dias)]);
    }
    downloadTextFile(`admin_morosidad_global.csv`, lines.map(row=>row.map(csvEscape).join(",")).join("\n"));
  }
}
