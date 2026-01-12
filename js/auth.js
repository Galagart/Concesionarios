// js/auth.js
import { ensureDBSeed, loadDB, getUserByUsername } from "./db.js";

export const SESSION_KEY = "app_session_v3";

export function getSession(){
  try{ return JSON.parse(localStorage.getItem(SESSION_KEY)); }
  catch{ return null; }
}

export function setSession(session){
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function clearSession(){
  localStorage.removeItem(SESSION_KEY);
}

export function authenticate(username, password){
  ensureDBSeed();
  const db = loadDB();
  const u = getUserByUsername(db, username);
  if(!u) return null;
  if(u.activo === false) return null;
  if(String(u.password) !== String(password)) return null;

  return {
    userId: u.id,
    username: u.username,
    rol: u.rol,
    concesionarioId: u.concesionarioId ?? null,
    clienteId: u.clienteId ?? null,
    vendedorId: u.vendedorId ?? null
  };
}
