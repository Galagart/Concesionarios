// js/ui/charts.js
export const PRODUCTOS = ["Infinia", "N Super", "Infinia Diesel", "D500"];

export function fmt(n){
  return (Math.round(Number(n||0)*100)/100).toString();
}

export function sumObj(obj){
  return Object.values(obj||{}).reduce((a,b)=>a+Number(b||0),0);
}

export function totalsByProducto(tx){
  const m = {};
  for(const p of PRODUCTOS) m[p]=0;
  for(const t of (tx||[])){
    if(m[t.producto] != null) m[t.producto] += Number(t.litros||0);
  }
  return m;
}

export function productoColorVar(prod){
  if(prod==="Infinia") return "var(--p-infinia)";
  if(prod==="N Super") return "var(--p-nsuper)";
  if(prod==="Infinia Diesel") return "var(--p-idiesel)";
  if(prod==="D500") return "var(--p-d500)";
  return "rgba(255,255,255,.25)";
}

// Devuelve un `conic-gradient(...)` para el donut
export function donutGradient(totByProd){
  const total = sumObj(totByProd);
  if(!total) return `conic-gradient(rgba(255,255,255,.12) 0 100%)`;

  let acc = 0;
  const stops = [];

  for(const p of PRODUCTOS){
    const v = Number(totByProd[p]||0);
    if(v<=0) continue;
    const pct = (v/total)*100;
    const start = acc;
    const end = acc + pct;
    acc = end;
    stops.push(`${productoColorVar(p)} ${start.toFixed(2)}% ${end.toFixed(2)}%`);
  }

  // Si por redondeo no llega a 100
  if(acc < 100) stops.push(`rgba(255,255,255,.10) ${acc.toFixed(2)}% 100%`);

  return `conic-gradient(${stops.join(", ")})`;
}

export function legendRows(totByProd){
  const total = sumObj(totByProd);
  return PRODUCTOS.map(p=>{
    const v = Number(totByProd[p]||0);
    const pct = total ? Math.round((v/total)*100) : 0;
    return `
      <div class="prod-row">
        <div><span class="prod-dot" style="background:${productoColorVar(p)}"></span><b>${p}</b> <span class="muted">(${pct}%)</span></div>
        <div><b>${fmt(v)}</b> L</div>
      </div>
    `;
  }).join("");
}
