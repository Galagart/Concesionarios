// js/views/auditor.js (CSV para cada análisis)
import { ensureDBSeed, loadDB, getConcesionarioById, getClienteById, periodKey } from "../db.js";

/* Compat */
export function renderAuditor(session, route){ return renderView(session, route); }
export function mountAuditor(session, route){ return mountView(session, route); }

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
function inPeriod(tsISO, mes){
  if(!mes) return true;
  try{ return periodKey(tsISO) === mes; }catch{ return true; }
}
function daysBetween(aISO, bISO){
  if(!aISO || !bISO) return null;
  const a = new Date(aISO);
  const b = new Date(bISO);
  const ms = b - a;
  return Math.floor(ms / (1000*60*60*24));
}

/* CSV helpers */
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

export function renderView(session, route){
  if(session?.rol !== "AUDITOR" && session?.rol !== "ADMIN"){
    return `
      <section class="card">
        <h2>Acceso denegado</h2>
        <p class="muted">Solo AUDITOR o ADMIN.</p>
      </section>
    `;
  }

  const meses = lastMonths(12);
  const cur = periodKey(new Date());

  return `
    <section class="card">
      <div class="row" style="justify-content:space-between; flex-wrap:wrap;">
        <div>
          <h2 style="margin:0;">Auditor</h2>
          <div class="muted">Panel de análisis (solo lectura) + export CSV</div>
        </div>

        <div class="row" style="flex-wrap:wrap;">
          <label class="field" style="margin:0;">
            <span class="field-label">Mes</span>
            <select class="input" id="audMes">
              <option value="">Todos</option>
              ${meses.map(m=>`<option value="${m}" ${m===cur?"selected":""}>${m}</option>`).join("")}
            </select>
          </label>
          <button class="btn" id="audRefresh">Actualizar</button>
        </div>
      </div>

      <div id="audKpis" style="margin-top:12px;"></div>

      <div class="tx-grid" style="margin-top:12px;">
        <div class="card tx-card">
          <div class="row" style="justify-content:space-between; align-items:center;">
            <div>
              <div class="tx-title">Clientes por concesionario</div>
              <div class="muted small">cliente.concesionarioId</div>
            </div>
            <button class="btn ghost" id="csvConc">CSV</button>
          </div>
          <div id="audTopConc" style="margin-top:10px;"></div>
        </div>

        <div class="card tx-card">
          <div class="row" style="justify-content:space-between; align-items:center;">
            <div>
              <div class="tx-title">Cliente que más consume</div>
              <div class="muted small">Litros e importe (período)</div>
            </div>
            <button class="btn ghost" id="csvCons">CSV</button>
          </div>
          <div id="audTopConsumo" style="margin-top:10px;"></div>
        </div>

        <div class="card tx-card">
          <div class="row" style="justify-content:space-between; align-items:center;">
            <div>
              <div class="tx-title">Cliente que visita más concesionarios</div>
              <div class="muted small">Concesionarios distintos (período)</div>
            </div>
            <button class="btn ghost" id="csvVis">CSV</button>
          </div>
          <div id="audTopVisitas" style="margin-top:10px;"></div>
        </div>

        <div class="card tx-card">
          <div class="row" style="justify-content:space-between; align-items:center;">
            <div>
              <div class="tx-title">Cliente más atrasado</div>
              <div class="muted small">Saldo (all time) + días sin pago OK</div>
            </div>
            <button class="btn ghost" id="csvMor">CSV</button>
          </div>
          <div id="audTopMor" style="margin-top:10px;"></div>
        </div>
      </div>
    </section>
  `;
}

export function mountView(){
  ensureDBSeed();

  document.getElementById("audRefresh")?.addEventListener("click", renderAll);
  document.getElementById("audMes")?.addEventListener("change", renderAll);

  document.getElementById("csvConc")?.addEventListener("click", exportConc);
  document.getElementById("csvCons")?.addEventListener("click", exportConsumo);
  document.getElementById("csvVis")?.addEventListener("click", exportVisitas);
  document.getElementById("csvMor")?.addEventListener("click", exportMor);

  renderAll();

  function renderAll(){
    const mes = document.getElementById("audMes").value;
    const db = loadDB();

    const tx = (db.transacciones||[]).filter(t => inPeriod(t.ts||t.creadoEn, mes));
    const pagos = (db.pagos||[]).filter(p => inPeriod(p.fecha || p.creadoEn, mes));

    const ventasTotal = tx.reduce((a,b)=>a+Number(b.importe||0),0);
    const litrosTotal = tx.reduce((a,b)=>a+Number(b.litros||0),0);
    const pagosOk = pagos.filter(p=>p.estado==="ACEPTADO").reduce((a,b)=>a+Number(b.importe||0),0);
    const pagosPend = pagos.filter(p=>p.estado==="PENDIENTE").reduce((a,b)=>a+Number(b.importe||0),0);

    document.getElementById("audKpis").innerHTML = `
      <div class="tx-kpis">
        <div class="tx-kpi"><div class="k">Período</div><div class="v">${mes || "Todos"}</div></div>
        <div class="tx-kpi"><div class="k">Ventas</div><div class="v">${money(ventasTotal)}</div></div>
        <div class="tx-kpi"><div class="k">Litros</div><div class="v">${litros(litrosTotal)}</div></div>
        <div class="tx-kpi"><div class="k">Pagos OK</div><div class="v">${money(pagosOk)}</div></div>
        <div class="tx-kpi"><div class="k">Pendientes</div><div class="v">${money(pagosPend)}</div></div>
      </div>
    `;

    // conc -> clientes
    const concCount = new Map();
    for(const c of (db.clientes||[])){
      const cid = c.concesionarioId;
      if(!cid) continue;
      concCount.set(cid, (concCount.get(cid)||0)+1);
    }
    const concRank = Array.from(concCount.entries()).map(([cid,count])=>({ cid:Number(cid), count })).sort((a,b)=>b.count-a.count);

    // consumo cliente (periodo)
    const cliCons = new Map();
    for(const t of tx){
      const id = t.clienteId;
      if(!id) continue;
      if(!cliCons.has(id)) cliCons.set(id, { clienteId:id, litros:0, importe:0 });
      const g = cliCons.get(id);
      g.litros += Number(t.litros||0);
      g.importe += Number(t.importe||0);
    }
    const consRank = Array.from(cliCons.values()).sort((a,b)=>b.litros-a.litros);

    // visitas cliente (periodo)
    const cliVis = new Map();
    for(const t of tx){
      const id = t.clienteId;
      if(!id) continue;
      if(!cliVis.has(id)) cliVis.set(id, new Set());
      cliVis.get(id).add(t.concesionarioId);
    }
    const visRank = Array.from(cliVis.entries()).map(([clienteId,set])=>({ clienteId:Number(clienteId), concs:set.size })).sort((a,b)=>b.concs-a.concs);

    // morosidad all time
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
        const dias = last ? daysBetween(last, nowISO) : null;
        return { clienteId:Number(id), saldo, dias };
      })
      .filter(x=>x.saldo > 0.01)
      .sort((a,b)=> b.saldo - a.saldo);

    // cache para CSV
    window.__aud_cache = { mes, concRank, consRank, visRank, morRank };

    // render mini
    document.getElementById("audTopConc").innerHTML = miniList(concRank.slice(0,5).map(r=>{
      const name = getConcesionarioById(db, r.cid)?.nombre || `#${r.cid}`;
      return `${name}: ${r.count} clientes`;
    }));

    document.getElementById("audTopConsumo").innerHTML = miniList(consRank.slice(0,5).map(r=>{
      const name = getClienteById(db, r.clienteId)?.nombre || `Cliente #${r.clienteId}`;
      return `${name}: ${litros(r.litros)} · ${money(r.importe)}`;
    }));

    document.getElementById("audTopVisitas").innerHTML = miniList(visRank.slice(0,5).map(r=>{
      const name = getClienteById(db, r.clienteId)?.nombre || `Cliente #${r.clienteId}`;
      return `${name}: ${r.concs} concesionarios`;
    }));

    document.getElementById("audTopMor").innerHTML = miniList(morRank.slice(0,5).map(r=>{
      const name = getClienteById(db, r.clienteId)?.nombre || `Cliente #${r.clienteId}`;
      return `${name}: ${money(r.saldo)} · ${r.dias==null ? "sin pagos" : r.dias+" días"}`;
    }));
  }

  function miniList(lines){
    if(!lines.length) return `<div class="muted">Sin datos.</div>`;
    return `<div class="muted small" style="display:flex;flex-direction:column;gap:6px;">${lines.map(x=>`<div>• ${esc(x)}</div>`).join("")}</div>`;
  }

  function exportConc(){
    const db = loadDB();
    const c = window.__aud_cache;
    if(!c) return alert("Actualizá primero.");
    const lines = [["Concesionario","Clientes"]];
    for(const r of c.concRank){
      lines.push([getConcesionarioById(db, r.cid)?.nombre || `#${r.cid}`, String(r.count)]);
    }
    downloadTextFile(`aud_clientes_por_concesionario.csv`, lines.map(row=>row.map(csvEscape).join(",")).join("\n"));
  }

  function exportConsumo(){
    const db = loadDB();
    const c = window.__aud_cache;
    if(!c) return alert("Actualizá primero.");
    const lines = [["Mes","Cliente","Litros","Importe"]];
    for(const r of c.consRank){
      lines.push([c.mes||"Todos", getClienteById(db, r.clienteId)?.nombre || `Cliente #${r.clienteId}`, Number(r.litros).toFixed(2), Number(r.importe).toFixed(2)]);
    }
    downloadTextFile(`aud_consumo_clientes_${c.mes||"all"}.csv`, lines.map(row=>row.map(csvEscape).join(",")).join("\n"));
  }

  function exportVisitas(){
    const db = loadDB();
    const c = window.__aud_cache;
    if(!c) return alert("Actualizá primero.");
    const lines = [["Mes","Cliente","Concesionarios_distintos"]];
    for(const r of c.visRank){
      lines.push([c.mes||"Todos", getClienteById(db, r.clienteId)?.nombre || `Cliente #${r.clienteId}`, String(r.concs)]);
    }
    downloadTextFile(`aud_visitas_clientes_${c.mes||"all"}.csv`, lines.map(row=>row.map(csvEscape).join(",")).join("\n"));
  }

  function exportMor(){
    const db = loadDB();
    const c = window.__aud_cache;
    if(!c) return alert("Actualizá primero.");
    const lines = [["Cliente","Saldo","Dias_desde_ultimo_pago_ok"]];
    for(const r of c.morRank){
      lines.push([getClienteById(db, r.clienteId)?.nombre || `Cliente #${r.clienteId}`, Number(r.saldo).toFixed(2), r.dias==null?"":String(r.dias)]);
    }
    downloadTextFile(`aud_morosidad.csv`, lines.map(row=>row.map(csvEscape).join(",")).join("\n"));
  }
}
