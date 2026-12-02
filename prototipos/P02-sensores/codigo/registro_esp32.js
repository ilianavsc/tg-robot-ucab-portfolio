// Registro del ESP32 (P02): el ESP32 es el cerebro del robot, recibe las lecturas de TODAS las piezas
// (4 × TCRT5000, HC-SR04P frontal y trasero, MPU-6050 y encoders/PWM de los motores) y guarda una muestra
// cada 2 s de simulación. Es la misma consola de datos del primer escaneo del gemelo digital (P05):
// KPIs (muestras, distancia, tiempo, velocidad), perfil del recorrido (TCRT + paredes) y datos exactos.
// Sin DOM ni three.js: se prueba en Node (vitrina.test.js).

export const MUESTRA_S = 2; // una muestra cada 2 s, como el primer escaneo de P05
export const PARED_MAX_CM = 200; // escala del carril de paredes del perfil

const r = (x, d) => {
  const k = 10 ** d;
  return Math.round(x * k) / k;
};

export function crearRegistro() {
  return {muestras: [], t: 0, dist: 0, proxima: 0};
}

export function reiniciar(reg) {
  reg.muestras = [];
  reg.t = 0;
  reg.dist = 0;
  reg.proxima = 0;
  return reg;
}

// distancia de un HC-SR04P en metros (Infinity = sin eco) → cm o null
const cm = (m) => (Number.isFinite(m) ? r(m * 100, 1) : null);
const grados = (rad) => {
  const g = ((rad * 180) / Math.PI) % 360;
  return r(g < 0 ? g + 360 : g, 1);
};

// lectura instantánea de todas las piezas en el instante t
export function muestra(reg, l, tS) {
  return {
    n: reg.muestras.length + 1,
    t_s: r(tS, 2),
    s_m: r(reg.dist, 3),
    x: r(l.x, 3),
    z: r(l.z, 3),
    tcrt: (l.sens || [0, 0, 0, 0]).slice(0, 4).map((v) => (v ? 1 : 0)),
    frente_cm: cm(l.frente),
    atras_cm: cm(l.atras),
    yaw_deg: grados(l.th || 0),
    pitch_deg: r(l.pitch || 0, 1),
    roll_deg: r(l.roll || 0, 1),
    v_ms: r(Math.abs(l.v || 0), 3),
    pwm_izq: r((l.pwmIzq || 0) * 100, 0),
    pwm_der: r((l.pwmDer || 0) * 100, 0),
  };
}

// Avanza el registro dt segundos con la lectura actual. Solo registra con el robot encendido.
// Devuelve cuántas muestras nuevas agregó.
export function tick(reg, dt, l) {
  if (!l || !l.encendido || !(dt > 0)) return 0;
  if (!reg.muestras.length) reg.muestras.push(muestra(reg, l, 0)); // punto #1 en t = 0
  reg.t += dt;
  reg.dist += Math.abs(l.v || 0) * dt;
  if (reg.proxima === 0) reg.proxima = MUESTRA_S;
  let n = 0;
  while (reg.t >= reg.proxima - 1e-9) {
    reg.muestras.push(muestra(reg, l, reg.proxima));
    reg.proxima += MUESTRA_S;
    n++;
  }
  return n;
}

export function resumen(reg) {
  const n = reg.muestras.length;
  return {
    muestras: n,
    distanciaM: r(reg.dist, 2),
    tiempoS: r(reg.t, 1),
    velMediaMs: reg.t > 0.5 ? r(reg.dist / reg.t, 2) : 0,
  };
}

// estabilidad sobre la línea: 2 = centrada (S2/S3 sin bordes) · 1 = corrigiendo · 0 = sin línea
export function estabilidadTcrt(b) {
  if (!(b[0] || b[1] || b[2] || b[3])) return 0;
  return (b[1] || b[2]) && !b[0] && !b[3] ? 2 : 1;
}

const fmt = (x, d) => Number(x).toFixed(d).replace('.', ',');

// Perfil del recorrido (SVG, viewBox 320×128): carril TCRT (altura = estabilidad) y carril de paredes
// (frontal = puntos, trasero = línea; sin eco = anillo arriba). Eje x = distancia recorrida.
export function perfilSvg(reg, col) {
  const ms = reg.muestras;
  const X0 = 30;
  const X1 = 314;
  const W = X1 - X0;
  const TA = 12;
  const TB = 40;
  const PA = 54;
  const PB = 112;
  const L = Math.max(1, reg.dist, ms.length ? ms[ms.length - 1].s_m : 0);
  const X = (s) => X0 + Math.max(0, Math.min(1, s / L)) * W;
  const Y = (c) => PB - (Math.min(c, PARED_MAX_CM) / PARED_MAX_CM) * (PB - PA);
  const colEst = [col.fallo, col.aviso, col.ok];
  const alto = [0.3, 0.62, 1];
  const out = [];
  out.push(`<rect x="${X0}" y="${TA}" width="${W}" height="${TB - TA}" fill="${col.fondo}" rx="3"/>`);
  out.push(`<rect x="${X0}" y="${PA}" width="${W}" height="${PB - PA}" fill="${col.fondo}" rx="3"/>`);
  ms.forEach((m, i) => {
    const sFin = i + 1 < ms.length ? ms[i + 1].s_m : m.s_m + L / 60;
    const e = estabilidadTcrt(m.tcrt);
    const h = (TB - TA) * alto[e];
    out.push(`<rect x="${X(m.s_m).toFixed(1)}" y="${(TB - h).toFixed(1)}" width="${Math.max(1.5, X(sFin) - X(m.s_m) - 0.6).toFixed(1)}" height="${h.toFixed(1)}" fill="${colEst[e]}"/>`);
  });
  const conA = ms.filter((m) => m.atras_cm !== null);
  if (conA.length > 1) out.push(`<polyline fill="none" stroke="${col.muted}" stroke-width="1.5" points="${conA.map((m) => `${X(m.s_m).toFixed(1)},${Y(m.atras_cm).toFixed(1)}`).join(' ')}"/>`);
  ms.forEach((m) => {
    out.push(m.frente_cm === null
      ? `<circle cx="${X(m.s_m).toFixed(1)}" cy="${PA + 3}" r="2.2" fill="none" stroke="${col.acento}" stroke-width="1"/>`
      : `<circle cx="${X(m.s_m).toFixed(1)}" cy="${Y(m.frente_cm).toFixed(1)}" r="2.4" fill="${col.acento}"/>`);
  });
  out.push(`<text x="2" y="${(TA + TB) / 2 + 3}" fill="${col.muted}" font-size="8">TCRT</text>`);
  out.push(`<text x="2" y="${PA + 6}" fill="${col.muted}" font-size="7.5">200+</text><text x="2" y="${PB}" fill="${col.muted}" font-size="7.5">0 cm</text>`);
  out.push(`<text x="2" y="${(PA + PB) / 2 + 3}" fill="${col.muted}" font-size="7.5">pared</text>`);
  out.push(`<text x="${X0}" y="${PB + 10}" fill="${col.muted}" font-size="8">0 m</text><text x="${X1}" y="${PB + 10}" fill="${col.muted}" font-size="8" text-anchor="end">${fmt(L, 2)} m</text>`);
  if (!ms.length) out.push(`<text x="${X0 + W / 2}" y="${(PA + PB) / 2 + 3}" fill="${col.muted}" font-size="9" text-anchor="middle">enciende el robot para registrar</text>`);
  return out.join('');
}
