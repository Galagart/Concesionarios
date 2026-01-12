// js/views/home.js
import { loadDB, nombreConcesionario } from "../db.js";

export function renderView(session){
  const db = loadDB();
  return `
    <section class="card">
      <h2>Inicio</h2>
      <p class="muted">Las opciones disponibles dependen de tu rol.</p>

      <div class="tx-kpis">
        <div class="tx-kpi"><div class="k">Usuario</div><div class="v">${session.username}</div></div>
        <div class="tx-kpi"><div class="k">Rol</div><div class="v">${session.rol}</div></div>
        <div class="tx-kpi"><div class="k">Concesionario</div><div class="v">${nombreConcesionario(db, session.concesionarioId)}</div></div>
      </div>

      <hr class="sep" />

      <div class="muted small">
        Tip: si algo no se ve, hacé <span class="kbd">Ctrl</span> + <span class="kbd">Shift</span> + <span class="kbd">R</span>.
      </div>
    </section>
  `;
}

export function mountView(){ /* nada */ }
