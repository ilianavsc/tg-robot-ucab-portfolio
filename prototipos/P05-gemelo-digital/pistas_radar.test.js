/* Pruebas de P05 (Gemelo Digital) con las dos pistas de SIM1, la enseñanza real (Teach), el radar P03 y el estado del gemelo digital.
 * Lo carga simulador_movimiento.test.js (que es el que corre en CI): no se ejecuta solo.
 * Importa las pistas y la física de SIM1 tal cual (ESM), sin copiarlas. */
"use strict";
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const SIM1 = path.join(__dirname, "..", "P04-simulador-1-esp32", "codigo");
const T = require("./pistas_sim1.js");
const R = require("./radar_us.js");
const G = require("./gemelo_estado.js");

module.exports = async function (ctx) {
  const { N, PISTA, S, contar } = ctx;
  const prueba = async (nombre, f) => { await f(); contar(); console.log("  OK   " + nombre); };
  const sim1 = {
    pista: await import(pathToFileURL(path.join(SIM1, "pista.js")).href),
    model: await import(pathToFileURL(path.join(SIM1, "model.js")).href),
    sim: await import(pathToFileURL(path.join(SIM1, "sim.js")).href)
  };
  const BLE = { bleRadioM: 0.4, bleCercaM: 0.15 };
  function mundo(id, extra) {
    const p1 = sim1.pista.crearPista(id);
    const tr = T.crearTrazado(p1, id);
    const pista = T.pistaPara(id, PISTA, p1.largo);
    return { p1, tr, pista, sim: S.crear(N, pista, Object.assign({ trazado: tr, cintaCompleta: true }, BLE, extra || {})) };
  }
  function correr(sim, maxS, hasta) {
    const n = Math.round(maxS / 0.02);
    for (let i = 0; i < n; i++) { S.paso(sim, 20); if (hasta && hasta(sim)) return true; }
    return false;
  }
  function enseniar(m) {
    assert.ok(S.iniciarEnsenanza(m.sim, 1));
    let maxY = 0;
    correr(m.sim, 90, (x) => { maxY = Math.max(maxY, Math.abs(x.y)); return x.llegadaCompleta || x.nav.paradaSeguridad; });
    return maxY;
  }

  await prueba("la planta usa la física de SIM1: 0,572 m/s con PWM 1,0 (0,457 con 0,8), ruedas de 0,18 s, 0,18 m entre ruedas y sensores a 6 cm", () => {
    const { R: Rm, velRueda } = sim1.model;
    assert.ok(Math.abs(S.P.V_MAX_MS - velRueda(1, Rm.bat.nominal)) < 0.001, "V_MAX " + S.P.V_MAX_MS);
    assert.ok(Math.abs(S.P.V_MAX_MS * 0.8 - velRueda(0.8, Rm.bat.nominal)) < 0.001);
    assert.ok(Math.abs(S.P.V_MAX_MS * 0.8 - 0.457) < 0.002);
    assert.strictEqual(S.P.TAU_RUEDAS_S, Rm.tau);
    assert.strictEqual(S.P.ANCHO_EJES_M, Rm.via);
    assert.strictEqual(S.P.ADELANTE_SENSOR_M, sim1.sim.GEOM.adelante);
  });

  await prueba("las 2 pistas de SIM1 entran tal cual: A = 8,05 m, B = 9,0 m (= pista canónica) con T1–T4 y puntos de control de la especificación", () => {
    const a = mundo("A"), b = mundo("B");
    assert.ok(Math.abs(a.sim.L - 8.05) < 0.006 && Math.abs(b.sim.L - 9.0) < 0.006);
    assert.strictEqual(b.pista, PISTA, "B usa specs/pista_canonica.json sin copiarla");
    assert.deepStrictEqual(PISTA.tramos.map((t) => [t.desdeM, t.hastaM]), [[0, 3], [3, 4.5], [4.5, 7.5], [7.5, 9]]);
    assert.deepStrictEqual(PISTA.puntosDeControl.map((p) => p.posicionM), [3.0, 4.5, 7.5]);
    assert.ok(Math.abs(b.tr.L - PISTA.longitudTotalM) < 0.006);
    assert.deepStrictEqual(a.pista.tramos.length, 1);
    assert.deepStrictEqual(a.pista.puntosDeControl, []);
    assert.strictEqual(a.pista.umbrales, PISTA.umbrales, "los umbrales (sensores a ±9/±27 mm) son los de la especificación");
  });

  await prueba("T2 de la pista B es recto (heading hold posible); la pista A no tiene ningún recto de 1,5 m", () => {
    const a = mundo("A"), b = mundo("B");
    assert.ok(b.tr.rectoEn(3.0, 4.5), "T2 recto");
    assert.ok(!b.tr.rectoEn(0, 3.0) && !b.tr.rectoEn(4.5, 7.5) && !b.tr.rectoEn(7.5, 9.0), "T1, T3 y T4 tienen curvas");
    assert.ok(b.tr.rectaMasLarga(10).largoM >= 3.4);
    assert.ok(a.tr.rectaMasLarga(10).largoM < 1.5, "recta de A " + a.tr.rectaMasLarga(10).largoM);
  });

  await prueba("Teach: la pasada de enseñanza recorre las 2 pistas curvas con la cinta completa, sin pérdidas y a 0,38–0,46 m/s de media", () => {
    for (const id of ["A", "B"]) {
      const m = mundo(id);
      const t0 = m.sim.t, maxY = enseniar(m);
      assert.ok(m.sim.llegadaCompleta && !m.sim.nav.paradaSeguridad, id + " llega");
      assert.ok(m.sim.rutaEnsenada && m.sim.rutaEnsenada.pista === id, id + " ruta guardada");
      assert.ok(maxY < 0.06, id + " desvío máximo " + maxY);
      const vMedia = m.sim.L * 0.97 / (m.sim.t - t0);
      assert.ok(vMedia > 0.36 && vMedia < 0.46, id + " velocidad media " + vMedia);
    }
  });

  await prueba("Repeat en la pista B: tras enseñar y retirar T2 el robot cruza el hueco con HEADING_HOLD y la baliza valida la llegada", () => {
    const m = mundo("B"); enseniar(m);
    S.setCinta(m.sim, 3.0, 4.5, false);
    S.nuevoViaje(m.sim, 1);
    assert.deepStrictEqual(m.sim.tramosEnsenados.map((t) => [t.desdeM, t.hastaM]), [[3, 4.5]]);
    assert.ok(Math.abs(m.sim.tramosEnsenados[0].rumbo) > 170, "rumbo enseñado ≈ ±180° (tras la horquilla): " + m.sim.tramosEnsenados[0].rumbo);
    const estados = []; let ult = -1, maxPerd = 0;
    correr(m.sim, 90, (x) => { if (x.nav.estado !== ult) { ult = x.nav.estado; estados.push(N.NOMBRE_ESTADO[ult]); } maxPerd = Math.max(maxPerd, x.nav.perdidaMs); return x.llegadaCompleta || x.nav.paradaSeguridad; });
    assert.deepStrictEqual(estados, ["FOLLOW_LINE", "LINE_LOST_CHECK", "HEADING_HOLD", "REACQUIRE_LINE", "FOLLOW_LINE", "WAIT_BEACON"]);
    assert.ok(m.sim.llegadaCompleta && !m.sim.nav.paradaSeguridad);
    assert.ok(m.sim.maxErrHold < 3, "error de rumbo en el hueco " + m.sim.maxErrHold);
    assert.ok(maxPerd <= 3900, "el hueco de 1,5 m se cruza con margen bajo el límite de 4 s: " + maxPerd + " ms");
  });

  await prueba("sin pasada de enseñanza un hueco no se puede enseñar: timeout_sin_linea (límite de 4 s intacto)", () => {
    const m = mundo("B");
    S.setCinta(m.sim, 3.0, 4.5, false);
    assert.deepStrictEqual(S.huecosDeCinta(m.sim), [{ desdeM: 3.0, hastaM: 4.5 }]);
    S.nuevoViaje(m.sim, 1);
    assert.strictEqual(m.sim.tramosEnsenados.length, 0);
    correr(m.sim, 60, (x) => x.nav.paradaSeguridad || x.llegadaCompleta);
    assert.ok(m.sim.nav.paradaSeguridad && m.sim.motivoParada === "timeout_sin_linea", String(m.sim.motivoParada));
  });

  await prueba("un hueco en una curva no es enseñable (el giroscopio sostiene un rumbo, no una curva); en la pista A tampoco", () => {
    const b = mundo("B"); enseniar(b);
    S.setCinta(b.sim, 1.6, 2.2, false); S.nuevoViaje(b.sim, 1);
    assert.strictEqual(b.sim.tramosEnsenados.length, 0);
    assert.ok(/curvo/.test(b.sim.huecosRechazados[0].motivo));
    const a = mundo("A"); enseniar(a);
    S.setCinta(a.sim, 3.0, 4.5, false); S.nuevoViaje(a.sim, 1);
    assert.strictEqual(a.sim.tramosEnsenados.length, 0);
    assert.strictEqual(a.sim.huecosRechazados.length, 1);
  });

  await prueba("radar: el cono de ±15° detecta la ficha por ángulo y la distancia es al borde de la ficha", () => {
    const o = { x: 0, y: 0, angulo: 0 };
    assert.strictEqual(R.C.CONO_GRADOS, 15);
    const d = R.medirCono(o, [{ x: 1, y: 0, r: 0.05 }]);
    assert.ok(Math.abs(d - 95) < 0.6, "distancia " + d);
    assert.ok(R.medirCono(o, [{ x: 1, y: 0.2, r: 0.05 }]) !== null, "11,3° dentro del cono");
    assert.strictEqual(R.medirCono(o, [{ x: 1, y: 0.4, r: 0.05 }]), null, "21,8° fuera del cono");
    assert.strictEqual(R.medirCono(o, [{ x: -1, y: 0, r: 0.05 }]), null, "detrás no lo ve el sensor frontal");
    assert.ok(R.medirCono({ x: 0, y: 0, angulo: 180 }, [{ x: -1, y: 0, r: 0.05 }]) !== null, "el trasero sí");
    assert.strictEqual(R.zona(19), "critica"); assert.strictEqual(R.zona(20), "precaucion"); assert.strictEqual(R.zona(50), "libre");
  });

  await prueba("frenado progresivo con la ficha delante: la lectura baja sin saltos, la velocidad cae con rampa, para a < 20 cm y la simulación NO se pausa", () => {
    const m = mundo("B"); enseniar(m);
    S.setCinta(m.sim, 3.0, 4.5, false); S.nuevoViaje(m.sim, 1);
    correr(m.sim, 60, (x) => x.s > 4.7);
    const po = m.tr.puntoEn(m.sim.s + 0.75); /* ficha sobre la cinta, en la recta de T3 */
    S.colocarObstaculo(m.sim, po.x, po.y);
    const t0 = m.sim.t; let vPrev = m.sim.vLineal, fPrev = S.frenteActualCm(m.sim), maxSalto = 0, maxDv = 0, intermedias = 0, vioPrec = false, parada = false;
    correr(m.sim, 15, (x) => {
      const v = x.vLineal, f = S.frenteActualCm(x);
      maxSalto = Math.max(maxSalto, Math.abs(f - fPrev)); maxDv = Math.max(maxDv, Math.abs(v - vPrev));
      if (v > 0.03 && v < 0.4) intermedias++;
      if (f >= 20 && f < 50) vioPrec = true;
      vPrev = v; fPrev = f;
      if (x.ultimaSalida && x.ultimaSalida.frenadoCritico && Math.abs(v) < 0.005) parada = true;
      return parada;
    });
    assert.ok(parada, "se detiene por completo");
    assert.ok(vioPrec && maxSalto < 2, "lectura continua, salto máx. " + maxSalto + " cm");
    assert.ok(maxDv < 0.03, "sin saltos de velocidad por tick (< 1,5 m/s², la parada crítica es inmediata pero las ruedas tardan 0,18 s): " + maxDv + " m/s");
    assert.ok(intermedias >= 15, "velocidades intermedias " + intermedias);
    assert.ok(m.sim.t > t0 + 1, "el tiempo de simulación sigue corriendo");
    assert.ok(S.frenteActualCm(m.sim) < 20 && S.zonaFrente(m.sim, S.frenteActualCm(m.sim)) === "critica");
    const e = G.estadoGemelo(m.sim, S);
    assert.strictEqual(e.alerta, "obstaculo");
    S.quitarObstaculo(m.sim);
    const s0 = m.sim.s; correr(m.sim, 2);
    assert.ok(m.sim.s > s0 + 0.25, "reanuda al despejar");
    assert.ok(m.sim.limitadorActivo !== undefined);
  });

  await prueba("el sensor trasero detecta la ficha que queda atrás (±15°) y lo avisa", () => {
    const m = mundo("B"); correr(m.sim, 4);
    const p = S.poseMundo(m.sim), a = p.angulo * Math.PI / 180;
    S.colocarObstaculo(m.sim, p.x - Math.cos(a) * 0.35, p.y - Math.sin(a) * 0.35);
    const atras = S.atrasActualCm(m.sim);
    assert.ok(atras < 60 && atras > 5, "atrás " + atras);
    assert.strictEqual(S.frenteActualCm(m.sim), 0, "delante no hay eco");
  });

  await prueba("estado del gemelo digital: pista, x, y, angulo (0 = +x, antihorario), velocidad_ms, frente_cm, atras_cm, alerta y s_m", () => {
    const m = mundo("B"); S.iniciarEnsenanza(m.sim, 1);
    let e = G.estadoGemelo(m.sim, S);
    assert.deepStrictEqual(Object.keys(e).sort(), ["alerta", "angulo", "atras_cm", "frente_cm", "pista", "s_m", "velocidad_ms", "x", "y"]);
    assert.deepStrictEqual(G.validar(e), []);
    assert.strictEqual(e.pista, "B"); assert.ok(Math.abs(e.angulo) < 1, "sale mirando a +x: " + e.angulo);
    const p0 = m.tr.puntoEn(0); assert.ok(Math.abs(e.x - p0.x) < 0.01 && Math.abs(e.y - p0.y) < 0.01);
    correr(m.sim, 8);
    e = G.estadoGemelo(m.sim, S);
    assert.ok(Math.abs(Math.abs(e.angulo) - 180) < 12, "tras la horquilla mira a −x: " + e.angulo);
    assert.ok(e.s_m > 2.5 && e.velocidad_ms > 0.3 && e.s_m / m.sim.L > 0 && e.s_m / m.sim.L < 1);
    assert.deepStrictEqual(G.validar(Object.assign({}, e, { alerta: "fuego" })), ["alerta inválida"]);
    const c = G.aContratoApp(e, m.sim, S);
    for (const k of ["estado", "linea_mm", "v_izq", "v_der", "parada", "t"]) assert.ok(k in c.estado, k);
    for (const k of ["frente_cm", "atras_cm", "frente_ok", "atras_ok", "t"]) assert.ok(k in c.ultrasonido, k);
    assert.ok(Math.abs(c.mapa.fraccion - e.s_m / m.sim.L) < 1e-3 && c.mapa.largo_m === m.sim.L);
    assert.strictEqual(c.estado.parada, "ninguna");
  });

  await prueba("viaje de vuelta: el ángulo del gemelo sale a 180° y se enseña aparte", () => {
    const m = mundo("B"); S.nuevoViaje(m.sim, -1);
    const e = G.estadoGemelo(m.sim, S);
    assert.ok(Math.abs(Math.abs(e.angulo) - 180) < 1 || Math.abs(e.angulo) < 1, "angulo " + e.angulo);
    assert.ok(Math.abs(e.s_m - m.sim.L) < 0.01);
  });

  await prueba("velocímetro SVG calibrado de 0,00 a 0,46 m/s", () => {
    assert.strictEqual(R.C.VEL_MAX_VELO, 0.46);
    const cero = R.velocimetro(0), maxi = R.velocimetro(0.46), medio = R.velocimetro(0.23), pasado = R.velocimetro(0.9);
    assert.strictEqual(cero.agujaGrados, -90); assert.strictEqual(cero.dashoffset, 94.25); assert.strictEqual(cero.color, "rojo");
    assert.strictEqual(maxi.agujaGrados, 90); assert.strictEqual(maxi.dashoffset, 0);
    assert.strictEqual(medio.agujaGrados, 0); assert.strictEqual(pasado.agujaGrados, 90);
    assert.ok(S.P.V_MAX_MS * 0.8 <= R.C.VEL_MAX_VELO + 0.005, "la velocidad máxima en recta (0,457) cabe en la escala");
  });

  await prueba("limitador de rampa (D4-A): 0,55 m/s² al frenar y paradas críticas inmediatas; el núcleo no cambia", () => {
    assert.strictEqual(R.C.RAMPA_DECEL_MS2, 0.55); assert.strictEqual(S.P.RAMPA_DECEL_MS2, 0.55);
    const v = R.rampa(0.8, 0.4, 0.1, 0.572, 0.55, 0.9);
    assert.ok(Math.abs(v - (0.8 - 0.55 / 0.572 * 0.1)) < 1e-9, "baja " + (0.8 - v));
    assert.strictEqual(R.rampa(0.4, 0.8, 10, 0.572), 0.8);
    assert.strictEqual(N.CFG.UMBRAL_PARADA_CM, 20); assert.strictEqual(N.CFG.UMBRAL_AVISO_CM, 50);
  });

  await prueba("la página: ranura de alertas de altura fija (sin display:none), selector de las 2 pistas y SIN obstáculo simulado (escaneo administrado en pista despejada)", () => {
    const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
    const css = html.slice(0, html.indexOf("</style>"));
    assert.ok(/\.alerta-slot\s*\{[^}]*\bheight:\s*62px/.test(css) && /\.alerta\s*\{[^}]*\bheight:\s*46px/.test(css), "la ranura y la alerta tienen altura fija (delta = 0 px)");
    assert.ok(!/\.alerta[^{}]*\{[^}]*display:\s*none/.test(css) && !/id="alerta"[^>]*hidden/.test(html), "la alerta no se oculta con display:none ni hidden");
    assert.ok(/data-pista="A"/.test(html) && /data-pista="B"/.test(html));
    for (const id of ["lienzo-pista", "velocimetro", "velo-arco", "velo-aguja", "alerta"]) assert.ok(html.includes('id="' + id + '"'), "falta #" + id);
    assert.ok(!html.includes('id="base-obstaculo"') && !/obs-base|obs-ficha|modo-colocar/.test(html), "no queda el control de obstáculo");
    assert.ok(!/colocarObstaculo|forzarFrente|inyectarObstaculo|pointerdown/.test(html), "ningún atajo inyecta obstáculos en P05");
    assert.ok(!html.includes('id="btn-sim-obstaculo"') && !html.includes('id="btn-modo-op-real"'), "sin botones de simular objeto ni operación con obstáculos");
    assert.ok(html.includes("../P04-simulador-1-esp32/codigo/pista.js"), "usa las pistas de SIM1 sin copiarlas");
  });

  await prueba("los archivos nuevos no reimplementan la máquina de estados ni mencionan 'IA'", () => {
    for (const f of ["pistas_sim1.js", "radar_us.js", "gemelo_estado.js", "simulador_movimiento.js", "aprendizaje_gemelo.js", "calibracion_mvp.js", "index.html"]) {
      const src = fs.readFileSync(path.join(__dirname, f), "utf8");
      assert.ok(!/nav\.estado\s*=[^=]/.test(src), f + " asigna nav.estado");
      assert.ok(!/case\s+(ESTADO|nucleo\.ESTADO)\./.test(src), f + " reimplementa el switch");
      assert.ok(!new RegExp(["\\bI", "A\\b|inteligencia ", "artificial"].join(""), "i").test(src), f + " menciona IA");
    }
  });

  /* ---- Etapa 2: Máquina de 14 estados de aprendizaje + Gemelo V1 + Registro RMS ---- */
  const A = require("./aprendizaje_gemelo.js");

  await prueba("Etapa 2: máquina de 14 estados completa INITIAL → SLOW_READING → NORMAL_READING → TWIN_CREATING → TWIN_V1_READY → ADJUSTING (×3) → EVALUATION_PENDING → PHASE1_READY", () => {
    assert.strictEqual(A.ESTADOS.length, 14);
    const m = mundo("B");
    const ap = A.crear({ pistaId: "B", metaViajes: 3 });
    assert.strictEqual(ap.estado, "INITIAL");

    /* 1) Lectura lenta (0,16 m/s) */
    S.iniciarEnsenanza(m.sim, 1); m.sim.velObjetivoMs = A.C.VEL_LENTA_MS;
    A.iniciarViaje(ap, "SLOW_READING", "B", m.sim.L, m.sim.cinta.length);
    assert.strictEqual(ap.estado, "SLOW_READING");
    for (let i = 0; i < 4000 && !m.sim.llegadaCompleta; i++) { S.paso(m.sim, 20); A.muestrearTick(ap, m.sim, 20); }
    assert.ok(m.sim.llegadaCompleta, "lectura lenta llegó");
    const regLenta = A.finalizarViaje(ap, m.sim, true, "none");
    assert.strictEqual(regLenta.valid, true);
    assert.ok(regLenta.actual_speed_ms >= 0.12 && regLenta.actual_speed_ms <= 0.22, "vel lenta " + regLenta.actual_speed_ms);
    assert.strictEqual(ap.estado, "NORMAL_READING");

    /* 2) Pasada normal (0,41 m/s) -> TWIN_CREATING automático -> TWIN_V1_READY */
    S.nuevoViaje(m.sim, 1); m.sim.velObjetivoMs = A.C.VEL_NORMAL_MS;
    A.iniciarViaje(ap, "NORMAL_READING", "B", m.sim.L, m.sim.cinta.length);
    for (let i = 0; i < 2000 && !m.sim.llegadaCompleta; i++) { S.paso(m.sim, 20); A.muestrearTick(ap, m.sim, 20); }
    const regNorm = A.finalizarViaje(ap, m.sim, true, "none");
    assert.strictEqual(regNorm.valid, true);
    assert.ok(regNorm.actual_speed_ms >= 0.35 && regNorm.actual_speed_ms <= 0.46, "vel normal " + regNorm.actual_speed_ms);
    assert.strictEqual(ap.estado, "TWIN_CREATING");
    assert.strictEqual(A.completarNacimientoGemelo(ap), true);
    assert.strictEqual(ap.estado, "TWIN_V1_READY");

    /* 3) 3 viajes de ajuste -> EVALUATION_PENDING -> PHASE1_READY */
    for (let k = 0; k < 3; k++) {
      S.nuevoViaje(m.sim, 1); m.sim.velObjetivoMs = A.C.VEL_NORMAL_MS;
      A.iniciarViaje(ap, "ADJUSTING", "B", m.sim.L, m.sim.cinta.length);
      for (let i = 0; i < 2000 && !m.sim.llegadaCompleta; i++) { S.paso(m.sim, 20); A.muestrearTick(ap, m.sim, 20); }
      const r = A.finalizarViaje(ap, m.sim, true, "none");
      assert.strictEqual(r.valid, true);
    }
    assert.strictEqual(ap.viajesAjusteValidos, 3);
    assert.strictEqual(ap.estado, "EVALUATION_PENDING");
    const ev = A.evaluarGemelo(ap);
    assert.strictEqual(ev.aprobado, true, "evaluación: " + ev.motivo);
    assert.strictEqual(ap.estado, "PHASE1_READY");
    assert.strictEqual(ap.madurez, "Validado Fase 1");
  });

  await prueba("Etapa 2: registro estructurado por viaje incluye las 13 llaves exactas", () => {
    const m = mundo("B");
    const ap = A.crear({ pistaId: "B" });
    S.iniciarEnsenanza(m.sim, 1); m.sim.velObjetivoMs = A.C.VEL_LENTA_MS;
    A.iniciarViaje(ap, "SLOW_READING", "B", m.sim.L, m.sim.cinta.length);
    for (let i = 0; i < 4000 && !m.sim.llegadaCompleta; i++) { S.paso(m.sim, 20); A.muestrearTick(ap, m.sim, 20); }
    const reg = A.finalizarViaje(ap, m.sim, true, "none");
    assert.deepStrictEqual(Object.keys(reg).sort(), [
      "actual_speed_ms", "coverage_pct", "duration_s", "heading_error_rms_deg",
      "lateral_error_rms_mm", "length_m", "stop_reason", "target_speed_ms",
      "track_id", "trip_id", "trip_type", "valid", "wheel_tau_s"
    ]);
  });

  await prueba("Etapa 2: interrupción con Freno Remoto o pasada incompleta pasa a FAULT y NO cuenta", () => {
    const m = mundo("B");
    const ap = A.crear({ pistaId: "B" });
    S.iniciarEnsenanza(m.sim, 1); m.sim.velObjetivoMs = A.C.VEL_LENTA_MS;
    A.iniciarViaje(ap, "SLOW_READING", "B", m.sim.L, m.sim.cinta.length);
    for (let i = 0; i < 40; i++) { S.paso(m.sim, 20); A.muestrearTick(ap, m.sim, 20); }
    S.frenoRemoto(m.sim);
    const reg = A.finalizarViaje(ap, m.sim, false, "freno_remoto");
    assert.strictEqual(reg.valid, false);
    assert.strictEqual(reg.stop_reason, "freno_remoto");
    assert.strictEqual(ap.estado, "FAULT");
    assert.strictEqual(ap.capturaLentaOk, false);
    assert.strictEqual(ap.geometriaRef, null);
    assert.strictEqual(A.recuperarFallo(ap), "INITIAL");
  });

  await prueba("Etapa 2: regla de ingeniería — referencia geométrica congelada tras lectura lenta", () => {
    const m = mundo("B");
    const ap = A.crear({ pistaId: "B" });
    S.iniciarEnsenanza(m.sim, 1); m.sim.velObjetivoMs = A.C.VEL_LENTA_MS;
    A.iniciarViaje(ap, "SLOW_READING", "B", m.sim.L, m.sim.cinta.length);
    for (let i = 0; i < 4000 && !m.sim.llegadaCompleta; i++) { S.paso(m.sim, 20); A.muestrearTick(ap, m.sim, 20); }
    A.finalizarViaje(ap, m.sim, true, "none");
    const refOriginal = ap.geometriaRef;
    assert.ok(refOriginal && Object.isFrozen(refOriginal) && Object.isFrozen(refOriginal.celdas));
    /* Pasada normal + ajuste NO cambian la referencia geométrica */
    S.nuevoViaje(m.sim, 1); m.sim.velObjetivoMs = A.C.VEL_NORMAL_MS;
    A.iniciarViaje(ap, "NORMAL_READING", "B", m.sim.L, m.sim.cinta.length);
    for (let i = 0; i < 2000 && !m.sim.llegadaCompleta; i++) { S.paso(m.sim, 20); A.muestrearTick(ap, m.sim, 20); }
    A.finalizarViaje(ap, m.sim, true, "none");
    A.completarNacimientoGemelo(ap);
    assert.strictEqual(ap.geometriaRef, refOriginal);
  });

  await prueba("Etapa 2: calidad > contador — viajes con RMS alto pasan a ADJUSTMENT_REQUIRED y selector 5 viajes exige 5", () => {
    const ap = A.crear({ pistaId: "B", metaViajes: 3 });
    ap.capturaLentaOk = true; ap.capturaNormalOk = true;
    ap.geometriaRef = Object.freeze({ track_id: "B", length_m: 9.0, celdas: Object.freeze([]) });
    ap.estado = "EVALUATION_PENDING";
    ap.viajesAjusteValidos = 3;
    for (let i = 1; i <= 3; i++) {
      ap.viajes.push({
        trip_id: i, trip_type: "ADJUSTING", track_id: "B", target_speed_ms: 0.41, actual_speed_ms: 0.41,
        duration_s: 22, length_m: 9.0, coverage_pct: 100, lateral_error_rms_mm: 24.5, heading_error_rms_deg: 2.1,
        wheel_tau_s: 0.18, valid: true, stop_reason: "none"
      });
    }
    const ev = A.evaluarGemelo(ap);
    assert.strictEqual(ev.aprobado, false);
    assert.strictEqual(ap.estado, "ADJUSTMENT_REQUIRED");
    /* Selector 5 viajes (SIL) exige 5 */
    A.setMetaViajes(ap, 5);
    assert.strictEqual(ap.metaViajes, 5);
    assert.strictEqual(A.evaluarGemelo(ap).aprobado, false);
  });

  /* ---- Etapa 3: Balizas BLE Torres de Control (B1/B2) y prueba sin cinta Pista B T2 ---- */
  await prueba("Etapa 3: flujo Fase 1 en Pista B — PHASE1_READY → BEACONS_STARTING → BEACONS_ACTIVE (sin validar aún) → NO_TAPE_TEST (T2 sin cinta) → PHASE1_VALIDATED", () => {
    const m = mundo("B");
    const ap = A.crear({ pistaId: "B", metaViajes: 3, permiteSinCinta: true });
    /* Captura lenta + normal + 3 ajustes + evaluación -> PHASE1_READY */
    S.iniciarEnsenanza(m.sim, 1); m.sim.velObjetivoMs = A.C.VEL_LENTA_MS;
    A.iniciarViaje(ap, "SLOW_READING", "B", m.sim.L, m.sim.cinta.length);
    for (let i = 0; i < 4000 && !m.sim.llegadaCompleta; i++) { S.paso(m.sim, 20); A.muestrearTick(ap, m.sim, 20); }
    A.finalizarViaje(ap, m.sim, true, "none");
    S.nuevoViaje(m.sim, 1); m.sim.velObjetivoMs = A.C.VEL_NORMAL_MS;
    A.iniciarViaje(ap, "NORMAL_READING", "B", m.sim.L, m.sim.cinta.length);
    for (let i = 0; i < 2000 && !m.sim.llegadaCompleta; i++) { S.paso(m.sim, 20); A.muestrearTick(ap, m.sim, 20); }
    A.finalizarViaje(ap, m.sim, true, "none");
    A.completarNacimientoGemelo(ap);
    for (let k = 0; k < 3; k++) {
      S.nuevoViaje(m.sim, 1); m.sim.velObjetivoMs = A.C.VEL_NORMAL_MS;
      A.iniciarViaje(ap, "ADJUSTING", "B", m.sim.L, m.sim.cinta.length);
      for (let i = 0; i < 2000 && !m.sim.llegadaCompleta; i++) { S.paso(m.sim, 20); A.muestrearTick(ap, m.sim, 20); }
      A.finalizarViaje(ap, m.sim, true, "none");
    }
    assert.strictEqual(A.evaluarGemelo(ap).aprobado, true);
    assert.strictEqual(ap.estado, "PHASE1_READY");

    /* Encender balizas: pasa por BEACONS_STARTING -> BEACONS_ACTIVE pero NO marca PHASE1_VALIDATED */
    assert.strictEqual(A.activarFase1(ap), true);
    assert.strictEqual(ap.estado, "BEACONS_STARTING");
    assert.strictEqual(ap.balizasActivas, false);
    assert.strictEqual(A.completarInicioBalizas(ap), true);
    assert.strictEqual(ap.estado, "BEACONS_ACTIVE");
    assert.strictEqual(ap.balizasActivas, true);
    assert.strictEqual(ap.pruebaSinCintaOk, false);
    assert.strictEqual(ap.mqttTorres.activo, true);
    assert.strictEqual(ap.mqttTorres.descargas, 5);

    /* Retirar cinta en T2 y ejecutar NO_TAPE_TEST */
    const t2 = m.pista.tramos.find((t) => t.id === "T2");
    S.setCinta(m.sim, t2.desdeM, t2.hastaM, false);
    S.ensenar(m.sim);
    S.nuevoViaje(m.sim, 1); m.sim.velObjetivoMs = null;
    assert.ok(A.iniciarPruebaSinCinta(ap, "B", m.sim.L, m.sim.cinta.length));
    assert.strictEqual(ap.estado, "NO_TAPE_TEST");
    let entroHold = false;
    for (let i = 0; i < 2000 && !m.sim.llegadaCompleta; i++) {
      S.paso(m.sim, 20);
      A.muestrearTick(ap, m.sim, 20);
      if (m.sim.nav.estado === N.ESTADO.HEADING_HOLD) entroHold = true;
    }
    assert.ok(entroHold, "cruzó T2 sin cinta en HEADING_HOLD");
    assert.ok(m.sim.llegadaCompleta, "llegó validado por BLE RSSI");
    const reg = A.finalizarViaje(ap, m.sim, true, "none");
    assert.strictEqual(reg.valid, true);
    assert.strictEqual(reg.trip_type, "NO_TAPE_TEST");
    assert.strictEqual(ap.estado, "PHASE1_VALIDATED");
    assert.strictEqual(ap.pruebaSinCintaOk, true);
    assert.strictEqual(ap.mqttTorres.descargas, 6);
  });

  await prueba("Etapa 3: 5 estados visuales de balizas B1/B2 (apagada, encendiendo, anunciando, detectada, rssi_valido)", () => {
    const ap = A.crear({ pistaId: "B", permiteSinCinta: true });
    assert.strictEqual(A.estadoBaliza(ap, "B2", { baliza: "B2", rssi: -55 }, -75, -60), "apagada");
    ap.estado = "PHASE1_READY";
    A.activarFase1(ap);
    assert.strictEqual(A.estadoBaliza(ap, "B2", { baliza: "B2", rssi: -55 }, -75, -60), "encendiendo");
    A.completarInicioBalizas(ap);
    assert.strictEqual(A.estadoBaliza(ap, "B2", { baliza: "B1", rssi: -90 }, -75, -60), "anunciando");
    assert.strictEqual(A.estadoBaliza(ap, "B2", { baliza: "B2", rssi: -68 }, -75, -60), "detectada");
    assert.strictEqual(A.estadoBaliza(ap, "B2", { baliza: "B2", rssi: -58 }, -75, -60), "rssi_valido");
  });

  await prueba("Etapa 3: Pista A permite encender balizas B1/B2 pero bloquea NO_TAPE_TEST por geometría curva", () => {
    const ap = A.crear({ pistaId: "A", permiteSinCinta: false });
    ap.estado = "PHASE1_READY";
    assert.strictEqual(A.activarFase1(ap), true);
    assert.strictEqual(A.completarInicioBalizas(ap), true);
    assert.strictEqual(ap.estado, "BEACONS_ACTIVE");
    assert.strictEqual(A.iniciarPruebaSinCinta(ap, "A", 8.05, 161), null);
    const btn = A.etiquetaBoton(ap, false, false);
    assert.strictEqual(btn.disabled, true);
    assert.ok(btn.texto.includes("Pista A"));
  });

  await prueba("Etapa 3: Freno Remoto durante NO_TAPE_TEST pasa a FAULT (nunca PHASE1_VALIDATED) y recupera a BEACONS_ACTIVE", () => {
    const m = mundo("B");
    const ap = A.crear({ pistaId: "B", permiteSinCinta: true });
    ap.capturaLentaOk = true; ap.capturaNormalOk = true; ap.balizasActivas = true;
    ap.estado = "BEACONS_ACTIVE";
    S.nuevoViaje(m.sim, 1);
    assert.ok(A.iniciarPruebaSinCinta(ap, "B", m.sim.L, m.sim.cinta.length));
    for (let i = 0; i < 30; i++) { S.paso(m.sim, 20); A.muestrearTick(ap, m.sim, 20); }
    S.frenoRemoto(m.sim);
    const reg = A.finalizarViaje(ap, m.sim, false, "freno_remoto");
    assert.strictEqual(reg.valid, false);
    assert.strictEqual(ap.estado, "FAULT");
    assert.strictEqual(ap.pruebaSinCintaOk, false);
    assert.strictEqual(A.recuperarFallo(ap), "BEACONS_ACTIVE");
  });

  await prueba("Etapa 3: terminología BLE estricta (sin 'emparejada' ni 'conectada') y respaldo MQTT HiveMQ → EMQX → Mosquitto", () => {
    for (const f of ["aprendizaje_gemelo.js", "index.html"]) {
      const src = fs.readFileSync(path.join(__dirname, f), "utf8");
      assert.ok(!/\bemparejad[ao]s?\b/i.test(src), f + " menciona emparejada");
      assert.ok(!/\bconectad[ao]s?\b/i.test(src), f + " menciona conectada");
    }
    const mod = fs.readFileSync(path.join(__dirname, "aprendizaje_gemelo.js"), "utf8");
    assert.ok(mod.includes("HiveMQ") && mod.includes("EMQX") && mod.includes("Mosquitto"), "falta cadena MQTT de respaldo en el módulo");
  });

  await prueba("Etapa 2 (2da vuelta): puntos de control equitativos dividiendo la longitud total entre 3 (Pista B y Pista A)", () => {
    const mB = mundo("B");
    const apB = A.crear({ pistaId: "B" });
    A.iniciarViaje(apB, "NORMAL_READING", "B", mB.sim.L, mB.sim.cinta.length);
    assert.strictEqual(apB.puntosControl.length, 3);
    assert.deepStrictEqual(
      apB.puntosControl.map((p) => p.posicionM),
      [3.0, 6.0, 9.0],
      "Pista B (9,0 m) debe fijar PC1=3,0 m, PC2=6,0 m, PC3=9,0 m"
    );
    assert.deepStrictEqual(
      apB.puntosControl.map((p) => p.tramoM),
      [3.0, 3.0, 3.0],
      "Cada tramo entre puntos de control en Pista B debe medir exactamente L/3 = 3,0 m"
    );

    const mA = mundo("A");
    const apA = A.crear({ pistaId: "A", permiteSinCinta: false });
    A.iniciarViaje(apA, "NORMAL_READING", "A", mA.sim.L, mA.sim.cinta.length);
    assert.strictEqual(apA.puntosControl.length, 3);
    const tercioA = mA.sim.L / 3;
    assert.ok(Math.abs(apA.puntosControl[0].posicionM - tercioA) <= 0.01);
    assert.ok(Math.abs(apA.puntosControl[1].posicionM - 2 * tercioA) <= 0.01);
    assert.ok(Math.abs(apA.puntosControl[2].posicionM - mA.sim.L) <= 0.01);
    for (const pc of apA.puntosControl) {
      assert.ok(Math.abs(pc.tramoM - tercioA) <= 0.01, "tramo equitativo en Pista A: " + pc.tramoM);
    }
  });

  await prueba("Fase 2: inicio apagado y ⏹ Detener preserva progreso de calibración/viaje sin interferir con Freno Remoto", () => {
    const m = mundo("B");
    const ap = A.crear({ pistaId: "B", permiteSinCinta: true });
    assert.strictEqual(ap.encendido, false, "P05 inicia apagado (encendido=false)");

    // Iniciar lectura lenta y avanzar parte del recorrido
    S.iniciarEnsenanza(m.sim, 1);
    A.iniciarViaje(ap, "SLOW_READING", "B", m.sim.L, m.sim.cinta.length);
    A.encender(ap);
    assert.strictEqual(ap.encendido, true);
    for (let i = 0; i < 40; i++) { S.paso(m.sim, 20); A.muestrearTick(ap, m.sim, 20); }
    const sAntes = m.sim.s;
    const muestrasAntes = ap.viajeActivo.nMuestras;
    assert.ok(sAntes > 0.15 && muestrasAntes === 40);

    // Detener preserva progreso, estado y viajeActivo (NO dispara FAULT ni Freno Remoto)
    A.detener(ap);
    assert.strictEqual(ap.encendido, false);
    assert.strictEqual(ap.estado, "SLOW_READING", "Detener no cambia a FAULT");
    assert.ok(ap.viajeActivo !== null, "Detener preserva el viaje activo");
    assert.strictEqual(m.sim.frenoRemoto, false, "Detener no activa Freno Remoto");
    assert.strictEqual(m.sim.s, sAntes);

    // Reanudar con Encender continúa desde el mismo punto
    A.encender(ap);
    assert.strictEqual(ap.encendido, true);
    for (let i = 0; i < 20; i++) { S.paso(m.sim, 20); A.muestrearTick(ap, m.sim, 20); }
    assert.ok(m.sim.s > sAntes, "al reanudar avanza desde el progreso preservado");
    assert.strictEqual(ap.viajeActivo.nMuestras, muestrasAntes + 20);

    // Freno Remoto sigue separado y sí aborta a FAULT
    S.frenoRemoto(m.sim);
    const reg = A.finalizarViaje(ap, m.sim, false, "freno_remoto");
    assert.strictEqual(reg.valid, false);
    assert.strictEqual(ap.estado, "FAULT");

    // Verificar control maestro en index.html
    const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
    assert.ok(/id="btn-encender"[^>]*aria-pressed="false"/.test(html), "P05 trae #btn-encender con aria-pressed=false");
    assert.ok(html.includes("⚡ Encender") && html.includes("⏹ Detener"));
    assert.ok(/id="btn-freno"/.test(html) && html.includes("Freno Remoto"), "Freno Remoto permanece separado");
  });

  /* ---- Capa 3 Operacional: Máquina de Rutas + Pedidos + MPU-6050 + Tiempos 1x/2x/4x ---- */
  const C3 = require("./capa3_operacional.js");

  await prueba("Capa 3A (Ruta Cerrada): sin parada opera en bucle sin pedidos, fallo no suma uso y al 3.er uso habilita reescaneo", () => {
    const op = C3.crear({ tipoRuta: "cerrada", largoM: 9.0 });
    assert.strictEqual(C3.iniciarEscaneo(op).ok, true);
    assert.strictEqual(op.estadoRuta, "ESCANEO_IDA");
    assert.strictEqual(C3.completarPasadaIda(op).estadoRuta, "OPERACION_BUCLE");
    assert.strictEqual(C3.puedeSolicitarPedido(op), false, "sin parada no acepta pedidos");
    assert.strictEqual(C3.solicitarPedido(op, { destino: "Lab 1" }).ok, false);

    // 2 usos exitosos + 1 uso fallido (no debe incrementar)
    assert.strictEqual(C3.registrarUsoCompletado(op, true).usosCompletados, 1);
    assert.strictEqual(C3.registrarUsoCompletado(op, true).usosCompletados, 2);
    assert.strictEqual(C3.registrarUsoCompletado(op, false).usosCompletados, 2, "fallo en uso 3 no incrementa");
    assert.strictEqual(C3.puedeReescanearParada(op), false);

    // 3.er uso completado desbloquea reescaneo con parada
    assert.strictEqual(C3.registrarUsoCompletado(op, true).usosCompletados, 3);
    assert.strictEqual(C3.puedeReescanearParada(op), true);
    assert.strictEqual(C3.iniciarReescaneoParada(op, "Parada Lab 1").ok, true);
    assert.strictEqual(op.estadoRuta, "REESCANEO_PARADA");
    assert.strictEqual(C3.completarReescaneoParada(op).estadoRuta, "OPERACION_CON_PARADA");
    assert.strictEqual(C3.puedeSolicitarPedido(op), true);
  });

  await prueba("Capa 3A (Ruta Lineal): bloquea escaneo sin parada, doble escaneo y ESPERA_REPOSICION sin timeout automático", () => {
    const op = C3.crear({ tipoRuta: "lineal", largoM: 9.0 });
    const bloq = C3.iniciarEscaneo(op);
    assert.strictEqual(bloq.ok, false);
    assert.strictEqual(bloq.motivo, "parada_obligatoria_en_ruta_lineal");

    assert.strictEqual(C3.configurarParada(op, "Lab 1"), true);
    assert.strictEqual(C3.iniciarEscaneo(op).ok, true);
    assert.strictEqual(C3.completarPasadaIda(op).estadoRuta, "ESPERA_REPOSICION");
    assert.strictEqual(C3.puedeMover(op), false, "movimiento bloqueado en ESPERA_REPOSICION");
    assert.strictEqual(C3.ordenarMovimiento(op, "adelante").bloqueado, true);

    // Avanzar reloj 3600 s: prohibido auto-retorno por timeout
    C3.avanzarReloj(op, 3600);
    assert.strictEqual(op.estadoRuta, "ESPERA_REPOSICION", "nunca auto-retorna por timeout");

    // Solo confirmación manual inicia el retorno
    assert.strictEqual(C3.confirmarReposicionamiento(op).estadoRuta, "ESCANEO_RETORNO");
    assert.strictEqual(C3.completarPasadaRetorno(op).estadoRuta, "OPERACION_CON_PARADA");
    assert.strictEqual(op.rutaAprendida.dobleEscaneo, true);
    assert.strictEqual(C3.puedeSolicitarPedido(op), true);
  });

  await prueba("Capa 3B (Pedidos): CANCELACION_SEGURA detiene pedido preservando rutaAprendida sin reiniciar escaneo", () => {
    const op = C3.crear({ tipoRuta: "lineal", largoM: 9.0, paradaConfigurada: true, paradaNombre: "Lab 1" });
    C3.iniciarEscaneo(op); C3.completarPasadaIda(op);
    C3.confirmarReposicionamiento(op); C3.completarPasadaRetorno(op);
    const rutaRef = op.rutaAprendida;

    assert.strictEqual(C3.solicitarPedido(op, { componente: "ESP32", destino: "Lab 1" }).estadoPedido, "SOLICITADO");
    assert.strictEqual(C3.despacharPedido(op).estadoPedido, "EN_TRANSITO");
    const cancel = C3.cancelarPedidoSeguro(op);
    assert.strictEqual(cancel.ok, true);
    assert.strictEqual(cancel.estadoPedido, "CANCELACION_SEGURA");
    assert.strictEqual(cancel.rutaConservada, true);
    assert.strictEqual(op.rutaAprendida, rutaRef, "CANCELACION_SEGURA no borra la ruta aprendida");
    assert.strictEqual(op.estadoRuta, "OPERACION_CON_PARADA", "no reinicia el escaneo");
    assert.strictEqual(C3.confirmarDetencionCancelacion(op), true);
    assert.strictEqual(op.estadoPedido, "SIN_PEDIDO");
    assert.strictEqual(op.rutaAprendida, rutaRef);

    // Flujo normal hasta ENTREGADO
    C3.solicitarPedido(op, { componente: "Sensor", destino: "Lab 1" });
    C3.despacharPedido(op);
    assert.strictEqual(C3.completarEntregaPedido(op), true);
    assert.strictEqual(op.estadoPedido, "ENTREGADO");
    assert.strictEqual(C3.cerrarEntregaPedido(op), true);
    assert.strictEqual(op.estadoPedido, "SIN_PEDIDO");
  });

  await prueba("Capa 3 Seguridad: MPU-6050 (impacto/inclinación/atascamiento) tiene prioridad y bloquea movimiento en ERROR_SEGURIDAD", () => {
    for (const tipoMpu of ["impacto", "inclinacion", "atascamiento"]) {
      const op = C3.crear({ tipoRuta: "cerrada", largoM: 9.0, paradaConfigurada: true, paradaNombre: "PC3" });
      C3.iniciarEscaneo(op); C3.completarPasadaIda(op);
      C3.solicitarPedido(op, { destino: "PC3" });
      C3.despacharPedido(op);

      const res = C3.dispararAlertaMpu6050(op, tipoMpu);
      assert.strictEqual(res.estadoRuta, "ERROR_SEGURIDAD");
      assert.strictEqual(res.estadoPedido, "CANCELACION_SEGURA");
      assert.strictEqual(op.motivoSeguridad, "mpu6050_" + tipoMpu);
      assert.strictEqual(C3.puedeMover(op), false);
      assert.strictEqual(C3.ordenarMovimiento(op, "auto").bloqueado, true);
      assert.ok(op.rutaAprendida !== null, "ruta aprendida se conserva tras alerta MPU-6050");

      assert.strictEqual(C3.iniciarRecuperacionManual(op), true);
      assert.strictEqual(op.estadoRuta, "RECUPERACION_MANUAL");
      assert.strictEqual(C3.puedeMover(op), false);
      assert.strictEqual(C3.ordenarMovimiento(op, "adelante").bloqueado, true);
      assert.strictEqual(C3.completarRecuperacionManual(op, false), true);
      assert.strictEqual(op.estadoRuta, "OPERACION_CON_PARADA");
      assert.strictEqual(op.estadoPedido, "SIN_PEDIDO");
      assert.strictEqual(C3.puedeMover(op), true);
    }

    // Inventario exacto 10 + 5 y reset limpio en setTipoRuta()
    assert.strictEqual(C3.ESTADOS_RUTA.length, 10);
    assert.strictEqual(C3.ESTADOS_PEDIDO.length, 5);
    const opReset = C3.crear({ tipoRuta: "cerrada", largoM: 9.0 });
    C3.iniciarEscaneo(opReset); C3.completarPasadaIda(opReset);
    C3.registrarUsoCompletado(opReset, true);
    C3.setTipoRuta(opReset, "lineal");
    assert.strictEqual(opReset.estadoRuta, "SIN_RUTA");
    assert.strictEqual(opReset.estadoPedido, "SIN_PEDIDO");
    assert.strictEqual(opReset.usosCompletados, 0);
    assert.strictEqual(opReset.rutaAprendida, null);
  });

  await prueba("Capa 3 Tiempos reales (0,41 m/s -> 21,95 s / 43,90 s) y selector 1x / 2x / 4x solo sobre reloj SIL", () => {
    const cerr = C3.crear({ tipoRuta: "cerrada", largoM: 9.0 });
    assert.strictEqual(C3.duracionEstimadaEscaneoS(cerr), 21.95);
    const lin = C3.crear({ tipoRuta: "lineal", largoM: 9.0, paradaConfigurada: true, paradaNombre: "Lab 1" });
    assert.strictEqual(C3.duracionEstimadaEscaneoS(lin), 43.9);

    C3.iniciarEscaneo(cerr);
    assert.strictEqual(cerr.escalaReloj, 1);
    C3.setEscalaReloj(cerr, 4);
    assert.strictEqual(cerr.escalaReloj, 4);
    assert.strictEqual(cerr.velEscaneoMs, 0.41, "la escala de reloj no altera la velocidad física");
    C3.avanzarReloj(cerr, 2.0);
    assert.strictEqual(cerr.tiempoRealS, 2.0);
    assert.strictEqual(cerr.tiempoSimS, 8.0);
    assert.ok(Math.abs(cerr.progresoPasadaM - 3.28) <= 0.02);

    const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
    assert.ok(html.includes('data-vel="1"') && html.includes('data-vel="2"') && html.includes('data-vel="4"'));
  });

  /* ---- Primer escaneo de ruta (pantalla principal de P05): velocidad real de P04/TG_ROBOT y un punto cada 2 s ---- */
  const PE = require("./primer_escaneo.js");
  const TG = require(path.join(__dirname, "..", "..", "assets", "js", "parametros_robot.js"));

  await prueba("Primer escaneo: la consigna lenta sale de P04 (PWM Base mínimo 0,40) × TG_ROBOT (0,57 m/s) = 0,228 m/s, bajo el crucero 0,41 y el máximo 0,46", () => {
    const mainP04 = fs.readFileSync(path.join(SIM1, "main.js"), "utf8");
    const m = mainP04.match(/\['base',\s*'Base',\s*([\d.]+)/);
    assert.ok(m, "P04 main.js ya no trae el ajuste Base del PD");
    assert.strictEqual(PE.C.PWM_LENTO, Number(m[1]), "PWM lento = mínimo del ajuste Base de P04");
    assert.strictEqual(PE.C.PWM_CRUCERO, sim1.sim.PD.base, "PWM crucero = PD.base de P04");
    const V = PE.velocidades(TG);
    assert.strictEqual(V.lentaMs, 0.228);
    assert.strictEqual(V.cruceroMs, TG.velocidad.cruceroMs); assert.strictEqual(V.maxMs, TG.velocidad.maxMs);
    assert.ok(V.lentaMs < V.cruceroMs && V.cruceroMs <= V.maxMs);
    assert.strictEqual(PE.C.MUESTRA_MS, 2000);
  });

  await prueba("Primer escaneo en las pistas A y B: llega con la cinta completa, no pasa de 0,228 m/s y guarda un punto cada 2000 ms con todos los sensores", () => {
    const V = PE.velocidades(TG);
    for (const id of ["A", "B"]) {
      const m = mundo(id);
      m.sim.t = 3.7; /* el reloj de la planta no empieza en 0: el registro usa tiempo relativo */
      assert.ok(S.iniciarEnsenanza(m.sim, 1));
      m.sim.velObjetivoMs = V.lentaMs;
      const reg = PE.iniciar(PE.crear(), m.sim, S);
      let vmax = 0;
      correr(m.sim, 120, (x) => { PE.tick(reg, x, S); vmax = Math.max(vmax, Math.abs(x.vLineal)); return x.llegadaCompleta || x.nav.paradaSeguridad; });
      PE.finalizar(reg, m.sim, S, m.sim.nav.paradaSeguridad ? "parada" : null);
      assert.ok(reg.completo && m.sim.llegadaCompleta, id + ": el primer escaneo llega");
      assert.ok(vmax <= V.lentaMs + 0.005, id + ": vmax " + vmax);
      const ms = reg.muestras, regulares = ms.filter((x) => !x.final);
      assert.ok(regulares.length >= Math.floor(m.sim.L / V.lentaMs / 2), id + ": " + regulares.length + " puntos");
      regulares.forEach((x, i) => assert.strictEqual(x.t_s, i * 2, id + ": punto " + (i + 1) + " en t = " + x.t_s));
      assert.ok(ms[ms.length - 1].final && ms[ms.length - 1].s_m > m.sim.L - 0.3);
      for (const k of ["n", "t_s", "s_m", "x", "y", "angulo", "tcrt", "tcrt_n", "frente_cm", "atras_cm", "yaw_deg", "omega_dps", "v_ms", "pwm_izq", "pwm_der"]) assert.ok(k in ms[3], "falta " + k);
      assert.strictEqual(ms[3].tcrt.length, 4);
      assert.ok(ms.every((x) => x.paredes_ref && x.paredes_ref.linea_base === true && x.paredes_ref.atras_cm === x.atras_cm && x.paredes_ref.frente_cm === x.frente_cm), id + ": cada punto guarda las paredes de referencia");
      const perfil = PE.perfilParedes(reg);
      assert.strictEqual(perfil.length, ms.length);
      assert.deepStrictEqual(Object.keys(perfil[0]), ["s_m", "frente_cm", "atras_cm"]);
    }
  });

  await prueba("Página P05: solo el primer escaneo (sin torretas ni balizas), puntos sin línea punteada, nota 'Cargando...' de la App e Ingeniería / Datos con 2 bloques", () => {
    const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
    assert.ok(!/torre|torreta|baliza|beacon|\bBLE\b/i.test(html), "quedan referencias a torretas/balizas");
    assert.ok(!/aprendizaje_gemelo\.js|capa3_operacional\.js/.test(html), "la página no carga fases futuras");
    assert.ok(html.includes('src="primer_escaneo.js"') && html.includes("../../assets/js/parametros_robot.js"));
    const escena1 = html.slice(html.indexOf("function dibujarEscena"), html.indexOf("function dibujarRutaSegmentos"));
    assert.ok(escena1.length > 200 && !/setLineDash/.test(escena1), "el Escaneo 1 dibuja solo puntos discretos sin línea punteada");
    assert.ok(/setLineDash\(\[6,\s*6\]\)/.test(html.slice(html.indexOf("function dibujarRutaSegmentos"))), "Escaneo 2 y 3 usan trazo punteado progresivo");
    assert.ok(/Nota de integración App:/.test(html) && html.includes("tg-robot-ucab-app") && html.includes('"Cargando..."'));
    const cajon = html.slice(html.indexOf('id="cajon-ing"'), html.indexOf("</aside>", html.indexOf('id="cajon-ing"')));
    assert.strictEqual((cajon.match(/<section class="panel"/g) || []).length, 2, "Ingeniería / Datos tiene exactamente 2 bloques");
    assert.ok(cajon.includes("Registro del primer viaje") && cajon.includes("Consola de sensores en vivo"));
    assert.ok(!/data-tab=|<details/.test(html), "sin pestañas ni paneles extra");
    assert.ok(cajon.includes('id="nota-paredes"') && cajon.includes("Escaneo administrado (pista despejada):") &&
      cajon.includes("se guardan como paredes de referencia para evitar falsos positivos durante la operación normal") &&
      cajon.includes("el robot refina progresivamente su comprensión del entorno fijo"), "nota técnica de paredes de referencia");
    const modal = html.slice(html.indexOf('id="modal-datos-fondo"'), html.indexOf("<footer"));
    assert.ok(/Paredes ref\. F \/ A/.test(modal) && /línea base/.test(cajon), "el registro etiqueta los HC-SR04P como línea base de paredes");
    assert.ok(modal.includes('id="reg-filas"'), "la tabla completa vive en el modal de datos exactos");
    for (const id of ["nota-paredes", "btn-limpiar-viaje", "tcrt-bin", "us-frente", "us-atras", "mpu-rumbo", "mpu-omega", "mov-vel", "mov-pwm"]) assert.ok(cajon.includes('id="' + id + '"'), "falta #" + id);
  });

  /* ---- Segundo escaneo: ruta con 3 segmentos a color y 3 puntos de control ---- */
  const SE = require("./segundo_escaneo.js");

  await prueba("Segundo escaneo: exactamente 3 segmentos contiguos (Base → PC1 → PC2 → PC3) que cubren toda la ruta, con PC en tercios iguales y 3 colores distintos", () => {
    for (const L of [9.0, 8.05]) {
      const pcs = SE.puntosControl(L), segs = SE.segmentos(L);
      assert.deepStrictEqual(pcs.map((p) => p.id), ["PC1", "PC2", "PC3"]);
      assert.deepStrictEqual(pcs.map((p) => p.posicionM), A.calcularPuntosControlEquitativos(L).map((p) => p.posicionM), "misma regla que aprendizaje_gemelo.js");
      assert.strictEqual(segs.length, 3);
      assert.deepStrictEqual(segs.map((x) => x.id), ["S1", "S2", "S3"]);
      assert.deepStrictEqual(segs.map((x) => x.nombre), ["Base → PC1", "PC1 → PC2", "PC2 → PC3"]);
      assert.strictEqual(segs[0].desdeM, 0); assert.strictEqual(segs[2].hastaM, pcs[2].posicionM);
      assert.ok(Math.abs(segs[2].hastaM - L) < 0.006, "S3 termina en el final de la ruta");
      for (let i = 1; i < 3; i++) assert.strictEqual(segs[i].desdeM, segs[i - 1].hastaM, "segmentos contiguos");
      assert.strictEqual(new Set(segs.map((x) => x.color)).size, 3, "3 colores distintos");
      assert.strictEqual(SE.segmentoDe(0, L), "S1"); assert.strictEqual(SE.segmentoDe(pcs[0].posicionM - 0.01, L), "S1");
      assert.strictEqual(SE.segmentoDe(pcs[0].posicionM, L), "S2"); assert.strictEqual(SE.segmentoDe(pcs[1].posicionM - 0.01, L), "S2");
      assert.strictEqual(SE.segmentoDe(pcs[1].posicionM, L), "S3"); assert.strictEqual(SE.segmentoDe(L, L), "S3");
    }
    assert.deepStrictEqual(SE.puntosControl(9.0).map((p) => p.posicionM), [3, 6, 9]);
  });

  await prueba("Transición Escaneo 1 → Escaneo 2: cada fase tiene su registro y su velocidad real (0,228 / 0,41 m/s), el 1 queda intacto y el 2 etiqueta S1 → S2 → S3", () => {
    const est = SE.crearEstado(PE);
    assert.strictEqual(est.fase, 1);
    assert.strictEqual(SE.cambiarFase(est, 1), false, "misma fase: sin cambio");
    assert.strictEqual(SE.cambiarFase(est, 3), false, "fase inválida");
    const c1 = SE.configFase(1, TG, PE), c2 = SE.configFase(2, TG, PE);
    assert.strictEqual(c1.velMs, 0.228); assert.strictEqual(c2.velMs, TG.velocidad.cruceroMs);
    assert.strictEqual(c1.muestraMs, 2000); assert.strictEqual(c2.muestraMs, 2000);
    assert.ok(c1.ensenanza && !c1.segmentos && c2.segmentos && !c2.ensenanza);
    for (const id of ["B", "A"]) {
      const m = mundo(id), e = SE.crearEstado(PE);
      const correrFase = (fase) => {
        SE.cambiarFase(e, fase);
        const cfg = SE.configFase(fase, TG, PE), reg = SE.registroActual(e);
        if (cfg.ensenanza) assert.ok(S.iniciarEnsenanza(m.sim, 1)); else S.nuevoViaje(m.sim, 1);
        m.sim.velObjetivoMs = cfg.velMs;
        PE.iniciar(reg, m.sim, S);
        let vmax = 0;
        correr(m.sim, 120, (x) => { if (PE.tick(reg, x, S) && cfg.segmentos) SE.etiquetar(reg.muestras, x.L); vmax = Math.max(vmax, Math.abs(x.vLineal)); return x.llegadaCompleta || x.nav.paradaSeguridad; });
        PE.finalizar(reg, m.sim, S, m.sim.nav.paradaSeguridad ? "parada" : null);
        if (cfg.segmentos) SE.etiquetar(reg.muestras, m.sim.L);
        assert.ok(reg.completo, id + " fase " + fase + " llega");
        assert.ok(vmax <= cfg.velMs + 0.005, id + " fase " + fase + " vmax " + vmax);
        return reg;
      };
      const r1 = correrFase(1), copia1 = JSON.stringify(r1.muestras);
      assert.ok(r1.muestras.every((x) => !x.seg), "el escaneo 1 no lleva segmentos");
      const r2 = correrFase(2);
      assert.strictEqual(e.fase, 2); assert.notStrictEqual(r1, r2);
      assert.strictEqual(JSON.stringify(e.registros[1].muestras), copia1, "el escaneo 1 queda intacto");
      const segs = r2.muestras.map((x) => x.seg), orden = { S1: 1, S2: 2, S3: 3 };
      assert.ok(segs.every((x) => orden[x]), "cada muestra del escaneo 2 tiene segmento");
      for (let i = 1; i < segs.length; i++) assert.ok(orden[segs[i]] >= orden[segs[i - 1]], "S1 → S2 → S3 sin retrocesos");
      const rs = SE.resumenPorSegmento(r2.muestras);
      assert.ok(rs.S1 > 0 && rs.S2 > 0 && rs.S3 > 0, id + ": " + JSON.stringify(rs));
      r2.muestras.forEach((x) => assert.strictEqual(x.seg, SE.segmentoDe(x.s_m, m.sim.L)));
      assert.ok(r2.muestras.every((x) => x.paredes_ref && x.paredes_ref.linea_base), "también guarda las paredes por tramo");
      assert.ok(r2.muestras.length < r1.muestras.length, "a crucero hay menos puntos que en el muestreo lento");
      assert.strictEqual(SE.cambiarFase(e, 1), true); assert.strictEqual(SE.registroActual(e), r1);
    }
  });

  await prueba("Página P05: selector Escaneo 1 / Escaneo 2, leyenda de 3 segmentos, PC1–PC3, nota de la App en un solo color y tabla con filtro por segmento", () => {
    const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
    assert.ok(/data-fase="1"[^>]*>[\s\S]*?Escaneo 1[\s\S]*?Muestreo base/.test(html) && /data-fase="2"[^>]*>[\s\S]*?Escaneo 2[\s\S]*?Ruta con 3 segmentos/.test(html));
    assert.ok(html.includes('src="segundo_escaneo.js"'));
    assert.ok(html.includes("En este simulador de Gemelo Digital la ruta se divide en 3 colores para analizar los datos por tramo.") &&
      html.includes("el mapa se mostrará con los mismos 3 puntos de control pero en <strong>un solo color limpio</strong>"), "nota de la App en un solo color");
    assert.ok(/id="nota-app2"[^>]*data-solo-fase="2"/.test(html) && /id="nota-app"[^>]*data-solo-fase="1"/.test(html));
    assert.ok(html.includes('id="seg-leyenda"') && /function dibujarRutaSegmentos/.test(html) && /SE\.puntosControl\(L\)/.test(html));
    assert.ok(/--seg1:[^;]+;\s*--seg2:[^;]+;\s*--seg3:/.test(html) && /seg1: \[/.test(html) && /seg2: \[/.test(html) && /seg3: \[/.test(html));
    for (const f of ["todos", "S1", "S2", "S3"]) assert.ok(html.includes('data-seg-filtro="' + f + '"'), "falta filtro " + f);
    assert.ok(html.includes('class="col-seg"') && /seg-chip/.test(html) && /data-seg=/.test(html));
    assert.ok(!/torre|torreta|baliza|beacon|\bBLE\b/i.test(html), "sin torretas ni balizas en ninguna fase");
  });

  await prueba("Registro del viaje: resumen visual por defecto (4 KPIs + perfil SVG TCRT/paredes) y modal «Datos exactos» con todas las columnas, filtro por segmento y tarjetas en móvil", () => {
    const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
    const cajon = html.slice(html.indexOf('id="cajon-ing"'), html.indexOf("</aside>", html.indexOf('id="cajon-ing"')));
    const modal = html.slice(html.indexOf('id="modal-datos-fondo"'), html.indexOf("<footer"));
    assert.ok(!cajon.includes("<table"), "el cajón ya no muestra la tabla apretada");
    for (const id of ["reg-kpis", "kpi-n", "kpi-d", "kpi-t", "kpi-v", "perfil-svg", "perfil-leyenda", "btn-datos-exactos", "btn-limpiar-viaje"]) assert.ok(cajon.includes('id="' + id + '"'), "falta #" + id + " en el resumen");
    assert.strictEqual((cajon.match(/class="kpi"/g) || []).length, 4, "grid 2×2 de KPIs");
    assert.ok(/\.kpi-grid\s*\{[^}]*repeat\(2,/.test(html), "KPIs en 2 columnas");
    assert.ok(/id="modal-datos-fondo"[^>]*hidden/.test(html) && /role="dialog" aria-modal="true"/.test(modal), "modal cerrado por defecto");
    for (const col of ["#", "Segmento", "t (s)", "s (m)", "Pose x, y (m) · θ", "TCRT", "Paredes ref. F / A (cm)"]) assert.ok(modal.includes(">" + col + "</th>"), "falta la columna " + col);
    for (const f of ["todos", "S1", "S2", "S3"]) assert.ok(modal.includes('data-seg-filtro="' + f + '"'), "filtro " + f + " dentro de Datos exactos");
    assert.ok(/\.modal-datos-cuerpo\s*\{[^}]*overflow-x:\s*hidden/.test(html), "el modal no hace scroll horizontal");
    assert.ok(/td::before\s*\{[^}]*content:\s*attr\(data-label\)/.test(html) && /data-label="Paredes ref\. F \/ A"/.test(html), "tarjetas con etiquetas en móvil");
    assert.ok(/function perfilSvg/.test(html) && /COL_SEG\[m\.seg\]/.test(html.slice(html.indexOf("function perfilSvg"))), "el perfil usa los colores S1/S2/S3 en el Escaneo 2");
  });

  /* ---- Calibración 3–5, Operación MVP con obstáculos y Parada Programable (>= 8 viajes) ---- */
  const CM = require("./calibracion_mvp.js");

  await prueba("Calibración 3–5: verifica y unifica S1, S2 y S3 (TCRT, paredes ref. y confianza) y marca Calibrada exactamente al 5/5", () => {
    const est = CM.crearEstado(PE, SE, 9.0);
    const r1 = PE.crear(), r2 = PE.crear();
    assert.strictEqual(est.calibrada, false);
    assert.strictEqual(CM.conteoEscaneos(est), 0);
    assert.strictEqual(CM.siguienteEscaneoCalib(est), 3);

    CM.completarEscaneoRapido(est, 3, r1, r2, SE, 9.0, "B");
    assert.strictEqual(CM.conteoEscaneos(est), 3);
    assert.strictEqual(est.calibrada, false, "3/5 aún no calibra");
    const conf3 = est.perfilUnificado.S2.confianzaPct;

    CM.completarEscaneoRapido(est, 4, r1, r2, SE, 9.0, "B");
    assert.strictEqual(CM.conteoEscaneos(est), 4);
    assert.strictEqual(est.calibrada, false, "4/5 aún no calibra");
    const conf4 = est.perfilUnificado.S2.confianzaPct;
    assert.ok(conf4 > conf3, "confianza sube de 3/5 a 4/5");

    CM.completarEscaneoRapido(est, 5, r1, r2, SE, 9.0, "B");
    assert.strictEqual(CM.conteoEscaneos(est), 5);
    assert.strictEqual(est.calibrada, true, "5/5 marca Calibrada");
    for (const segId of ["S1", "S2", "S3"]) {
      const p = est.perfilUnificado[segId];
      assert.strictEqual(p.distanciaM, 3.0);
      assert.ok(p.muestras > 0 && p.estabilidadTcrtPct >= 80 && p.confianzaPct > conf4, segId + " unificado con alta confianza");
    }
  });

  await prueba("P05 sin simulación de obstáculos, con selector de parada mutuamente excluyente (PC vs Segmento) y coloreado progresivo S1 → S2 → S3", () => {
    const est = CM.crearEstado(PE, SE, 9.0);
    const r1 = PE.crear(), r2 = PE.crear();
    /* 1. Sin obstáculos en ninguna fase */
    CM.completarCalibracionCompleta(est, r1, r2, SE, 9.0, "B");
    for (const f of [1, 2, 3, 4]) assert.strictEqual(CM.obstaculosPermitidos(f, est), false, "sin obstáculos en fase " + f);

    /* 2. Selector mutuamente excluyente: Ruta completa | Por PC (PC1–PC3) | Por Segmento (S1–S3) */
    assert.strictEqual(est.seleccionParada.modo, "ninguna");
    CM.seleccionarPorPC(est, "PC2", 9.0, SE);
    assert.strictEqual(est.seleccionParada.modo, "pc");
    assert.strictEqual(est.seleccionParada.pc, "PC2");
    assert.strictEqual(est.seleccionParada.seg, null, "al elegir PC se desactiva segmento");
    assert.strictEqual(est.seleccionParada.sM, 6.0);

    CM.seleccionarPorSegmento(est, "S2", 50, 9.0, SE);
    assert.strictEqual(est.seleccionParada.modo, "segmento");
    assert.strictEqual(est.seleccionParada.seg, "S2");
    assert.strictEqual(est.seleccionParada.pc, null, "al elegir segmento se desactiva PC");
    assert.strictEqual(est.seleccionParada.sM, 4.5);

    CM.seleccionarPorS(est, 2.2, 9.0, SE);
    assert.strictEqual(est.seleccionParada.modo, "segmento");
    assert.strictEqual(est.seleccionParada.seg, "S1");
    assert.strictEqual(est.seleccionParada.pc, null, "clic en mapa desactiva PC");

    CM.seleccionarModoRutaCompleta(est);
    assert.strictEqual(est.seleccionParada.modo, "ninguna");
    assert.strictEqual(est.seleccionParada.pc, null);
    assert.strictEqual(est.seleccionParada.seg, null);

    /* 3. Fijar parada permanente funciona tanto desde PC como desde Segmento */
    CM.simularLoteHasta8(est, 9.0, r1, r2, SE);
    CM.seleccionarPorPC(est, "PC1", 9.0, SE);
    const usosPc = CM.crearAlmacenUsos();
    assert.strictEqual(CM.puedeFijarParada(est, usosPc, "B").ok, false, "8/8 viajes sin usos como temporal: bloqueado");
    for (let k = 0; k < 3; k++) CM.registrarUsoTemporal(usosPc, "B", 3.0);
    assert.strictEqual(CM.puedeFijarParada(est, usosPc, "B").ok, true, "8/8 viajes + 3/3 usos en PC1");
    const pPc = CM.aplicarParadaDesdeSeleccion(est, "fijada", 9.0, SE);
    assert.ok(pPc && pPc.origen === "pc" && pPc.pc === "PC1" && pPc.sM === 3.0);
    const linPc = CM.confirmarFijarYReescanear(est, 9.0);
    assert.ok(linPc && linPc.largoIda === 3.0 && linPc.largoRegreso === 6.0);

    /* 4. Coloreado progresivo S1 → S2 → S3 según posición s */
    const p0 = CM.progresoColorSegmentos(0, false, 9.0, SE);
    assert.deepStrictEqual(p0.map((x) => x.activo), [false, false, false], "antes de avanzar, nada coloreado");
    const p1 = CM.progresoColorSegmentos(1.8, false, 9.0, SE);
    assert.deepStrictEqual(p1.map((x) => x.activo), [true, false, false], "en S1 solo S1 activo");
    assert.strictEqual(p1[0].pintadoHastaM, 1.8);
    const p2 = CM.progresoColorSegmentos(4.5, false, 9.0, SE);
    assert.deepStrictEqual(p2.map((x) => x.activo), [true, true, false], "al cruzar PC1: S1 completo y S2 progresivo");
    assert.strictEqual(p2[0].completo, true);
    assert.strictEqual(p2[1].pintadoHastaM, 4.5);
    const p3 = CM.progresoColorSegmentos(7.2, false, 9.0, SE);
    assert.deepStrictEqual(p3.map((x) => x.activo), [true, true, true], "al cruzar PC2: S1 y S2 completos, S3 progresivo");
    assert.strictEqual(p3[2].pintadoHastaM, 7.2);
  });

  await prueba("Parada programable: bloqueada en 0–7 viajes, desbloqueada exactamente al 8.º viaje en S1, S2 o S3", () => {
    const est = CM.crearEstado(PE, SE, 9.0);
    const r1 = PE.crear(), r2 = PE.crear();
    CM.completarCalibracionCompleta(est, r1, r2, SE, 9.0, "B");

    for (let i = 1; i <= 7; i++) {
      assert.strictEqual(CM.completarViajeOperativo(est, "PC3", 9.0, r1, r2, SE), true);
      assert.strictEqual(est.viajesOperativos, i);
      assert.strictEqual(CM.paradaDesbloqueada(est), false, "bloqueada con " + i + "/8 viajes");
      assert.strictEqual(CM.programarParada(est, "S2", 60, 9.0, SE), null);
    }
    const confAntes = est.perfilUnificado.S2.confianzaPct;
    assert.strictEqual(CM.completarViajeOperativo(est, "PC2", 9.0, r1, r2, SE), true);
    assert.strictEqual(est.viajesOperativos, 8);
    assert.strictEqual(CM.paradaDesbloqueada(est), true, "desbloqueada al 8.º viaje");
    assert.ok(est.perfilUnificado.S2.confianzaPct >= confAntes, "confianza reforzada por viajes");

    const pS2 = CM.programarParada(est, "S2", 60, 9.0, SE);
    assert.ok(pS2 && pS2.seg === "S2" && Math.abs(pS2.sM - 4.8) < 0.01 && pS2.etiqueta.includes("Parada · S2 (4.8 m)"));
    const pS3 = CM.programarParadaEnS(est, 7.5, 9.0, SE);
    assert.ok(pS3 && pS3.seg === "S3" && Math.abs(pS3.sM - 7.5) < 0.05);
    CM.quitarParada(est);
    assert.strictEqual(est.paradaProgramada, null);
  });

  await prueba("Página P05: fases 3 y 4 integradas (sin saltos en Punto 3, sin obstáculos, selector excluyente y notas App)", () => {
    const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
    assert.ok(html.includes('src="calibracion_mvp.js"'));
    for (const id of ["barra-calib", "btn-ir-mvp", "barra-mvp", "parada-modo-bar", "panel-modo-pc", "panel-modo-seg", "seleccion-resumen", "mvp-viajes-badge", "btn-mvp-lote8", "panel-parada", "parada-pct", "btn-fijar-parada", "btn-fijar-permanente", "modal-fijar-fondo", "perfil-unificado-grid", "datos-consolidado", "datos-eventos", "nota-app3", "nota-app4"]) {
      assert.ok(html.includes('id="' + id + '"'), "falta #" + id);
    }
    assert.ok(!html.includes('id="btn-calib-rapido"') && !html.includes('id="btn-calib-todo"'), "sin botones de salto en Punto 3");
    assert.ok(!html.includes('id="btn-sim-obstaculo"') && !html.includes('id="btn-modo-op-real"'), "sin simulación de obstáculos en P05");
    assert.ok(html.includes("Operación y asignación de paradas") && html.includes("Enviar robot en ruta"), "títulos y CTA limpios");
    assert.ok(/Disponible tras 8 viajes verificados|disponible tras 8 viajes verificados/.test(html), "texto de bloqueo de parada permanente");
    assert.ok(!/torre|torreta|baliza|beacon|\bBLE\b/i.test(html), "cero torretas o balizas");
  });

  await prueba("Punto 5 (Re-escaneo lineal continuo): Ida [0, s_parada] (I1–I3) + Regreso hacia adelante [s_parada, L] (R1–R3) sin solapamiento, flujo Fijar y 6 nuevos colores", () => {
    /* 1. Paleta de 6 colores lineales completamente distinta a S1–S3 */
    const cerrados = Object.values(CM.PALETA_CERRADA).map((c) => c.toUpperCase());
    const lineales = Object.values(CM.PALETA_LINEAL).map((c) => c.toUpperCase());
    assert.strictEqual(lineales.length, 6, "6 colores lineales");
    assert.strictEqual(new Set(lineales).size, 6, "6 colores lineales únicos entre sí");
    for (const col of lineales) assert.ok(!cerrados.includes(col), "color lineal " + col + " no repite paleta cerrada");

    /* 2. Geometría continua SIN vuelta en U ni solapamiento para paradas en S1, S2 o S3 */
    for (const [segId, pct, sEsperado] of [["S1", 50, 1.5], ["S2", 60, 4.8], ["S3", 50, 7.5]]) {
      const est = CM.crearEstado(PE, SE, 9.0);
      const r1 = PE.crear(), r2 = PE.crear();
      CM.completarCalibracionCompleta(est, r1, r2, SE, 9.0, "B");
      CM.simularLoteHasta8(est, 9.0, r1, r2, SE);

      /* Parada temporal: NO requiere re-escaneo ni confirmación del receptor */
      const pTemp = CM.programarParada(est, segId, pct, 9.0, SE, "temporal");
      assert.ok(pTemp && Math.abs(pTemp.sM - sEsperado) < 0.05);
      assert.strictEqual(pTemp.tipo, "temporal");
      assert.strictEqual(pTemp.requiereReceptor, false);
      /* antes de Fijar: 3 usos como parada temporal en ese punto */
      CM.seleccionarPorS(est, pTemp.sM, 9.0, SE);
      const usos5 = CM.crearAlmacenUsos();
      assert.strictEqual(CM.puedeFijarParada(est, usos5, "B").ok, false);
      for (let k = 0; k < 3; k++) CM.registrarUsoTemporal(usos5, "B", pTemp.sM);
      assert.strictEqual(CM.puedeFijarParada(est, usos5, "B").ok, true);

      /* Botón Fijar -> confirmación de nuevo escaneo lineal -> activa receptor obligatorio */
      const lin = CM.confirmarFijarYReescanear(est, 9.0);
      assert.ok(lin && lin.activo && lin.escaneando);
      assert.strictEqual(est.paradaProgramada.tipo, "fijada");
      assert.strictEqual(est.paradaProgramada.requiereReceptor, true);
      assert.strictEqual(est.confirmacionReceptorActiva, true);
      assert.strictEqual(CM.obstaculosPermitidos(4, est), false, "obstáculos bloqueados durante re-escaneo lineal");

      /* Ida [0, s_parada] + Regreso [s_parada, L] suman exactamente L sin solaparse */
      assert.strictEqual(lin.largoIda, lin.paradaS);
      assert.ok(Math.abs(lin.largoIda + lin.largoRegreso - 9.0) < 0.01, "Ida + Regreso = L");
      /* regla de tramo mínimo: S1 50 % (1,5 m) → ida directa; S3 50 % (7,5 m) → retorno directo de 1,5 m */
      const idaDirecta = lin.largoIda < 2.0, regDirecto = lin.largoRegreso < 2.0;
      assert.deepStrictEqual(lin.segmentosIda.map((x) => x.id), idaDirecta ? ["I1"] : ["I1", "I2", "I3"]);
      assert.deepStrictEqual(lin.segmentosRegreso.map((x) => x.id), regDirecto ? ["R1"] : ["R1", "R2", "R3"]);
      assert.deepStrictEqual(lin.pcsIda.map((p) => p.etiqueta), idaDirecta ? ["Parada (PC-I1)"] : ["PC-I1", "PC-I2", "Parada (PC-I3)"]);
      assert.deepStrictEqual(lin.pcsRegreso.map((p) => p.etiqueta), regDirecto ? ["Base (PC-R1)"] : ["PC-R1", "PC-R2", "Base (PC-R3)"]);
      assert.strictEqual(idaDirecta, segId === "S1"); assert.strictEqual(regDirecto, segId === "S3");
      const todos6 = lin.segmentosIda.concat(lin.segmentosRegreso);
      assert.strictEqual(todos6[0].desdeM, 0);
      assert.strictEqual(todos6[todos6.length - 1].hastaM, 9.0);
      for (let i = 0; i < todos6.length - 1; i++) {
        assert.ok(todos6[i].hastaM > todos6[i].desdeM, todos6[i].id + " avanza hacia adelante");
        assert.strictEqual(todos6[i].hastaM, todos6[i + 1].desdeM, todos6[i].id + " contiguo sin solapamiento con " + todos6[i + 1].id);
      }

      CM.completarReescaneoLinealRapido(est, null, 9.0);
      assert.strictEqual(est.lineal.completo, true);
      assert.strictEqual(est.lineal.escaneando, false);

      const ms = est.lineal.muestras;
      const res = CM.resumenLinealPorSegmento(ms);
      assert.ok(res.ida > 0 && res.regreso > 0, segId + ": muestras de ida y regreso");
      assert.strictEqual(CM.filtrarMuestrasLineal(ms, "ida").length, res.ida);
      assert.strictEqual(CM.filtrarMuestrasLineal(ms, "regreso").length, res.regreso);
      assert.strictEqual(CM.filtrarMuestrasLineal(ms, "I1").length, res.I1);
      assert.strictEqual(CM.filtrarMuestrasLineal(ms, "R3").length, res.R3);
      assert.strictEqual(CM.filtrarMuestrasLineal(ms, "todos").length, ms.length);
    }

    /* 3. Integración UI en index.html: botón Fijar, modal de confirmación, ajuste fino −/+, selector excluyente, sin obstáculos ni saltos */
    const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
    for (const id of ["parada-modo-bar", "panel-modo-pc", "panel-modo-seg", "btn-parada-menos", "btn-parada-mas", "btn-fijar-permanente", "modal-fijar-fondo", "btn-confirmar-fijar", "btn-confirmar-fijar-rapido", "btn-salir-lineal", "lineal-vista-bar", "seg-filtro-lineal"]) {
      assert.ok(html.includes('id="' + id + '"'), "falta #" + id);
    }
    assert.ok(!html.includes('id="btn-sim-obstaculo"') && !html.includes('id="btn-calib-todo"') && !html.includes('id="btn-calib-rapido"'), "sin obstáculos ni saltos en Punto 3");
    assert.ok(/estiloTrazoSegmentos\(/.test(html), "estilo punteado/sólido progresivo S1 → S2 → S3 en canvas");
    for (const v of ["ida", "regreso", "ambos"]) assert.ok(html.includes('data-lineal-vista="' + v + '"'));
    for (const f of ["todos", "ida", "regreso", "I1", "I2", "I3", "R1", "R2", "R3"]) assert.ok(html.includes('data-lin-filtro="' + f + '"'));
    assert.ok(/function dibujarRutaLineal/.test(html) && /function perfilSvgLineal/.test(html));
    assert.ok(!/torre|torreta|baliza|beacon|\bBLE\b/i.test(html), "cero torretas o balizas");
  });

  await prueba("Encendido inicial obligatorio, navegación guiada 1→2→3→4→5→Operación, Escaneo 2 punteado cada 1 s, Escaneo 3 punteado→sólido y ocultamiento de Fijar parada < 8 viajes", () => {
    const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
    /* 1. Estado inicial apagado hasta pulsar Encender */
    assert.ok(html.includes('id="overlay-apagado"') && html.includes('id="btn-encender-overlay"'), "overlay de simulador apagado");
    assert.ok(/var encendidoSim = false/.test(html) && /if \(!encendidoSim\) return;/.test(html), "inicia apagado con canvas vacío");
    /* 2. Navegación guiada tras cada escaneo */
    const est = CM.crearEstado(PE, SE, 9.0);
    const r1 = PE.crear(), r2 = PE.crear();
    assert.strictEqual(CM.siguientePasoGuiado(1, false, est), null);
    assert.strictEqual(CM.siguientePasoGuiado(1, true, est).texto, "Continuar al Escaneo 2 →");
    assert.strictEqual(CM.siguientePasoGuiado(2, true, est).texto, "Continuar a Calibración (Escaneo 3) →");
    CM.completarEscaneoRapido(est, 3, r1, r2, SE, 9.0, "B");
    assert.strictEqual(CM.siguientePasoGuiado(3, true, est).texto, "Iniciar Escaneo 4 →");
    CM.completarEscaneoRapido(est, 4, r1, r2, SE, 9.0, "B");
    assert.strictEqual(CM.siguientePasoGuiado(3, true, est).texto, "Iniciar Escaneo 5 →");
    CM.completarEscaneoRapido(est, 5, r1, r2, SE, 9.0, "B");
    assert.strictEqual(CM.siguientePasoGuiado(3, true, est).texto, "Ir a Operación y paradas →");
    assert.ok(html.includes('id="btn-siguiente-paso"'), "botón guiado en barra de acciones");
    /* 3. Muestreo cada 1 s en Escaneo 2 + trazo punteado (Escaneo 2) y punteado → sólido (Escaneo 3) */
    assert.strictEqual(CM.C.MUESTRA_ESCANEO2_MS, 1000);
    const m = mundo("B");
    S.nuevoViaje(m.sim, 1);
    m.sim.velObjetivoMs = TG.velocidad.cruceroMs;
    const reg2_1s = CM.iniciarMuestreo(PE.crear(), m.sim, S, PE, CM.C.MUESTRA_ESCANEO2_MS);
    correr(m.sim, 5.2, (x) => { CM.tickMuestreo(reg2_1s, x, S, PE, CM.C.MUESTRA_ESCANEO2_MS); return false; });
    assert.strictEqual(reg2_1s.muestras.length, 6, "0 s, 1 s, 2 s, 3 s, 4 s, 5 s = 6 muestras");
    assert.deepStrictEqual(reg2_1s.muestras.map((x) => x.t_s), [0, 1, 2, 3, 4, 5]);

    const estF2 = CM.estiloTrazoSegmentos(2, 4.2, false, est, 9.0, SE);
    assert.strictEqual(estF2[0].punteadoColorHastaM, 3.0);
    assert.strictEqual(estF2[1].punteadoColorHastaM, 4.2);
    assert.strictEqual(estF2[0].solidoHastaM, 0, "Escaneo 2 es punteado, no sólido");

    const estCal = CM.crearEstado(PE, SE, 9.0);
    const estF3 = CM.estiloTrazoSegmentos(3, 4.2, false, estCal, 9.0, SE);
    assert.ok(estF3.every((x) => x.punteadoBase === false && x.solidoHastaM === x.desdeM), "antes de Escaneo 3/5: solo trazo base neutro, ningún segmento coloreado");

    /* 4. Ocultar Fijar parada permanente hasta 8 viajes */
    assert.ok(/id="btn-fijar-permanente"[^>]*hidden/.test(html), "oculto por defecto en HTML");
    assert.ok(/\$\("btn-fijar-permanente"\)\.hidden\s*=\s*!desbloq/.test(html), "oculto dinámicamente con < 8 viajes");
  });

  await prueba("Calibración (3–5): un segmento por viaje — 3/5 colorea solo S1, 4/5 suma S2, 5/5 suma S3; reiniciar o cambiar de pista limpia los colores", () => {
    const L = 9.0, reg1 = PE.crear(), reg2 = PE.crear();
    const est = CM.crearEstado(PE, SE, L);
    const sol = (s) => CM.estiloTrazoSegmentos(3, s, false, est, L, SE).map((x) => x.solidoHastaM);
    const estados = () => CM.estadoCalibSegmentos(est).map((x) => x.estado).join(",");
    assert.deepStrictEqual(sol(4.2), [0, 3, 6], "antes de 3/5: S1, S2 y S3 sin color");
    assert.strictEqual(estados(), "pendiente,pendiente,pendiente");
    assert.ok(CM.estiloTrazoSegmentos(3, 4.2, false, est, L, SE).every((x) => !x.punteadoBase), "sin punteado de color previo");
    /* Escaneo 3/5 en curso: S1 se colorea progresivamente; S2 y S3 siguen neutros aunque el robot pase por ellos */
    est.registrosCalib[3].activo = true;
    assert.deepStrictEqual(sol(1.8), [1.8, 3, 6]);
    assert.deepStrictEqual(sol(7.5), [3, 3, 6], "pasado PC1, S1 completo y S2/S3 sin color");
    assert.strictEqual(estados(), "en_curso,pendiente,pendiente");
    CM.completarEscaneoRapido(est, 3, reg1, reg2, SE, L, "B");
    assert.deepStrictEqual(sol(8.85), [3, 3, 6], "tras 3/5: solo S1 coloreado");
    assert.strictEqual(estados(), "calibrado,pendiente,pendiente");
    /* Escaneo 4/5: S1 se mantiene y se colorea S2 */
    est.registrosCalib[4].activo = true;
    assert.deepStrictEqual(sol(1.0), [3, 3, 6], "4/5 en S1: S2 todavía sin color");
    assert.deepStrictEqual(sol(4.2), [3, 4.2, 6]);
    CM.completarEscaneoRapido(est, 4, reg1, reg2, SE, L, "B");
    assert.deepStrictEqual(sol(8.85), [3, 6, 6], "tras 4/5: S1 + S2");
    assert.strictEqual(estados(), "calibrado,calibrado,pendiente");
    assert.strictEqual(est.calibrada, false, "Operación MVP sigue bloqueada");
    /* Escaneo 5/5: se colorea S3 y queda la pista completa */
    est.registrosCalib[5].activo = true;
    assert.deepStrictEqual(sol(7.5), [3, 6, 7.5]);
    CM.completarEscaneoRapido(est, 5, reg1, reg2, SE, L, "B");
    assert.deepStrictEqual(sol(0), [3, 6, 9], "tras 5/5: S1 + S2 + S3");
    assert.strictEqual(estados(), "calibrado,calibrado,calibrado");
    assert.strictEqual(est.calibrada, true, "5/5 habilita Operación MVP");
    /* Cambio de pista (A = 8,05 m) o reinicio: vuelve a la pista neutra, sin colores de la anterior */
    CM.reiniciar(est, PE, SE, 8.05);
    const solA = CM.estiloTrazoSegmentos(3, 5.0, false, est, 8.05, SE);
    assert.ok(solA.every((x) => x.solidoHastaM === x.desdeM), "pista A limpia tras reiniciar");
    assert.strictEqual(estados(), "pendiente,pendiente,pendiente");
    /* La página usa el estado para la leyenda y para los puntos de muestreo */
    const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
    assert.ok(/CM\.estadoCalibSegmentos\(CM_EST\)/.test(html) && /function pintarLeyendaSegmentos/.test(html) && /\.seg-ley\.pendiente/.test(html));
  });

  await prueba("Paso 4 · paradas permanentes: Fijar tras 8/8 crea PF1, PF2… separadas por pista, seleccionables en un clic y eliminables", () => {
    const L = 9.0, reg1 = PE.crear(), reg2 = PE.crear();
    const est = CM.crearEstado(PE, SE, L);
    CM.completarCalibracionCompleta(est, reg1, reg2, SE, L, "B");
    assert.strictEqual(est.calibrada, true);
    /* contador: viajes tras la calibración (+1 y lote) → 8/8 desbloquea Fijar */
    assert.strictEqual(CM.paradaDesbloqueada(est), false);
    CM.completarViajeOperativo(est, "Ruta completa", L, reg1, reg2, SE);
    assert.strictEqual(est.viajesOperativos, 1);
    CM.simularLoteHasta8(est, L, reg1, reg2, SE);
    assert.strictEqual(est.viajesOperativos, 8); assert.strictEqual(CM.paradaDesbloqueada(est), true);
    /* crear PF en un punto libre y en otro; duplicado a < 5 cm reutiliza la misma */
    const alm = CM.crearAlmacenPF();
    const pf1 = CM.crearParadaPermanente(alm, "B", 4.2, L, SE);
    assert.deepStrictEqual([pf1.id, pf1.sM, pf1.seg, pf1.etiqueta], ["PF1", 4.2, "S2", "PF1 · 4,20 m"]);
    assert.strictEqual(CM.crearParadaPermanente(alm, "B", 4.23, L, SE), pf1, "no duplica el mismo punto");
    const pf2 = CM.crearParadaPermanente(alm, "B", 1.5, L, SE);
    assert.strictEqual(pf2.id, "PF2");
    assert.deepStrictEqual(CM.listaPF(alm, "B").map((x) => x.id), ["PF2", "PF1"], "ordenadas por distancia");
    /* separadas por pista */
    assert.strictEqual(CM.listaPF(alm, "A").length, 0, "la pista A no ve las PF de la B");
    assert.strictEqual(CM.crearParadaPermanente(alm, "A", 2.0, 8.05, SE).id, "PF1", "numeración propia en la pista A");
    assert.strictEqual(CM.listaPF(alm, "B").length, 2);
    /* un clic: seleccionar la PF y aplicarla como parada (queda enlazada a la PF) */
    const sel = CM.seleccionarPorPF(est, alm, "B", "PF1");
    assert.deepStrictEqual([sel.modo, sel.pf, sel.sM], ["pc", "PF1", 4.2]);
    const pp = CM.aplicarParadaDesdeSeleccion(est, "fijada", L, SE);
    assert.deepStrictEqual([pp.pf, pp.sM, pp.tipo, pp.seg], ["PF1", 4.2, "fijada", "S2"]);
    /* eliminar la PF activa vuelve a Ruta completa */
    assert.strictEqual(CM.eliminarParadaPermanente(alm, "B", "PF1", est), true);
    assert.strictEqual(est.paradaProgramada, null); assert.strictEqual(est.seleccionParada.modo, "ninguna");
    assert.deepStrictEqual(CM.listaPF(alm, "B").map((x) => x.id), ["PF2"]);
    assert.strictEqual(CM.crearParadaPermanente(alm, "B", 7.0, L, SE).id, "PF3", "no reutiliza números ya usados");
  });

  await prueba("Paso 4 · «Enviar robot en ruta» se detiene exactamente en la parada (error < 1,2 cm a 0,41 m/s)", () => {
    for (const sM of [1.5, 4.2, 7.3]) {
      const m = mundo("B");
      S.nuevoViaje(m.sim, 1);
      m.sim.velObjetivoMs = TG.velocidad.cruceroMs;
      let parado = false;
      correr(m.sim, 60, (x) => { if (x.s >= sM - CM.C.PARADA_TOLERANCIA_M) { parado = true; return true; } return x.llegadaCompleta; });
      assert.ok(parado, "llega a la parada " + sM);
      assert.ok(Math.abs(m.sim.s - sM) < 0.012, "se detiene en " + m.sim.s.toFixed(3) + " m para la parada " + sM + " m");
    }
  });

  await prueba("Paso 4 · controles: modo activo visible, solo los controles del modo, PF como ◆ en el mapa y en la lista de Punto de Control", () => {
    const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
    assert.ok(html.includes('id="parada-modo-ayuda"') && html.includes("Ruta completa (sin parada)") && html.includes("Por Punto de Control") && html.includes("Punto libre en segmento"));
    assert.ok(/<div class="ctrl-grupo" id="panel-modo-pc"[\s\S]*?id="lista-pf"[\s\S]*?<\/div>/.test(html), "las PF viven dentro de «Por Punto de Control»");
    assert.ok(/\$\("btn-fijar-parada"\)\.hidden = !tieneSel/.test(html) && /\$\("btn-fijar-permanente"\)\.hidden = !desbloq \|\| !tieneSel/.test(html), "en Ruta completa no hay acciones de punto");
    assert.ok(/classList\.toggle\("destacado", chkFijar\.ok/.test(html), "Fijar se resalta solo con la doble condición cumplida (8/8 viajes y 3/3 usos)");
    assert.ok(/function dibujarParadasPermanentes/.test(html) && /lineTo\(x \+ r, y\)/.test(html), "marcador ◆ propio para las PF");
    assert.ok((html.match(/if \(!crearPFDesdeSeleccion\(\)\)/g) || []).length === 2, "ambos botones de confirmar Fijar crean la PF (si se cumple la doble condición)");
    assert.ok(/CM\.listaPF\(PF_ALM, tr\.id\)/.test(html), "lista de PF de la pista actual");
  });

  await prueba("Paso 4 · segmentación adaptativa (< 2,0 m) al fijar una PF: ida < 2 m → tramo único + retorno R1–R3", () => {
    const L = 9.0, r1 = PE.crear(), r2 = PE.crear(), est = CM.crearEstado(PE, SE, L);
    CM.completarCalibracionCompleta(est, r1, r2, SE, L, "B"); CM.simularLoteHasta8(est, L, r1, r2, SE);
    CM.seleccionarPorS(est, 1.4, L, SE);
    const usosA = CM.crearAlmacenUsos(); for (let k = 0; k < 3; k++) CM.registrarUsoTemporal(usosA, "B", 1.4);
    assert.ok(CM.fijarParadaPermanente(est, CM.crearAlmacenPF(), usosA, "B", L, SE).pf, "fija tras 8/8 viajes y 3/3 usos");
    const plan = CM.planTramos(1.4, L);
    assert.strictEqual(plan.umbralM, 2.0); assert.strictEqual(CM.C.UMBRAL_TRAMO_MIN_M, 2.0);
    assert.ok(plan.reglaAplicada && plan.ida.directo && !plan.regreso.directo);
    assert.strictEqual(plan.ida.texto, "Ida directa (1,40 m < 2,0 m) · sin subdivisión");
    assert.strictEqual(plan.regreso.texto, "Retorno segmentado R1–R3 (7,60 m ≥ 2,0 m)");
    const lin = CM.confirmarFijarYReescanear(est, L);
    assert.deepStrictEqual(lin.segmentosIda.map((x) => [x.id, x.desdeM, x.hastaM, Boolean(x.directo)]), [["I1", 0, 1.4, true]], "ida: 1 segmento directo, sin PC intermedios");
    assert.deepStrictEqual(lin.pcsIda.map((p) => p.posicionM), [1.4], "solo el punto de la parada");
    assert.deepStrictEqual(lin.segmentosRegreso.map((x) => x.id), ["R1", "R2", "R3"], "retorno conserva su subdivisión");
    assert.deepStrictEqual(lin.pcsRegreso.map((p) => p.posicionM), [3.93, 6.47, 9]);
    CM.completarReescaneoLinealRapido(est, null, L);
    const res = CM.resumenLinealPorSegmento(est.lineal.muestras);
    assert.ok(res.I1 > 0 && !res.I2 && !res.I3, "toda la ida queda en I1");
    assert.ok(res.R1 > 0 && res.R2 > 0 && res.R3 > 0);
    assert.ok(/Ida directa \(1,40 m < 2,0 m\)/.test(est.eventosOperativos[est.eventosOperativos.length - 1].detalle || JSON.stringify(est.eventosOperativos[est.eventosOperativos.length - 1])));
  });

  await prueba("Paso 4 · segmentación adaptativa (< 2,0 m) al fijar una PF: retorno < 2 m → tramo único + ida I1–I3", () => {
    const L = 9.0, r1 = PE.crear(), r2 = PE.crear(), est = CM.crearEstado(PE, SE, L);
    CM.completarCalibracionCompleta(est, r1, r2, SE, L, "B"); CM.simularLoteHasta8(est, L, r1, r2, SE);
    CM.seleccionarPorS(est, 7.8, L, SE);
    const usosA = CM.crearAlmacenUsos(); for (let k = 0; k < 3; k++) CM.registrarUsoTemporal(usosA, "B", 7.8);
    assert.ok(CM.fijarParadaPermanente(est, CM.crearAlmacenPF(), usosA, "B", L, SE).pf, "fija tras 8/8 viajes y 3/3 usos");
    const plan = CM.planTramos(7.8, L);
    assert.ok(plan.reglaAplicada && !plan.ida.directo && plan.regreso.directo);
    assert.strictEqual(plan.regreso.texto, "Retorno directo (1,20 m < 2,0 m) · sin subdivisión");
    const lin = CM.confirmarFijarYReescanear(est, L);
    assert.deepStrictEqual(lin.segmentosIda.map((x) => x.id), ["I1", "I2", "I3"], "ida conserva su subdivisión");
    assert.deepStrictEqual(lin.segmentosRegreso.map((x) => [x.id, x.desdeM, x.hastaM, Boolean(x.directo)]), [["R1", 7.8, 9, true]], "retorno: 1 segmento directo");
    assert.deepStrictEqual(lin.pcsRegreso.map((p) => [p.posicionM, p.etiqueta]), [[9, "Base (PC-R1)"]], "sin PC-R1/PC-R2 intermedios");
    CM.completarReescaneoLinealRapido(est, null, L);
    const res = CM.resumenLinealPorSegmento(est.lineal.muestras);
    assert.ok(res.I1 > 0 && res.I2 > 0 && res.I3 > 0 && res.R1 > 0 && !res.R2 && !res.R3, JSON.stringify(res));
    /* simetría: misma regla en la pista A (8,05 m) */
    assert.ok(CM.planTramos(6.5, 8.05).regreso.directo && CM.planTramos(1.0, 8.05).ida.directo);
  });

  await prueba("Paso 4 · segmentación adaptativa: ambos tramos ≥ 2,0 m → re-escaneo completo I1–I3 + R1–R3 (2,00 m exactos no es «< 2»)", () => {
    const L = 9.0;
    for (const d of [2.0, 4.5, 7.0]) {
      const r1 = PE.crear(), r2 = PE.crear(), est = CM.crearEstado(PE, SE, L);
      CM.completarCalibracionCompleta(est, r1, r2, SE, L, "B"); CM.simularLoteHasta8(est, L, r1, r2, SE);
      CM.seleccionarPorS(est, d, L, SE);
      const usosA = CM.crearAlmacenUsos(); for (let k = 0; k < 3; k++) CM.registrarUsoTemporal(usosA, "B", d);
      assert.ok(CM.fijarParadaPermanente(est, CM.crearAlmacenPF(), usosA, "B", L, SE).pf);
      const plan = CM.planTramos(d, L);
      assert.ok(!plan.reglaAplicada && !plan.ida.directo && !plan.regreso.directo, "d = " + d);
      const lin = CM.confirmarFijarYReescanear(est, L);
      assert.deepStrictEqual(lin.segmentosIda.map((x) => x.id), ["I1", "I2", "I3"]);
      assert.deepStrictEqual(lin.segmentosRegreso.map((x) => x.id), ["R1", "R2", "R3"]);
      assert.ok(lin.segmentosIda.concat(lin.segmentosRegreso).every((x) => !x.directo));
    }
    const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
    assert.ok(html.includes('id="modal-fijar-tramos"') && html.includes('id="modal-fijar-nota-umbral"') && /CM\.planTramos\(sP, L\)/.test(html), "el modal muestra cómo queda cada tramo");
    assert.ok(html.includes("la deriva odométrica es despreciable y no requiere puntos de control intermedios"), "nota técnica");
    assert.ok(/function etiquetaTramoUnico/.test(html) && /"Tramo único · "/.test(html), "etiqueta del tramo en el mapa");
    assert.ok(/avisoTramoUnico && modoLinealActivo\(\)/.test(html), "aviso breve en la barra de estado");
  });

  await prueba("Paso 4 · 3 usos como temporal: con 8/8 viajes pero < 3 usos en 4,20 m, «Fijar parada permanente» sigue bloqueado", () => {
    const L = 9.0, r1 = PE.crear(), r2 = PE.crear(), est = CM.crearEstado(PE, SE, L);
    const usos = CM.crearAlmacenUsos(), pfs = CM.crearAlmacenPF();
    CM.completarCalibracionCompleta(est, r1, r2, SE, L, "B");
    assert.strictEqual(CM.C.USOS_TEMPORAL_MIN, 3);
    CM.seleccionarPorS(est, 4.2, L, SE);
    CM.aplicarParadaDesdeSeleccion(est, "temporal", L, SE);
    /* sin 8/8: el motivo nombra ambas condiciones */
    let chk = CM.puedeFijarParada(est, usos, "B");
    assert.ok(!chk.ok && !chk.viajesOk && chk.usos === 0);
    assert.strictEqual(chk.motivo, "Viajes verificados 0/8 · Usos como temporal en 4,20 m: 0/3 · requiere mínimo 3 usos");
    CM.simularLoteHasta8(est, L, r1, r2, SE); /* el lote general no suma usos a ningún punto */
    assert.strictEqual(CM.usosTemporales(usos, "B", 4.2), 0);
    CM.registrarUsoTemporal(usos, "B", 4.2);
    chk = CM.puedeFijarParada(est, usos, "B");
    assert.ok(chk.viajesOk && !chk.usosOk && !chk.ok);
    assert.strictEqual(chk.motivo, "Faltan 2 usos como parada temporal en este punto (1/3)");
    CM.registrarUsoTemporal(usos, "B", 4.24); /* 4,24 m redondea a 4,2 m: mismo punto */
    assert.strictEqual(CM.usosTemporales(usos, "B", 4.2), 2);
    assert.strictEqual(CM.puedeFijarParada(est, usos, "B").motivo, "Falta 1 uso como parada temporal en este punto (2/3)");
    const res = CM.fijarParadaPermanente(est, pfs, usos, "B", L, SE);
    assert.strictEqual(res.pf, null, "no crea PF1 con 2/3 usos");
    assert.strictEqual(CM.listaPF(pfs, "B").length, 0);
  });

  await prueba("Paso 4 · 3 usos como temporal: al completar 3 usos en 4,20 m (con 8/8) se desbloquea y crea PF1", () => {
    const L = 9.0, r1 = PE.crear(), r2 = PE.crear(), est = CM.crearEstado(PE, SE, L);
    const usos = CM.crearAlmacenUsos(), pfs = CM.crearAlmacenPF();
    CM.completarCalibracionCompleta(est, r1, r2, SE, L, "B"); CM.simularLoteHasta8(est, L, r1, r2, SE);
    CM.seleccionarPorS(est, 4.2, L, SE);
    for (let k = 1; k <= 3; k++) assert.strictEqual(CM.registrarUsoTemporal(usos, "B", 4.2), k);
    const chk = CM.puedeFijarParada(est, usos, "B");
    assert.ok(chk.ok && chk.usos === 3 && chk.motivo === "");
    const res = CM.fijarParadaPermanente(est, pfs, usos, "B", L, SE);
    assert.ok(res.pf && res.pf.id === "PF1" && res.pf.sM === 4.2);
    assert.deepStrictEqual([est.paradaProgramada.pf, est.paradaProgramada.tipo], ["PF1", "fijada"]);
    /* los usos son por pista: 3 usos en 4,2 m de la B no habilitan 4,2 m en la A */
    assert.strictEqual(CM.usosTemporales(usos, "A", 4.2), 0);
  });

  await prueba("Paso 4 · 3 usos como temporal: un punto nuevo (1,40 m) arranca en 0/3 y sigue bloqueado hasta sumar sus 3 usos", () => {
    const L = 9.0, r1 = PE.crear(), r2 = PE.crear(), est = CM.crearEstado(PE, SE, L);
    const usos = CM.crearAlmacenUsos(), pfs = CM.crearAlmacenPF();
    CM.completarCalibracionCompleta(est, r1, r2, SE, L, "B"); CM.simularLoteHasta8(est, L, r1, r2, SE);
    for (let k = 0; k < 3; k++) CM.registrarUsoTemporal(usos, "B", 4.2);
    CM.seleccionarPorS(est, 4.2, L, SE);
    assert.strictEqual(CM.puedeFijarParada(est, usos, "B").ok, true);
    CM.seleccionarPorS(est, 1.4, L, SE); /* cambio de punto */
    let chk = CM.puedeFijarParada(est, usos, "B");
    assert.ok(!chk.ok && chk.usos === 0 && chk.faltanUsos === 3);
    assert.strictEqual(chk.motivo, "Faltan 3 usos como parada temporal en este punto (0/3)");
    for (let k = 0; k < 2; k++) CM.registrarUsoTemporal(usos, "B", 1.4);
    assert.strictEqual(CM.puedeFijarParada(est, usos, "B").ok, false, "2/3 en 1,40 m");
    CM.registrarUsoTemporal(usos, "B", 1.4);
    assert.strictEqual(CM.puedeFijarParada(est, usos, "B").ok, true, "3/3 en 1,40 m");
    const pf = CM.fijarParadaPermanente(est, pfs, usos, "B", L, SE).pf;
    assert.strictEqual(pf.id, "PF1"); assert.strictEqual(pf.sM, 1.4);
    /* la página cuenta usos al llegar a la parada temporal y con «+1 viaje»; Fijar pasa por la doble condición */
    const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
    assert.ok((html.match(/sumarUsoTemporalActivo\(\);/g) || []).length === 2, "uso al llegar a la parada temporal y con +1 viaje");
    assert.ok(/CM\.puedeFijarParada\(CM_EST, USOS_ALM, tr\.id\)\.ok/.test(html) && /CM\.fijarParadaPermanente\(CM_EST, PF_ALM, USOS_ALM, tr\.id/.test(html));
    assert.ok(html.includes('id="usos-temporal-txt"') && /\$\("btn-fijar-permanente"\)\.disabled = !chkFijar\.ok/.test(html));
  });
};
