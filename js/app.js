// js/app.js (compat: renderView o renderX)
import { getSession, setSession, clearSession, authenticate } from "./auth.js";
import { ensureDBSeed, loadDB, nombreConcesionario } from "./db.js";

ensureDBSeed();

const loginModal = document.getElementById("loginModal");
const loginUser  = document.getElementById("loginUser");
const loginPass  = document.getElementById("loginPass");
const btnLogin   = document.getElementById("btnLogin");
const loginErr   = document.getElementById("loginErr");

const appLayout   = document.getElementById("appLayout");
const sessionInfo = document.getElementById("sessionInfo");
const btnLogout   = document.getElementById("btnLogout");
const main        = document.getElementById("mainContent");

function showLogin(){
  if(loginErr){ loginErr.style.display = "none"; loginErr.textContent = ""; }
  if(loginUser) loginUser.value = "";
  if(loginPass) loginPass.value = "";

  loginModal?.classList.remove("hidden");
  if(appLayout) appLayout.style.display = "none";
  if(btnLogout) btnLogout.style.display = "none";
  if(sessionInfo) sessionInfo.textContent = "No autenticado";
  setTimeout(()=>loginUser?.focus(), 50);
}

function hideLogin(){
  loginModal?.classList.add("hidden");
  if(appLayout) appLayout.style.display = "flex";
  if(btnLogout) btnLogout.style.display = "inline-block";
}

function renderHeaderSession(session){
  const db = loadDB();
  const conc = nombreConcesionario(db, session.concesionarioId);
  sessionInfo.textContent =
    `${session.username} · ${session.rol}${session.concesionarioId ? " · " + conc : ""}`;
}

function applyRoleMenu(session){
  document.querySelectorAll(".nav-item, .nav-section").forEach(item => {
    const roles = item.getAttribute("data-roles");
    if(!roles){ item.classList.remove("hidden"); return; }
    const allowed = roles.split(",").map(r=>r.trim().toUpperCase());
    if(session.rol === "ADMIN" || allowed.includes(session.rol)) item.classList.remove("hidden");
    else item.classList.add("hidden");
  });
}

function setActiveNav(route){
  document.querySelectorAll(".nav-item").forEach(i => i.classList.remove("active"));
  const nav = Array.from(document.querySelectorAll(".nav-item"))
    .find(i => i.getAttribute("data-route") === route);
  if(nav) nav.classList.add("active");
}

function guardRoute(session, route){
  if(session.rol === "ADMIN") return route;

  const isConc = route.startsWith("concesionario-");
  const isVend = route.startsWith("vendedor-");
  const isCli  = route.startsWith("cliente-");
  const isAud  = route === "auditor";
  const isAdm  = route === "admin";

  if(isAdm) return "home";
  if(isConc && session.rol !== "CONCESIONARIO") return "home";
  if(isVend && session.rol !== "VENDEDOR") return "home";
  if(isCli  && session.rol !== "CLIENTE") return "home";
  if(isAud  && session.rol !== "AUDITOR") return "home";

  return route;
}

async function importSafe(path){
  try{ return await import(path); }
  catch(e){ return { __error: e, __path: path }; }
}

// Elegir render/mount compatible (nuevo o viejo)
function pickRender(mod, route){
  // Nuevo estilo
  if(typeof mod.renderView === "function") return mod.renderView;

  // Viejo estilo por pantalla
  if(route === "home") return mod.renderHome;

  if(route === "admin") return mod.renderAdmin;
  if(route.startsWith("concesionario-")) return mod.renderConcesionario;
  if(route.startsWith("vendedor-")) return mod.renderVendedor;
  if(route.startsWith("cliente-")) return mod.renderCliente || mod.renderClienteVehiculos;
  if(route === "auditor") return mod.renderAuditor;

  return null;
}

function pickMount(mod, route){
  if(typeof mod.mountView === "function") return mod.mountView;

  if(route === "admin") return mod.mountAdmin;
  if(route.startsWith("concesionario-")) return mod.mountConcesionario;
  if(route.startsWith("vendedor-")) return mod.mountVendedor;
  if(route.startsWith("cliente-")) return mod.mountCliente || mod.mountClienteVehiculos;
  if(route === "auditor") return mod.mountAuditor;

  return null;
}

function callFn(fn, session, route){
  // soporta firmas: (session, route) o (session) o ()
  if(typeof fn !== "function") return null;
  if(fn.length >= 2) return fn(session, route);
  if(fn.length === 1) return fn(session);
  return fn();
}

async function navigate(route){
  const session = getSession();
  if(!session){ showLogin(); return; }

  route = guardRoute(session, route);
  setActiveNav(route);

  let mod;
  if(route === "home") mod = await importSafe("./views/home.js");
  else if(route === "admin") mod = await importSafe("./views/admin.js");
  else if(route.startsWith("concesionario-")) mod = await importSafe("./views/concesionario.js");
  else if(route.startsWith("vendedor-")) mod = await importSafe("./views/vendedor.js");
  else if(route.startsWith("cliente-")) mod = await importSafe("./views/cliente.js");
  else if(route === "auditor") mod = await importSafe("./views/auditor.js");
  else mod = null;

  if(!mod){
    main.innerHTML = `<section class="card"><h2>Ruta desconocida</h2><p class="small">${route}</p></section>`;
    return;
  }
  if(mod.__error){
    main.innerHTML = `
      <section class="card">
        <h2>Error cargando vista</h2>
        <div class="muted">No pude importar: <b>${mod.__path}</b></div>
        <pre style="white-space:pre-wrap; margin-top:10px;">${String(mod.__error)}</pre>
      </section>
    `;
    return;
  }

  const renderFn = pickRender(mod, route);
  const mountFn  = pickMount(mod, route);

  if(typeof renderFn !== "function"){
    main.innerHTML = `
      <section class="card">
        <h2>Vista incompleta</h2>
        <div class="muted">La vista existe pero no expone el renderer esperado para: <b>${route}</b></div>
        <div class="muted small">Busqué: renderView() o render*().</div>
      </section>
    `;
    return;
  }

  const html = callFn(renderFn, session, route);
  main.innerHTML = html || "";

  if(typeof mountFn === "function"){
    try{ callFn(mountFn, session, route); }
    catch(e){
      console.error(e);
      main.insertAdjacentHTML("beforeend", `<div class="pill bad" style="margin-top:10px;">Error en mount: ${String(e)}</div>`);
    }
  }
}

function wireNav(){
  document.querySelectorAll(".nav-item").forEach(item => {
    item.addEventListener("click", () => {
      if(item.classList.contains("hidden")) return;
      navigate(item.getAttribute("data-route"));
    });
  });
}

function boot(){
  const session = getSession();
  if(!session){ showLogin(); return; }

  hideLogin();
  applyRoleMenu(session);
  renderHeaderSession(session);
  wireNav();

  const first = Array.from(document.querySelectorAll(".nav-item"))
    .find(i => !i.classList.contains("hidden"));
  navigate(first ? first.getAttribute("data-route") : "home");
}

btnLogin?.addEventListener("click", () => {
  const u = (loginUser?.value || "").trim();
  const p = (loginPass?.value || "");
  const session = authenticate(u,p);

  if(!session){
    if(loginErr){
      loginErr.textContent = "Usuario o contraseña incorrectos.";
      loginErr.style.display = "block";
    }
    return;
  }

  setSession(session);
  boot();
});

loginPass?.addEventListener("keydown", (e)=>{ if(e.key==="Enter") btnLogin.click(); });
loginUser?.addEventListener("keydown", (e)=>{ if(e.key==="Enter") btnLogin.click(); });

btnLogout?.addEventListener("click", () => {
  clearSession();
  showLogin();
});

boot();
