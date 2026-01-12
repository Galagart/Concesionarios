// js/views/vendedor.js
import {
  ensureDBSeed, loadDB, saveDB, nextId,
  PRODUCTOS, findVehiculoByPatente, getClienteById, getConcesionarioById,
  litrosConsumidosVehiculoMes, periodKey
} from "../db.js";

export function renderView(session, route){
  if(route !== "vendedor-ventas"){
    return `<section class="card"><h2>Vendedor</h2><p class="muted">Seleccioná “Ventas”.</p></section>`;
  }

  return `
    <section class="card">
      <h2>Ventas</h2>
      <div class="muted">Buscá por <b>patente</b>. El vendedor puede vender a cualquier cliente.</div>

      <div class="grid" style="margin-top:12px; grid-template-columns: 1fr 200px; gap:10px;">
        <input class="input" id="vendPatente" placeholder="Patente (ej: AA123BB)" />
        <button class="btn" id="vendBuscar">Buscar</button>
      </div>

      <div id="vendResultado" style="margin-top:12px;"></div>
    </section>

    <section class="card" style="margin-top:12px;">
      <h3>Mis transacciones recientes</h3>
      <div class="muted small">Podés editar durante 15 minutos desde la carga.</div>
      <div id="vendTxList" style="margin-top:12px;"></div>
    </section>

    <div class="modal hidden" id="vendEditModal">
      <div class="modal-card">
        <div class="row" style="justify-content:space-between;">
          <h3 style="margin:0;">Editar transacción</h3>
          <button class="btn ghost" id="vendEditClose">Cerrar</button>
        </div>
        <div id="vendEditBody" style="margin-top:10px;"></div>
      </div>
    </div>
  `;
}

export function mountView(session, route){
  ensureDBSeed();
  if(route !== "vendedor-ventas") return;

  const $ = (id)=>document.getElementById(id);

  $("vendBuscar")?.addEventListener("click", ()=>buscarYRender(session, $("vendPatente").value));
  $("vendPatente")?.addEventListener("keydown", (e)=>{ if(e.key==="Enter") $("vendBuscar").click(); });

  $("vendEditClose")?.addEventListener("click", ()=>$("vendEditModal").classList.add("hidden"));

  renderTxList(session);
}

function buscarYRender(session, patente){
  const db = loadDB();
  const v = findVehiculoByPatente(db, patente);
  const out = document.getElementById("vendResultado");

  if(!v){
    out.innerHTML = `<div class="pill bad">No se encontró un vehículo activo con esa patente.</div>`;
    return;
  }

  const cli = getClienteById(db, v.clienteId);
  const concCliente = getConcesionarioById(db, cli?.concesionarioId);

  const productos = (v.productosHabilitados || []).filter(p => PRODUCTOS.includes(p));
  const opts = productos.map(p=>`<option value="${p}">${p}</option>`).join("");

  const consumidoMes = litrosConsumidosVehiculoMes(db, v.id, periodKey());
  const lim = Number(v.limiteLitrosMensualTotal || 0);

  out.innerHTML = `
    <div class="card tx-card">
      <div class="row" style="justify-content:space-between;">
        <div>
          <div class="tx-title">${cli?.nombre || "Cliente"} — ${v.patente}</div>
          <div class="tx-sub">Vehículo: ${v.descripcion || "—"} · Cliente de: ${concCliente?.nombre || "Sin concesionario"}</div>
          <div class="tx-sub">${lim>0 ? `Límite mensual total: <b>${lim} L</b> · Consumido este mes: <b>${consumidoMes.toFixed(2)} L</b>` : `Sin límite mensual configurado.`}</div>
        </div>
        <div class="donut"></div>
      </div>

      <div class="grid" style="margin-top:12px; grid-template-columns: 1fr 1fr; gap:10px;">
        <div>
          <div class="small muted">Producto</div>
          <select class="input" id="vendProd">${opts}</select>
        </div>
        <div>
          <div class="small muted">Litros</div>
          <input class="input" id="vendLitros" type="number" min="0" step="0.01" placeholder="0" />
        </div>
      </div>

      <div class="grid" style="margin-top:10px; grid-template-columns: 1fr 1fr; gap:10px;">
        <div>
          <div class="small muted">Factura</div>
          <input class="input" id="vendFactura" placeholder="Ej: A-0001-00001234" />
        </div>
        <div>
          <div class="small muted">Importe</div>
          <input class="input" id="vendImporte" type="number" min="0" step="0.01" placeholder="0" />
        </div>
      </div>

      <div class="row" style="margin-top:12px; justify-content:flex-end;">
        <button class="btn" id="vendConfirmar">Confirmar venta</button>
      </div>

      <div id="vendMsg" style="margin-top:10px;"></div>
    </div>
  `;

  document.getElementById("vendConfirmar")?.addEventListener("click", ()=>{
    confirmarVenta(session, v.id);
  });
}

function confirmarVenta(session, vehiculoId){
  const db = loadDB();
  const veh = db.vehiculos.find(x=>x.id===vehiculoId);
  const cli = getClienteById(db, veh?.clienteId);
  const msg = document.getElementById("vendMsg");

  if(!veh || !cli){
    msg.innerHTML = `<div class="pill bad">Error interno: vehículo/cliente.</div>`;
    return;
  }

  const prod = document.getElementById("vendProd").value;
  const litros = Number(document.getElementById("vendLitros").value || 0);
  const factura = (document.getElementById("vendFactura").value || "").trim();
  const importe = Number(document.getElementById("vendImporte").value || 0);

  if(!prod) return msg.innerHTML = `<div class="pill bad">Elegí un producto.</div>`;
  if(!(litros > 0)) return msg.innerHTML = `<div class="pill bad">Litros inválidos.</div>`;
  if(!factura) return msg.innerHTML = `<div class="pill bad">Factura obligatoria.</div>`;
  if(!(importe > 0)) return msg.innerHTML = `<div class="pill bad">Importe inválido.</div>`;

  // límite total mensual por vehículo (sumatoria litros del mes)
  const lim = Number(veh.limiteLitrosMensualTotal || 0);
  if(lim > 0){
    const consumido = litrosConsumidosVehiculoMes(db, veh.id, periodKey());
    if(consumido + litros > lim + 1e-9){
      msg.innerHTML = `<div class="pill bad">Excede límite mensual total (${lim} L). Consumido: ${consumido.toFixed(2)} L.</div>`;
      return;
    }
  }

  const creadoEn = new Date().toISOString();
  const editableHasta = new Date(Date.now() + 15*60*1000).toISOString();

  db.transacciones.push({
    id: nextId(db.transacciones),
    ts: creadoEn,
    creadoEn,
    editableHasta,

    concesionarioId: session.concesionarioId,   // venta pertenece al local del vendedor
    vendedorId: session.userId,

    clienteId: cli.id,
    vehiculoId: veh.id,
    patente: veh.patente,

    producto: prod,
    litros,
    factura,
    importe
  });

  saveDB(db);
  msg.innerHTML = `<div class="pill ok">Venta cargada. Factura ${factura} · $${importe.toFixed(2)}</div>`;
  renderTxList(session);
}

function renderTxList(session){
  const db = loadDB();
  const el = document.getElementById("vendTxList");
  if(!el) return;

  const mine = db.transacciones
    .filter(t => t.vendedorId === session.userId)
    .sort((a,b)=> new Date(b.ts||b.creadoEn) - new Date(a.ts||a.creadoEn))
    .slice(0, 25);

  if(mine.length === 0){
    el.innerHTML = `<div class="muted">Todavía no hay transacciones cargadas por vos.</div>`;
    return;
  }

  el.innerHTML = mine.map(t=>{
    const cli = getClienteById(db, t.clienteId);
    const editable = new Date() <= new Date(t.editableHasta);
    return `
      <div class="card" style="margin-bottom:10px;">
        <div class="row" style="justify-content:space-between;">
          <div>
            <div><b>${cli?.nombre||"Cliente"}</b> · ${t.patente} · ${t.producto} · ${Number(t.litros||0).toFixed(2)} L</div>
            <div class="small muted">${new Date(t.ts||t.creadoEn).toLocaleString()} · Factura: ${t.factura||"—"} · $${Number(t.importe||0).toFixed(2)}</div>
          </div>
          <div>
            ${editable ? `<button class="btn" data-edit="${t.id}">Editar</button>` : `<span class="pill">Fijada</span>`}
          </div>
        </div>
      </div>
    `;
  }).join("");

  el.querySelectorAll("button[data-edit]").forEach(btn=>{
    btn.addEventListener("click", ()=>{
      const id = Number(btn.getAttribute("data-edit"));
      openEditModal(session, id);
    });
  });
}

function openEditModal(session, txId){
  const db = loadDB();
  const tx = db.transacciones.find(t=>t.id===txId);
  if(!tx) return;

  if(new Date() > new Date(tx.editableHasta)){
    alert("Ya pasaron 15 minutos. Solo Admin/Concesionario podrán modificar (lo haremos en sus paneles).");
    return;
  }

  const modal = document.getElementById("vendEditModal");
  const body = document.getElementById("vendEditBody");
  const cli = getClienteById(db, tx.clienteId);

  body.innerHTML = `
    <div class="muted">Cliente: <b>${cli?.nombre||"—"}</b> · ${tx.patente}</div>

    <div class="grid" style="margin-top:12px; grid-template-columns: 1fr 1fr; gap:10px;">
      <label class="field">
        <span class="field-label">Litros</span>
        <input class="input" id="editLitros" type="number" min="0" step="0.01" value="${Number(tx.litros||0)}" />
      </label>
      <label class="field">
        <span class="field-label">Importe</span>
        <input class="input" id="editImporte" type="number" min="0" step="0.01" value="${Number(tx.importe||0)}" />
      </label>
    </div>

    <div class="grid" style="margin-top:10px; grid-template-columns: 1fr 1fr; gap:10px;">
      <label class="field">
        <span class="field-label">Factura</span>
        <input class="input" id="editFactura" value="${tx.factura || ""}" />
      </label>
      <label class="field">
        <span class="field-label">Producto</span>
        <select class="input" id="editProd">
          ${PRODUCTOS.map(p=>`<option value="${p}" ${p===tx.producto?"selected":""}>${p}</option>`).join("")}
        </select>
      </label>
    </div>

    <div class="row" style="margin-top:12px; justify-content:flex-end;">
      <button class="btn" id="editGuardar">Guardar</button>
    </div>

    <div id="editMsg" style="margin-top:10px;"></div>
  `;

  document.getElementById("editGuardar")?.addEventListener("click", ()=>{
    const litros = Number(document.getElementById("editLitros").value || 0);
    const importe = Number(document.getElementById("editImporte").value || 0);
    const factura = (document.getElementById("editFactura").value || "").trim();
    const producto = document.getElementById("editProd").value;
    const msg = document.getElementById("editMsg");

    if(!(litros > 0)) return msg.innerHTML = `<div class="pill bad">Litros inválidos.</div>`;
    if(!(importe > 0)) return msg.innerHTML = `<div class="pill bad">Importe inválido.</div>`;
    if(!factura) return msg.innerHTML = `<div class="pill bad">Factura obligatoria.</div>`;

    tx.litros = litros;
    tx.importe = importe;
    tx.factura = factura;
    tx.producto = producto;

    saveDB(db);
    msg.innerHTML = `<div class="pill ok">Guardado.</div>`;
    renderTxList(session);
  });

  modal.classList.remove("hidden");
}
