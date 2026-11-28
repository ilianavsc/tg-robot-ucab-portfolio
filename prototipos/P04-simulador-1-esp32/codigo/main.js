// Simulador 1 + ESP32 (P04): Simulador 1 de aprendizaje progresivo con la placa ESP32 en vivo. el robot recorre una de dos pistas, en modo manual (teclado o botones
// táctiles) o con el seguidor automático, y el panel muestra los datos en vivo para compararlos.
import * as THREE from 'three';
import {SIN_WEBGL, crearAviso, vigilarContexto} from './arranque.js';
import {crearGranito} from './granito.js';
import {crearMundo} from './mundo.js';
import {R, cuentasVuelta} from './model.js';
import {GEOM, PD, crearSim, ledsEsp32} from './sim.js';
import {TOPICOS, crearPuenteMqtt} from './mqtt_puente.js';
import {IDS_PISTA, PISTAS} from './pista.js';
import {ZA, buildRobot} from './robot.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const f = (v, d = 1) => v.toFixed(d).replace('.', ',');
const sg = (v, d = 1) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(d).replace('.', ',');
const seg = (v) => (v === null || v === undefined ? '—' : `${f(v)} s`);

// Umbrales oficiales HC-SR04 y velocidad máxima (alineados con assets/js/parametros_robot.js)
const US_PARADA_CM = 20;
const US_PRECAUCION_CM = 50;
const US_MAX_CM = 80;
const VEL_MAX_MS = 0.46;
const CUENTAS_POR_METRO = cuentasVuelta() / (Math.PI * R.ruedaD);
const COL_SEG = {S1: '#38bdf8', S2: '#f59e0b', S3: '#a78bfa'};

const aviso = crearAviso();
aviso.cargando();
const canvas = $('#lienzo');
let mundo;
try {
  mundo = crearMundo(canvas);
} catch (e) {
  console.error(e);
  aviso.error(...SIN_WEBGL);
  throw e;
}
vigilarContexto(canvas, aviso);
// deja pintar el aviso antes de generar el granito (tarda un momento)
setTimeout(() => iniciar(mundo), 30);

function iniciar({renderer, scene, camera, controls, sol, pose, resize, ponerPiso, repintado}) {
  const robot = buildRobot({tz: ZA + GEOM.adelante, conos: false});
  pose.add(robot.root);
  const granitos = {};
  const sim = crearSim({
    pistaId: 'A',
    encendido: false,
    fabricaGran: (P) => {
      const g = (granitos[P.id] ||= crearGranito(P));
      ponerPiso(g.canvas, P.zona);
      return g.gran;
    },
  });
  const anim = {ang: {izq: 0, der: 0}, arm: {izq: 0, der: 0}, flow: {}, act: {}, hall: {izq: [false, false], der: [false, false]}};
  const enc = {izq: 0, der: 0};
  const us = {frenteCm: 400, atrasCm: 400, inyFrente: false, inyAtras: false, salud: 'vivo'};
  const ui = {vista: 'seguir', t: 0, teclas: new Set(), botones: new Set(), aviso: '', conexion: 'local', configurado: false, dpadDeseado: false};

  const zonaUltrasonido = (cm) => (us.salud === 'fallo' ? 'fallo' : cm < US_PARADA_CM ? 'parada' : cm <= US_PRECAUCION_CM ? 'precaucion' : 'libre');
  const urlApp = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('app') === 'true';

  // ---------------------------------------------------------------- registro del Perfil del Recorrido (estilo P05)
  const muestras = [];
  let ultimaMuestraT = -1;
  let ultimaMuestraS = -1;
  const segmentoEn = (sM, L) => (sM < L / 3 ? 'S1' : sM < (2 * L) / 3 ? 'S2' : 'S3');
  const estabilidadTcrt = (b) => {
    if (!(b[0] || b[1] || b[2] || b[3])) return 0; // sin línea
    return (b[1] || b[2]) && !b[0] && !b[3] ? 2 : 1; // 2 = centrada · 1 = corrigiendo
  };
  const fmtDistUs = (cm, iny) => (us.salud === 'fallo' ? '---' : !iny || cm >= 400 ? '> 4 m' : `${Math.round(cm)} cm`);

  const pintarPerfilSvg = () => {
    const svg = $('#perfil-svg');
    if (!svg) return;
    const L = sim.P.largoNominal || sim.P.largo || 8.05;
    const X0 = 30, X1 = 314, W = X1 - X0, TA = 12, TB = 40, PA = 54, PB = 112, CM = 200;
    const X = (sM) => X0 + Math.max(0, Math.min(1, sM / L)) * W;
    const Y = (cm) => PB - (Math.min(cm, CM) / CM) * (PB - PA);
    const alto = [0.3, 0.62, 1];
    const segs = [
      {id: 'S1', desdeM: 0, hastaM: L / 3},
      {id: 'S2', desdeM: L / 3, hastaM: (2 * L) / 3},
      {id: 'S3', desdeM: (2 * L) / 3, hastaM: L},
    ];
    const out = [];
    out.push(`<rect x="${X0}" y="${TA}" width="${W}" height="${TB - TA}" fill="#18263d" rx="3"/>`);
    out.push(`<rect x="${X0}" y="${PA}" width="${W}" height="${PB - PA}" fill="#18263d" rx="3"/>`);
    for (const sgItem of segs) {
      const col = COL_SEG[sgItem.id];
      out.push(`<rect x="${X(sgItem.desdeM).toFixed(1)}" y="${PA}" width="${(X(sgItem.hastaM) - X(sgItem.desdeM)).toFixed(1)}" height="${PB - PA}" fill="${col}" fill-opacity="0.1"/>`);
      out.push(`<text x="${((X(sgItem.desdeM) + X(sgItem.hastaM)) / 2).toFixed(1)}" y="${PB + 9}" fill="${col}" font-size="8" text-anchor="middle" font-weight="700">${sgItem.id}</text>`);
      if (sgItem.hastaM < L - 1e-6) {
        out.push(`<line x1="${X(sgItem.hastaM).toFixed(1)}" x2="${X(sgItem.hastaM).toFixed(1)}" y1="${TA - 2}" y2="${PB}" stroke="${col}" stroke-width="1"/>`);
      }
    }
    for (let i = 0; i < muestras.length; i++) {
      const m = muestras[i];
      const sIni = m.s_m;
      const sFin = i + 1 < muestras.length && muestras[i + 1].s_m >= sIni ? muestras[i + 1].s_m : sIni + 0.12;
      const e = estabilidadTcrt(m.tcrt);
      const h = (TB - TA) * alto[e];
      const col = COL_SEG[m.seg] || '#38bdf8';
      out.push(`<rect x="${X(sIni).toFixed(1)}" y="${(TB - h).toFixed(1)}" width="${Math.max(2, X(sFin) - X(sIni) - 0.5).toFixed(1)}" height="${h.toFixed(1)}" fill="${col}"${e < 2 ? ' fill-opacity="0.55"' : ''}/>`);
    }
    if (muestras.length > 1) {
      out.push(`<polyline fill="none" stroke="#94a3b8" stroke-width="1.5" points="${muestras.map((m) => `${X(m.s_m).toFixed(1)},${Y(m.atras_cm).toFixed(1)}`).join(' ')}"/>`);
    }
    for (const m of muestras) {
      const col = COL_SEG[m.seg] || '#38bdf8';
      if (m.frente_cm === null) {
        out.push(`<circle cx="${X(m.s_m).toFixed(1)}" cy="${PA + 3}" r="2.2" fill="none" stroke="${col}" stroke-width="1"/>`);
      } else {
        out.push(`<circle cx="${X(m.s_m).toFixed(1)}" cy="${Y(m.frente_cm).toFixed(1)}" r="2.4" fill="${col}"/>`);
      }
    }
    out.push(`<text x="2" y="${(TA + TB) / 2 + 3}" fill="#94a3b8" font-size="8">TCRT</text>`);
    out.push(`<text x="2" y="${PA + 6}" fill="#94a3b8" font-size="7.5">200+</text><text x="2" y="${PB}" fill="#94a3b8" font-size="7.5">0 cm</text>`);
    out.push(`<text x="2" y="${(PA + PB) / 2 + 3}" fill="#94a3b8" font-size="7.5">pared</text>`);
    out.push(`<text x="${X0}" y="${PB + 9}" fill="#94a3b8" font-size="8">0 m</text><text x="${X1}" y="${PB + 9}" fill="#94a3b8" font-size="8" text-anchor="end">${f(L, 2)} m</text>`);
    if (!muestras.length) {
      out.push(`<text x="${X0 + W / 2}" y="${(PA + PB) / 2 + 3}" fill="#94a3b8" font-size="9" text-anchor="middle">sin muestras todavía</text>`);
    }
    svg.innerHTML = out.join('');
    ponTexto($('#perfil-conteo'), `${muestras.length} ${muestras.length === 1 ? 'muestra' : 'muestras'}`);
  };

  const pintarTablaMuestras = () => {
    const tbody = $('#tabla-muestras tbody');
    if (!tbody) return;
    if (!muestras.length) {
      tbody.innerHTML = '<tr><td colspan="9">Sin muestras todavía · pulsa ⚡ Encender para registrar</td></tr>';
      return;
    }
    tbody.innerHTML = muestras
      .slice(-40)
      .reverse()
      .map(
        (m, idx) =>
          `<tr><td>${muestras.length - idx}</td><td>${f(m.t_s, 1)}</td><td>${f(m.s_m, 2)}</td><td>${m.seg}</td><td>${m.tcrt.join('')}</td><td>${sg(m.e_mm, 1)}</td><td>${f(m.v_ms, 2)}</td><td>${m.frente_cm === null ? '> 4 m' : `${Math.round(m.frente_cm)} cm`}</td><td>${Math.round(m.atras_cm)} cm</td></tr>`
      )
      .join('');
  };

  const registrarMuestraRecorrido = (forzar = false) => {
    const L = sim.lectura();
    const largo = L.largo || 8.05;
    if (!forzar && ultimaMuestraT >= 0 && sim.t - ultimaMuestraT < 0.6 && Math.abs(L.progresoM - ultimaMuestraS) < 0.25) return;
    ultimaMuestraT = sim.t;
    ultimaMuestraS = L.progresoM;
    // Distancia de referencia a pared (si no hay obstáculo inyectado, referencia limpia de pasillo ~150-175 cm)
    const refAtras = us.inyAtras ? us.atrasCm : Math.round(155 + 15 * Math.sin(L.progresoM * 1.1));
    const refFrente = us.salud === 'fallo' ? null : us.inyFrente ? us.frenteCm : Math.round(150 + 20 * Math.cos(L.progresoM * 0.9));
    muestras.push({
      t_s: sim.t,
      s_m: L.progresoM,
      seg: segmentoEn(L.progresoM, largo),
      tcrt: L.bin.slice(),
      e_mm: L.eMedido,
      v_ms: Math.abs(L.v),
      frente_cm: refFrente,
      atras_cm: refAtras,
    });
    if (muestras.length > 180) muestras.shift();
    pintarPerfilSvg();
    if ($('#modal-datos-exactos')?.open) pintarTablaMuestras();
  };

  const limpiarPerfilRecorrido = () => {
    muestras.length = 0;
    ultimaMuestraT = -1;
    ultimaMuestraS = -1;
    pintarPerfilSvg();
    pintarTablaMuestras();
  };

  // ---------------------------------------------------------------- traza de eventos MQTT
  const logMqtt = [];
  let ultimaAlertaPayload = null;
  const registrarEventoMqtt = (texto, qos = '') => {
    const hora = new Date().toLocaleTimeString('es-VE', {hour12: false});
    const pref = qos ? `[${qos}] ` : '';
    logMqtt.unshift(`${hora} · ${pref}${texto}`);
    if (logMqtt.length > 18) logMqtt.length = 18;
    const ul = $('#log-mqtt');
    if (ul) ul.innerHTML = logMqtt.map((item) => `<li>${item}</li>`).join('');
  };

  // ---------------------------------------------------------------- cámara
  const yaw = new THREE.Vector3(0, 1, 0);
  const VISTAS = {
    seguir: {nombre: 'Seguir', off: new THREE.Vector3(-0.22, 0.5, -0.8), alto: 0.04},
    cenital: {nombre: 'Cenital', off: new THREE.Vector3(0, 1.35, -0.3), alto: 0.0},
    general: {nombre: 'Panorámica'},
  };
  let tween = null;
  let thPrev = 0;
  const objetivo = (v) => {
    if (v === 'general') {
      const z = sim.P.zona;
      const ancho = sim.pistaId === 'B' ? 4.4 : 3.5;
      const util = canvas.clientWidth >= 900 ? 0.54 : 1;
      const vert = ((ancho / 2 / Math.tan((camera.fov * Math.PI) / 360)) / Math.min(1, camera.aspect) / util) * 0.85;
      return {pos: new THREE.Vector3(0, Math.max(1.8, vert * 0.85), Math.max(1.2, vert * 0.55)), tgt: new THREE.Vector3(z.x0 + z.ancho / 2, 0, 0)};
    }
    const c = VISTAS[v];
    const k = canvas.clientWidth < 640 ? 1.25 : 1;
    const tgt = new THREE.Vector3(sim.eje.x, c.alto, sim.eje.z);
    return {pos: c.off.clone().multiplyScalar(k).applyAxisAngle(yaw, sim.eje.th).add(tgt), tgt};
  };
  const irA = (v, instantaneo = false) => {
    ui.vista = v;
    $('#b-vista').innerHTML = `<span class="largo">Vista: </span>${VISTAS[v].nombre}`;
    controls.enablePan = v === 'general';
    controls.minDistance = v === 'general' ? 1 : 0.3;
    controls.maxDistance = v === 'general' ? 9 : 3.5;
    thPrev = sim.eje.th;
    if (instantaneo) {
      const o = objetivo(v);
      camera.position.copy(o.pos);
      controls.target.copy(o.tgt);
      tween = null;
    } else tween = {t: 0, p0: camera.position.clone(), t0: controls.target.clone()};
  };
  const avanzaTween = (dt) => {
    tween.t = Math.min(1, tween.t + dt / 0.8);
    const e = tween.t * tween.t * (3 - 2 * tween.t);
    const o = objetivo(ui.vista);
    camera.position.lerpVectors(tween.p0, o.pos, e);
    controls.target.lerpVectors(tween.t0, o.tgt, e);
    if (tween.t >= 1) tween = null;
  };
  const seguirCamara = (dt) => {
    let dth = sim.eje.th - thPrev;
    thPrev = sim.eje.th;
    if (ui.vista === 'general') {
      if (tween) avanzaTween(dt);
      return;
    }
    if (dth > Math.PI) dth -= 2 * Math.PI;
    if (dth < -Math.PI) dth += 2 * Math.PI;
    if (tween) return avanzaTween(dt);
    const off = camera.position.clone().sub(controls.target).applyAxisAngle(yaw, dth);
    controls.target.set(sim.eje.x, VISTAS[ui.vista].alto, sim.eje.z);
    camera.position.copy(controls.target).add(off);
  };
  const desplazaVista = () => {
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    if (W < 900) camera.setViewOffset(W, H, 0, Math.round(H * 0.13), W, H);
    else camera.setViewOffset(W, H, Math.round(Math.min(278, W * 0.23)), 0, W, H);
    camera.updateProjectionMatrix();
  };

  // ---------------------------------------------------------------- entrada: teclado y botones táctiles
  const MAPA = {KeyW: 'arriba', ArrowUp: 'arriba', KeyS: 'abajo', ArrowDown: 'abajo', KeyA: 'izq', ArrowLeft: 'izq', KeyD: 'der', ArrowRight: 'der', Space: 'stop'};
  const activo = (k) => ui.teclas.has(k) || ui.botones.has(k);
  const aplicaEntrada = () => {
    const E = sim.entrada;
    const bloqFrente = us.salud === 'fallo' || (us.inyFrente && us.frenteCm < US_PARADA_CM);
    const bloqAtras = us.inyAtras && us.atrasCm < US_PARADA_CM;
    const fCmd = (activo('arriba') ? 1 : 0) - (activo('abajo') ? 1 : 0);
    E.f = bloqFrente && fCmd > 0 ? 0 : bloqAtras && fCmd < 0 ? 0 : fCmd;
    E.t = (activo('izq') ? 1 : 0) - (activo('der') ? 1 : 0);
    E.freno = activo('stop') || (bloqFrente && E.f >= 0 && E.t === 0);
    $$('[data-dp]').forEach((b) => b.classList.toggle('on', activo(b.dataset.dp)));
  };
  const tomaControl = () => {
    mqtt.cancelarRemoto();
    if (sim.modo === 'auto') ponModo('manual', 'Control manual: tomaste el mando');
  };
  const menuInicio = $('#menu-inicio');
  const modalDatos = $('#modal-datos-exactos');
  addEventListener('keydown', (e) => {
    if (menuInicio.open || modalDatos?.open || ui.conexion === 'app') return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'KeyR' && !e.repeat) return reiniciar();
    if (e.code === 'KeyM' && !e.repeat) return ponModo(sim.modo === 'auto' ? 'manual' : 'auto');
    if (!sim.encendido) return;
    const k = MAPA[e.code];
    if (!k) return;
    e.preventDefault();
    if (!ui.teclas.has(k)) {
      ui.teclas.add(k);
      tomaControl();
      aplicaEntrada();
    }
  });
  addEventListener('keyup', (e) => {
    const k = MAPA[e.code];
    if (!k) return;
    e.preventDefault();
    ui.teclas.delete(k);
    aplicaEntrada();
  });
  const soltarTodo = () => {
    ui.teclas.clear();
    ui.botones.clear();
    aplicaEntrada();
  };
  addEventListener('blur', soltarTodo);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) soltarTodo();
    sincronizaCicloRadar();
  });

  // D-Pad: clic sostenido (pointer), y touchstart/touchend como respaldo.
  const pulsa = (k) => {
    if (ui.conexion === 'app' || !sim.encendido) return;
    if (ui.botones.has(k)) return;
    ui.botones.add(k);
    tomaControl();
    aplicaEntrada();
  };
  const suelta = (k) => {
    if (!ui.botones.delete(k)) return;
    aplicaEntrada();
  };
  $$('[data-dp]').forEach((b) => {
    const k = b.dataset.dp;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try {
        b.setPointerCapture(e.pointerId);
      } catch {
        /* el navegador no lo permite */
      }
      pulsa(k);
    });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture', 'pointerleave']) b.addEventListener(ev, () => suelta(k));
    b.addEventListener('touchstart', (e) => {
      e.preventDefault();
      pulsa(k);
    }, {passive: false});
    for (const ev of ['touchend', 'touchcancel']) b.addEventListener(ev, (e) => {
      e.preventDefault();
      suelta(k);
    }, {passive: false});
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    b.addEventListener('keydown', (e) => {
      if (e.code === 'Enter') e.preventDefault();
    });
  });

  // ---------------------------------------------------------------- puente MQTT (App ↔ P04)
  const placaMqtt = $('#placa-mqtt');
  const bMqtt = $('#b-mqtt');
  const mqttDot = $('#mqtt-dot');
  const mqttEstEl = $('#mqtt-estado');
  const mpuEstEl = $('#mpu-estado');
  const bMpuRecuperar = $('#b-mpu-recuperar');
  let seqUiCapa3 = 0;
  const pulsarLedTx = () => {
    const el = $('#led-tx');
    if (!el) return;
    el.classList.remove('pulso');
    void el.offsetWidth;
    el.classList.add('pulso');
  };
  let mqtt;
  const ponTexto = (el, txt) => {
    if (el && el.textContent !== txt) el.textContent = txt;
  };
  const sincronizaBarraMqtt = () => {
    if (!placaMqtt || !mqtt) return;
    const mostrar = urlApp || ui.conexion === 'app' || mqtt.conectado || mqtt.estado === 'conectando';
    placaMqtt.hidden = !mostrar;
    const bCfgMqtt = $('#b-cfg-mqtt');
    if (bCfgMqtt) {
      bCfgMqtt.textContent = mqtt.conectado || mqtt.estado === 'conectando'
        ? '🔌 Desconectar App (MQTT)'
        : '🔗 Conectar con la App (MQTT)';
    }
  };
  const actualizaMpuUi = () => {
    if (!mpuEstEl || !mqtt) return;
    const st = mqtt.capa3.estado_ruta;
    const bloq = mqtt.movimientoBloqueado;
    mpuEstEl.setAttribute('data-bloq', bloq ? '1' : '0');
    ponTexto($('#v-pitch-roll'), `${f(mqtt.capa3.pitch, 1)}° · ${f(mqtt.capa3.roll, 1)}°`);
    ponTexto($('#v-acel'), `${f(mqtt.capa3.acel_g, 2)} g`);
    if (st === 'ERROR_SEGURIDAD') {
      ponTexto(mpuEstEl, `BLOQ · ${String(mqtt.capa3.alerta_mpu || 'alerta').toUpperCase()}`);
      if (bMpuRecuperar) {
        bMpuRecuperar.hidden = false;
        ponTexto(bMpuRecuperar, 'Recuperación manual');
      }
      actualizaModoTxt(`Seguridad MPU-6050 (${mqtt.capa3.alerta_mpu || 'alerta'}): movimiento bloqueado`);
    } else if (st === 'RECUPERACION_MANUAL') {
      ponTexto(mpuEstEl, 'RECUPERACIÓN');
      if (bMpuRecuperar) {
        bMpuRecuperar.hidden = false;
        ponTexto(bMpuRecuperar, 'Confirmar y reanudar');
      }
      actualizaModoTxt('Recuperación manual activa: confirma para desbloquear movimiento');
    } else {
      ponTexto(mpuEstEl, 'ESTABLE');
      if (bMpuRecuperar) bMpuRecuperar.hidden = true;
    }
    dibujarImu();
    actualizaDetallesJson();
  };
  mqtt = crearPuenteMqtt({
    sim,
    alModo: (m, txt) => ponModo(m, txt),
    alTx: pulsarLedTx,
    alEstado: ({estado: est, broker, detalle}) => {
      mqttDot.className = 'mqtt-dot' + (est === 'desconectado' ? '' : ' ' + est);
      if (est === 'conectado') {
        ponTexto(mqttEstEl, `Conectado · ${broker.nombre}`);
        ponTexto(bMqtt, 'Desconectar');
        bMqtt.setAttribute('aria-pressed', 'true');
      } else if (est === 'conectando') {
        ponTexto(mqttEstEl, `Conectando · ${broker.nombre}…`);
        ponTexto(bMqtt, 'Cancelar');
        bMqtt.setAttribute('aria-pressed', 'true');
      } else {
        ponTexto(mqttEstEl, 'Desconectado');
        ponTexto(bMqtt, 'Conectar App');
        bMqtt.setAttribute('aria-pressed', 'false');
      }
      sincronizaBarraMqtt();
      if (detalle) registrarEventoMqtt(detalle, est === 'conectado' ? 'MQTT' : '');
      actualizaMpuUi();
    },
  });
  bMqtt.addEventListener('click', () => mqtt.alternar());
  $$('[data-mpu]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tipo = btn.getAttribute('data-mpu');
      const res = mqtt.dispararAlertaInercial(tipo);
      if (res && res.ok) {
        ultimaAlertaPayload = res.alerta;
        registrarEventoMqtt(`${TOPICOS.alertas} (${tipo})`, 'QoS 2');
      }
      actualizaMpuUi();
    });
  });
  const recuperarMpu = () => {
    seqUiCapa3 += 1;
    if (mqtt.capa3.estado_ruta === 'ERROR_SEGURIDAD') {
      mqtt.recibirRutaEscaneo({
        accion: 'recuperacion_manual',
        message_id: `p04-ui-rec-${Date.now()}-${seqUiCapa3}`,
        sequence: seqUiCapa3,
        schema_version: '2.0.0',
      });
      registrarEventoMqtt('recuperacion_manual solicitada', 'QoS 1');
    } else if (mqtt.capa3.estado_ruta === 'RECUPERACION_MANUAL') {
      mqtt.recibirRutaEscaneo({
        accion: 'reanudar_operacion',
        message_id: `p04-ui-res-${Date.now()}-${seqUiCapa3}`,
        sequence: seqUiCapa3,
        schema_version: '2.0.0',
      });
      ultimaAlertaPayload = null;
      registrarEventoMqtt('reanudar_operacion confirmada', 'QoS 1');
    }
    actualizaMpuUi();
  };
  if (bMpuRecuperar) bMpuRecuperar.addEventListener('click', recuperarMpu);
  $('#b-mpu-normal')?.addEventListener('click', () => {
    if (mqtt.capa3.estado_ruta === 'ERROR_SEGURIDAD') {
      recuperarMpu();
      recuperarMpu();
    } else if (mqtt.capa3.estado_ruta === 'RECUPERACION_MANUAL') {
      recuperarMpu();
    } else {
      mqtt.capa3.pitch = 0;
      mqtt.capa3.roll = 0;
      mqtt.capa3.acel_g = 1.0;
      mqtt.capa3.alerta_mpu = null;
      actualizaMpuUi();
    }
  });

  // ---------------------------------------------------------------- Radar dual 360° adaptado de P02 + ciclo de vida
  // Radar ultrasónico adaptado de P02 - TG Robot UCAB 2026
  const radarCard = $('#sensor-hcsr04');
  const radarCanvas = $('#p04-canvas-radar');
  let radarSweep = 0;
  let radarDir = 1;
  let radarVisible = true;
  let radarRaf = null;
  let radarUltimo = 0;

  function prepararLienzo(c, wDef, hDef) {
    if (!c) return null;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    const w = c.clientWidth || c.width || wDef;
    const h = c.clientHeight || c.height || hDef;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = Math.round(w * dpr);
    const H = Math.round(h * dpr);
    if (c.clientWidth && (c.width !== W || c.height !== H)) {
      c.width = W;
      c.height = H;
    }
    ctx.setTransform(c.clientWidth ? dpr : 1, 0, 0, c.clientWidth ? dpr : 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return {ctx, w, h};
  }

  function dibujarRadarP02() {
    const L = prepararLienzo(radarCanvas, 236, 148);
    if (!L) return;
    const {ctx, w, h} = L;
    const fallo = us.salud === 'fallo';
    const dF = us.inyFrente ? us.frenteCm : 400;
    const dR = us.inyAtras ? us.atrasCm : 400;
    const zF = zonaUltrasonido(dF);
    const zR = zonaUltrasonido(dR);
    const colZona = (z) => (z === 'parada' || z === 'fallo' ? '#EF4444' : z === 'precaucion' ? '#F59E0B' : '#00F2FE');
    const fillZona = (z) => (z === 'parada' || z === 'fallo' ? 'rgba(239,68,68,0.22)' : z === 'precaucion' ? 'rgba(245,158,11,0.16)' : 'rgba(0,242,254,0.12)');

    const cx = w / 2;
    const cy = h / 2;
    const maxR = Math.min(w * 0.41, h * 0.43);

    // Anillos concéntricos completos 360° (20 / 50 / 80 cm)
    ctx.lineWidth = 1;
    ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    [[20, 'rgba(239,68,68,0.52)'], [50, 'rgba(245,158,11,0.45)'], [80, 'rgba(0,242,254,0.3)']].forEach(([cm, col]) => {
      const r = maxR * (cm / US_MAX_CM);
      ctx.beginPath();
      ctx.strokeStyle = col;
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#849495';
      ctx.fillText(String(cm), cx + r + 3, cy + 3);
    });

    // Línea divisoria horizontal (frente / atrás)
    ctx.strokeStyle = 'rgba(132,148,149,0.28)';
    ctx.beginPath();
    ctx.moveTo(cx - maxR - 8, cy);
    ctx.lineTo(cx + maxR + 8, cy);
    ctx.stroke();

    // Etiquetas FRENTE ▲ / ATRÁS ▼
    ctx.fillStyle = '#849495';
    ctx.font = '700 8.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.fillText('FRENTE ▲', 7, 13);
    ctx.fillText('ATRÁS ▼', 7, h - 6);

    const dibujaSector = (dirSign, dCm, z) => {
      const baseAng = dirSign < 0 ? -Math.PI / 2 : Math.PI / 2;
      const ab = (28 * Math.PI) / 180;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, maxR, baseAng - ab, baseAng + ab, false);
      ctx.closePath();
      ctx.fillStyle = fillZona(z);
      ctx.fill();
      if (fallo) return;
      const col = colZona(z);
      const sw = baseAng + (dirSign < 0 ? radarSweep : -radarSweep);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(sw) * maxR, cy + Math.sin(sw) * maxR);
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      if (Number.isFinite(dCm) && dCm <= US_MAX_CM) {
        const r = Math.max(6, (dCm / US_MAX_CM) * maxR);
        const ey = cy + dirSign * r;
        ctx.beginPath();
        ctx.arc(cx, ey, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(cx, ey, 8.5, 0, Math.PI * 2);
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    };

    dibujaSector(-1, dF, zF); // Superior: frontal
    dibujaSector(1, dR, zR);  // Inferior: trasero

    // Chasis central del robot
    ctx.fillStyle = '#181C22';
    ctx.strokeStyle = '#E0FDFF';
    ctx.lineWidth = 1.5;
    ctx.fillRect(cx - 10, cy - 7, 20, 14);
    ctx.strokeRect(cx - 10, cy - 7, 20, 14);

    if (fallo) {
      ctx.fillStyle = '#F87171';
      ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('SIN ECO · FALLO', cx, cy - 16);
      ctx.textAlign = 'left';
    }
  }

  const detenerRadar = () => {
    if (radarRaf !== null) {
      cancelAnimationFrame(radarRaf);
      radarRaf = null;
    }
  };
  const pasoRadar = (ahora) => {
    radarRaf = null;
    if (!radarVisible || document.hidden || (!sim.encendido && !us.inyFrente && !us.inyAtras)) return;
    if (ahora - radarUltimo >= 60) {
      radarUltimo = ahora;
      radarSweep += radarDir * 0.045;
      if (radarSweep > 0.44) { radarSweep = 0.44; radarDir = -1; }
      if (radarSweep < -0.44) { radarSweep = -0.44; radarDir = 1; }
      dibujarRadarP02();
    }
    radarRaf = requestAnimationFrame(pasoRadar);
  };
  const sincronizaCicloRadar = () => {
    const debeCorrer = radarVisible && !document.hidden && (sim.encendido || us.inyFrente || us.inyAtras);
    if (debeCorrer && radarRaf === null) {
      radarUltimo = performance.now();
      radarRaf = requestAnimationFrame(pasoRadar);
    } else if (!debeCorrer) {
      detenerRadar();
    }
  };
  let radarObs = null;
  if (typeof IntersectionObserver !== 'undefined' && radarCard) {
    radarObs = new IntersectionObserver((entries) => {
      radarVisible = Boolean(entries[0]?.isIntersecting);
      if (radarVisible) dibujarRadarP02();
      sincronizaCicloRadar();
    }, {threshold: 0.05});
    radarObs.observe(radarCard);
  }
  const limpiarRecursos = () => {
    detenerRadar();
    if (radarObs) {
      radarObs.disconnect();
      radarObs = null;
    }
  };
  // Limpieza al salir de la página (pagehide es el reemplazo moderno de unload sin violar Permissions Policy)
  addEventListener('pagehide', limpiarRecursos);

  // ---------------------------------------------------------------- HC-SR04P controles duales (Frente, Atrás + Vivo/OK/Aviso/Fallo)
  const inUsF = $('#in-us-frente');
  const inUsR = $('#in-us-atras');
  const lblUsF = $('#lbl-us-frente');
  const lblUsR = $('#lbl-us-atras');
  const actualizaUsUi = () => {
    const zF = zonaUltrasonido(us.inyFrente ? us.frenteCm : 400);
    const zR = zonaUltrasonido(us.inyAtras ? us.atrasCm : 400);
    const zMax = us.salud === 'fallo' ? 'fallo' : (zF === 'parada' || zR === 'parada') ? 'parada' : (zF === 'precaucion' || zR === 'precaucion') ? 'precaucion' : 'libre';
    const badge = $('#us-badge');
    if (badge) {
      badge.dataset.zona = zMax;
      ponTexto(badge, zMax === 'fallo' ? 'FALLO' : zMax === 'parada' ? 'ALERTA' : zMax === 'precaucion' ? 'PRECAUCIÓN' : 'DESPEJADO');
    }
    ponTexto($('#v-us-frente'), fmtDistUs(us.frenteCm, us.inyFrente));
    ponTexto($('#v-us-atras'), fmtDistUs(us.atrasCm, us.inyAtras));
    ponTexto(lblUsF, us.inyFrente ? `${us.frenteCm} cm` : 'Vivo');
    ponTexto(lblUsR, us.inyAtras ? `${us.atrasCm} cm` : 'Vivo');
    $$('[data-us-st]').forEach((b) => b.classList.toggle('activo', b.dataset.usSt === us.salud));
    dibujarRadarP02();
    sincronizaCicloRadar();
  };
  if (inUsF) {
    inUsF.addEventListener('input', (e) => {
      us.inyFrente = true;
      us.frenteCm = Number(e.target.value);
      us.salud = us.frenteCm < US_PARADA_CM ? 'aviso' : 'ok';
      aplicaEntrada();
      actualizaUsUi();
      if (us.frenteCm < US_PARADA_CM) {
        actualizaModoTxt(`HC-SR04P frontal (${us.frenteCm} cm < ${US_PARADA_CM} cm): parada de seguridad`);
        registrarEventoMqtt(`HC-SR04P obstáculo frontal ${us.frenteCm} cm (parada)`, 'QoS 0');
      } else actualizaModoTxt();
      actualizaDetallesJson();
      solicitarCuadro();
    });
  }
  if (inUsR) {
    inUsR.addEventListener('input', (e) => {
      us.inyAtras = true;
      us.atrasCm = Number(e.target.value);
      if (us.salud === 'fallo' || us.salud === 'vivo') us.salud = us.atrasCm < US_PARADA_CM ? 'aviso' : 'ok';
      aplicaEntrada();
      actualizaUsUi();
      actualizaDetallesJson();
      solicitarCuadro();
    });
  }
  $$('[data-us-st]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const st = btn.dataset.usSt;
      us.salud = st;
      if (st === 'vivo' || st === 'ok') {
        us.inyFrente = false;
        us.inyAtras = false;
        us.frenteCm = 400;
        us.atrasCm = 400;
        if (inUsF) inUsF.value = '80';
        if (inUsR) inUsR.value = '80';
      } else if (st === 'aviso') {
        us.inyFrente = true;
        us.frenteCm = 35;
        if (inUsF) inUsF.value = '35';
      }
      aplicaEntrada();
      actualizaUsUi();
      actualizaModoTxt();
      actualizaDetallesJson();
      solicitarCuadro();
    });
  });

  // ---------------------------------------------------------------- Canvas Velocímetro & IMU circular
  const velCanvas = $('#p04-canvas-vel');
  const imuCanvas = $('#p04-canvas-imu');
  function dibujarVelocimetro(vMs) {
    const L = prepararLienzo(velCanvas, 124, 68);
    if (!L) return;
    const {ctx, w, h} = L;
    const cx = w / 2;
    const cy = h - 12;
    const r = Math.min(w * 0.37, h - 24);
    const ratio = Math.min(1, Math.max(0, Math.abs(vMs) / VEL_MAX_MS));
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, r, Math.PI, 0, false);
    ctx.strokeStyle = '#263449';
    ctx.lineWidth = 7;
    ctx.stroke();
    if (ratio > 0.005) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, Math.PI, Math.PI + ratio * Math.PI, false);
      ctx.strokeStyle = vMs < 0 ? '#F59E0B' : '#00F2FE';
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
    ctx.fillStyle = '#849495';
    ctx.font = '8.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('0', cx - r, cy + 10);
    ctx.fillText('0.23', cx, cy - r - 4);
    ctx.fillText('0.46', cx + r, cy + 10);
    const ang = Math.PI + ratio * Math.PI;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(ang) * (r - 8), cy + Math.sin(ang) * (r - 8));
    ctx.strokeStyle = '#E0FDFF';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = '#00F2FE';
    ctx.fill();
  }
  function dibujarImu() {
    const L = prepararLienzo(imuCanvas, 64, 64);
    if (!L) return;
    const {ctx, w, h} = L;
    const cx = w / 2;
    const cy = h / 2;
    const rad = Math.min(w, h) / 2 - 4;
    const bloq = mqtt && mqtt.movimientoBloqueado;
    const col = bloq ? '#EF4444' : '#00F2FE';
    const pitch = mqtt ? mqtt.capa3.pitch : 0;
    const roll = mqtt ? mqtt.capa3.roll : 0;

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.clip();
    ctx.translate(cx, cy);
    ctx.rotate((-roll * Math.PI) / 180);
    const off = (Math.max(-45, Math.min(45, pitch)) / 45) * rad;
    ctx.fillStyle = 'rgba(0,242,254,0.10)';
    ctx.fillRect(-rad * 2, -rad * 2, rad * 4, rad * 2 + off);
    ctx.fillStyle = 'rgba(132,148,149,0.18)';
    ctx.fillRect(-rad * 2, off, rad * 4, rad * 2);
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-rad * 2, off);
    ctx.lineTo(rad * 2, off);
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = col;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 7.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('IDA 0°', cx, 12);
    ctx.fillText('180°', cx, h - 5);
    ctx.strokeStyle = '#E0FDFF';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - rad * 0.42, cy);
    ctx.lineTo(cx - rad * 0.12, cy);
    ctx.lineTo(cx, cy + rad * 0.12);
    ctx.lineTo(cx + rad * 0.12, cy);
    ctx.lineTo(cx + rad * 0.42, cy);
    ctx.stroke();
  }

  const inConsigna = $('#in-consigna');
  const lblConsigna = $('#lbl-consigna');
  if (inConsigna) {
    inConsigna.addEventListener('input', (e) => {
      const vObj = Number(e.target.value);
      ponTexto(lblConsigna, `${f(vObj, 2)} m/s`);
      sim.pd.base = Math.min(1, Math.max(0.4, (vObj / VEL_MAX_MS) * PD.base));
      const ajBase = $('[data-aj="base"]');
      if (ajBase) ajBase.value = String(sim.pd.base);
      pintaAj();
    });
  }

  // ---------------------------------------------------------------- botones de la barra, perfil y menú engranaje (⚙)
  const bEncender = $('#b-encender');
  const encenderTxt = $('#encender-txt');
  const dpad = $('#dpad');
  const bDpad = $('#b-dpad');
  const bConfig = $('#b-config');
  const menuConfig = $('#menu-config');
  const esTactilOAngosto = () => matchMedia('(pointer:coarse)').matches || innerWidth < 900;
  ui.dpadDeseado = esTactilOAngosto();
  const sincronizaDpad = () => {
    if (ui.conexion === 'app') {
      dpad.hidden = true;
      dpad.classList.add('oculto');
      bDpad.hidden = true;
      bDpad.setAttribute('aria-pressed', 'false');
      return;
    }
    dpad.hidden = false;
    bDpad.hidden = false;
    const mostrar = esTactilOAngosto() || ui.dpadDeseado;
    dpad.classList.toggle('oculto', !mostrar);
    bDpad.setAttribute('aria-pressed', String(mostrar));
    $$('[data-dp]').forEach((b) => (b.disabled = !sim.encendido));
  };

  const actualizaModoTxt = (texto = '') => {
    if (texto) {
      $('#modo-txt').textContent = texto;
      return;
    }
    const base = !sim.encendido
      ? 'Robot detenido · pulsa ⚡ Encender para iniciar'
      : ui.conexion === 'app'
        ? 'Modo App (MQTT): control remoto desde la App'
        : sim.modo === 'auto'
          ? 'Seguidor automático: el robot sigue la línea TCRT5000'
          : 'Modo manual: W A S D o flechas · Espacio frena';
    $('#modo-txt').textContent = base;
  };
  const ponEncendido = (activo) => {
    const on = Boolean(activo);
    if (on) sim.encender();
    else sim.detener();
    document.body.dataset.encendido = on ? '1' : '0';
    bEncender.setAttribute('aria-pressed', String(on));
    encenderTxt.textContent = on ? '⏹ Detener' : '⚡ Encender';
    const badgeMis = $('#badge-mision');
    if (badgeMis) {
      badgeMis.dataset.on = on ? '1' : '0';
      ponTexto(badgeMis, on ? (sim.modo === 'auto' ? 'AUTO' : 'MANUAL') : 'DETENIDO');
    }
    sincronizaDpad();
    sincronizaCicloRadar();
    if (!on) {
      soltarTodo();
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      renderizarCuadro(0);
    } else {
      registrarMuestraRecorrido(true);
      if (mqtt.conectado) mqtt.publicarTelemetria();
      solicitarCuadro();
    }
    actualizaModoTxt();
    pintaPlaca(0);
    refresca();
    pintaMinimapa();
  };
  const ponConexion = (tipo) => {
    const modo = tipo === 'app' ? 'app' : 'local';
    ui.conexion = modo;
    document.body.dataset.conexion = modo;
    sincronizaDpad();
    if (modo === 'app') {
      soltarTodo();
      mqtt.conectar();
    } else {
      mqtt.desconectar();
    }
    sincronizaBarraMqtt();
    actualizaModoTxt();
  };
  const ponModo = (m, texto = '') => {
    sim.setModo(m);
    $$('[data-modo]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.modo === m)));
    document.body.dataset.modo = m;
    const badgeMis = $('#badge-mision');
    if (badgeMis && sim.encendido) ponTexto(badgeMis, m === 'auto' ? 'AUTO' : 'MANUAL');
    actualizaModoTxt(texto);
  };
  const ponPista = (id) => {
    soltarTodo();
    sim.setPista(id);
    enc.izq = 0;
    enc.der = 0;
    limpiarPerfilRecorrido();
    $$('[data-pista]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.pista === id)));
    $('#pista-desc').textContent = PISTAS[id].descripcion;
    construyeBarra();
    actualizaLeyendaMinimapa();
    irA(ui.vista, true);
    pintaPlaca(0);
    refresca();
    pintaMinimapa();
    solicitarCuadro();
  };
  const reiniciar = () => {
    mqtt.cancelarRemoto();
    soltarTodo();
    sim.reiniciar();
    enc.izq = 0;
    enc.der = 0;
    limpiarPerfilRecorrido();
    irA(ui.vista, true);
    pintaPlaca(0);
    refresca();
    pintaMinimapa();
    solicitarCuadro();
  };
  bEncender.addEventListener('click', () => ponEncendido(!sim.encendido));
  $$('[data-modo]').forEach((b) =>
    b.addEventListener('click', () => {
      mqtt.cancelarRemoto();
      ponModo(b.dataset.modo);
    })
  );
  $$('[data-pista]').forEach((b) => b.addEventListener('click', () => ponPista(b.dataset.pista)));
  $('#b-reiniciar').addEventListener('click', reiniciar);
  $('#b-vista').addEventListener('click', () => {
    const orden = ['seguir', 'cenital', 'general'];
    irA(orden[(orden.indexOf(ui.vista) + 1) % orden.length]);
    solicitarCuadro();
  });
  const panel = $('#datos');
  const bMas = $('#b-mas');
  bMas.addEventListener('click', () => {
    const abierto = panel.classList.toggle('abierto');
    bMas.setAttribute('aria-expanded', String(abierto));
    bMas.textContent = abierto ? 'Menos datos ▾' : 'Más datos ▴';
    if (abierto) {
      pintaMinimapa();
      dibujarRadarP02();
      dibujarVelocimetro(sim.v);
      dibujarImu();
      pintarPerfilSvg();
    }
  });
  bDpad.addEventListener('click', () => {
    if (ui.conexion === 'app') return;
    const oculto = dpad.classList.toggle('oculto');
    ui.dpadDeseado = !oculto;
    bDpad.setAttribute('aria-pressed', String(!oculto));
    if (oculto) soltarTodo();
  });

  // Botones del Perfil del Recorrido (Ver datos exactos + Limpiar y reiniciar viaje)
  $('#btn-datos-exactos')?.addEventListener('click', () => {
    if (!modalDatos) return;
    pintarTablaMuestras();
    actualizaDetallesJson(true);
    if (!modalDatos.open) modalDatos.showModal();
  });
  $('#btn-cerrar-datos')?.addEventListener('click', () => modalDatos?.close());
  modalDatos?.addEventListener('click', (e) => {
    if (e.target === modalDatos) modalDatos.close();
  });
  $('#btn-limpiar-viaje')?.addEventListener('click', () => {
    ponEncendido(false);
    reiniciar();
  });
  sincronizaDpad();

  // Menú engranaje (⚙)
  const cerrarMenuCfg = () => {
    if (!menuConfig) return;
    menuConfig.hidden = true;
    bConfig.setAttribute('aria-expanded', 'false');
  };
  bConfig.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!menuConfig) return abrirMenuInicio(false);
    const abrir = menuConfig.hidden;
    menuConfig.hidden = !abrir;
    bConfig.setAttribute('aria-expanded', String(abrir));
  });
  $('#b-cfg-mqtt')?.addEventListener('click', () => {
    cerrarMenuCfg();
    if (mqtt.conectado || mqtt.estado === 'conectando') ponConexion('local');
    else ponConexion('app');
  });
  $('#b-cfg-sesion')?.addEventListener('click', () => {
    cerrarMenuCfg();
    abrirMenuInicio(false);
  });
  document.addEventListener('click', (e) => {
    if (menuConfig && !menuConfig.hidden && !$('#cfg-wrap')?.contains(e.target)) cerrarMenuCfg();
  });

  // menú pre-inicio (modo de operación + pista)
  const bCancelar = $('#b-cancelar');
  const abrirMenuInicio = (inicial = false) => {
    const rCon = $(`input[name="pre-conexion"][value="${ui.conexion}"]`, menuInicio);
    if (rCon) rCon.checked = true;
    const rPista = $(`input[name="pre-pista"][value="${sim.pistaId}"]`, menuInicio);
    if (rPista) rPista.checked = true;
    bCancelar.hidden = inicial;
    menuInicio.returnValue = '';
    if (!menuInicio.open) menuInicio.showModal();
  };
  menuInicio.addEventListener('cancel', (e) => {
    if (!ui.configurado) e.preventDefault();
  });
  menuInicio.addEventListener('close', () => {
    const accion = menuInicio.returnValue;
    menuInicio.returnValue = '';
    if (accion !== 'confirmar') return;
    const conSel = $('input[name="pre-conexion"]:checked', menuInicio)?.value || 'local';
    const pistaSel = $('input[name="pre-pista"]:checked', menuInicio)?.value || 'A';
    ui.configurado = true;
    if (pistaSel !== sim.pistaId) ponPista(pistaSel);
    ponConexion(conSel);
    pintaPlaca(0);
    refresca();
    pintaMinimapa();
  });
  canvas.addEventListener('pointerdown', () => {
    window.focus();
    $('#aviso-teclado').hidden = true;
  });
  const avisoTeclado = () => ($('#aviso-teclado').hidden = document.hasFocus() || esTactilOAngosto());
  addEventListener('focus', avisoTeclado);
  addEventListener('blur', () => ($('#aviso-teclado').hidden = esTactilOAngosto()));

  // ---------------------------------------------------------------- ajustes del PD y batería 3S
  const aj = [
    ['base', 'Base', 0.4, 1, 0.05, (v) => `${Math.round(v * 100)} %`],
    ['kp', 'Kp', 0.005, 0.06, 0.005, (v) => f(v, 3)],
    ['kd', 'Kd', 0, 0.004, 0.0005, (v) => f(v, 4)],
  ];
  const ajustes = $('#ajustes-cuerpo');
  ajustes.innerHTML =
    aj.map(([k, n, mn, mx, st]) => `<label>${n} <output data-o="${k}"></output><input type="range" data-aj="${k}" min="${mn}" max="${mx}" step="${st}" value="${PD[k]}"></label>`).join('') +
    `<label>Batería <select data-aj="vbat"><option value="12.6">Llena · 12,6 V</option><option value="11.1" selected>Nominal · 11,1 V</option><option value="9.9">Baja · 9,9 V</option></select></label>
     <button type="button" class="btn chico" id="b-pd-reset">Valores del firmware</button>`;
  const pintaAj = () => aj.forEach(([k, , , , , fm]) => ($(`[data-o="${k}"]`).textContent = fm(sim.pd[k])));
  ajustes.addEventListener('input', (e) => {
    const k = e.target.dataset.aj;
    if (!k) return;
    if (k === 'vbat') {
      sim.vbat = Number(e.target.value);
      actualizaBateriaUi();
    } else sim.pd[k] = Number(e.target.value);
    pintaAj();
  });
  $('#b-pd-reset').addEventListener('click', () => {
    Object.assign(sim.pd, PD);
    sim.vbat = R.bat.nominal;
    $$('[data-aj]').forEach((el) => (el.value = el.dataset.aj === 'vbat' ? '11.1' : PD[el.dataset.aj]));
    if (inConsigna) inConsigna.value = String(VEL_MAX_MS);
    ponTexto(lblConsigna, `${f(VEL_MAX_MS, 2)} m/s`);
    pintaAj();
    actualizaBateriaUi();
  });
  pintaAj();

  // ---------------------------------------------------------------- panel de datos
  const cacheEl = {};
  const nodo = (sel) => {
    const c = cacheEl[sel];
    if (c && c.isConnected) return c;
    return (cacheEl[sel] = $(sel));
  };
  const set = (id, txt) => {
    const el = nodo('#' + id);
    if (el && el.textContent !== txt) el.textContent = txt;
  };
  const actualizaBateriaUi = () => {
    const el = nodo('#v-bat-badge');
    if (el) {
      el.dataset.ok = sim.vbat <= R.bat.baja + 0.05 ? '0' : '1';
      ponTexto(el, `${f(sim.vbat, 1)} V`);
    }
  };
  const actualizaDetallesJson = (forzar = false) => {
    if ((!forzar && !modalDatos?.open) || !mqtt) return;
    const L = sim.lectura();
    const estPreview = {
      estado: sim.modo === 'auto' ? 'autonomo' : 'manual',
      bateria_v: Number(sim.vbat.toFixed(2)),
      linea_mm: Number(L.eMedido.toFixed(1)),
      sensores: L.bin,
      v_izq: Number(sim.vel.izq.toFixed(2)),
      v_der: Number(sim.vel.der.toFixed(2)),
      us_frente_cm: us.inyFrente ? us.frenteCm : 150,
      us_atras_cm: us.inyAtras ? us.atrasCm : 160,
      parada: us.inyFrente && us.frenteCm < US_PARADA_CM ? 'obstaculo_frente' : mqtt.parada,
    };
    set('json-estado', JSON.stringify(estPreview, null, 2));
    const ordPreview = mqtt.ultimoAck
      ? {ultima_orden: mqtt.remoto.ultimoCmd, ack: mqtt.ultimoAck}
      : {estado: 'Sin órdenes remotas todavía', topico: TOPICOS.ordenes};
    set('json-ordenes', JSON.stringify(ordPreview, null, 2));
    const alPreview = ultimaAlertaPayload
      ? ultimaAlertaPayload
      : {alerta: mqtt.capa3.alerta_mpu, estado_ruta: mqtt.capa3.estado_ruta, pitch: mqtt.capa3.pitch, roll: mqtt.capa3.roll, acel_g: mqtt.capa3.acel_g};
    set('json-alertas', JSON.stringify(alPreview, null, 2));
  };

  // placa ESP32 + TCRT5000 + PWM IZQ/DER
  const ledsTcrt = $$('.esp-led.tcrt');
  const pwmIzq = $('#pwm-izq');
  const pwmDer = $('#pwm-der');
  const ledTx = $('#led-tx');
  let tTx = 0;
  const pintaPlaca = (dt) => {
    const L = sim.lectura();
    const led = ledsEsp32(L);
    for (let i = 0; i < 4; i++) ledsTcrt[i].classList.toggle('on', led.tcrt[i] === 1);
    set('v-bin', led.tcrt.join(''));
    const pIzq = Math.round(led.ena * 100);
    const pDer = Math.round(led.enb * 100);
    const wIzq = `${pIzq}%`;
    const wDer = `${pDer}%`;
    if (pwmIzq.style.width !== wIzq) pwmIzq.style.width = wIzq;
    if (pwmDer.style.width !== wDer) pwmDer.style.width = wDer;
    pwmIzq.classList.toggle('atras', led.dirIzq < 0);
    pwmDer.classList.toggle('atras', led.dirDer < 0);
    set('txt-pwm-izq', wIzq);
    set('txt-pwm-der', wDer);
    const marker = nodo('#p04-pid-marker');
    if (marker) {
      const pct = Math.max(4, Math.min(96, 50 + (L.eMedido / 30) * 46));
      marker.style.left = `${pct.toFixed(1)}%`;
    }
    tTx += dt;
    if (tTx >= 2) {
      tTx = 0;
      ledTx.classList.remove('pulso');
      void ledTx.offsetWidth;
      ledTx.classList.add('pulso');
    }
  };
  const barra = $('#progreso');
  const construyeBarra = () => {
    const P = sim.P;
    barra.innerHTML = P.tramos.map((t, i) => `<i style="flex:${t.hastaM - t.desdeM}" class="t${i % 4}" title="${t.id}"><b>${t.id}</b></i>`).join('') + '<span id="marca"></span>';
  };

  // ---------------------------------------------------------------- mini-mapa estilo Gemelo Digital
  const mmCanvas = $('#minimapa-canvas');
  const mmCtx = mmCanvas ? mmCanvas.getContext('2d') : null;
  const mmPistaEl = $('#minimapa-pista');
  const mmLeyendaEl = $('#minimapa-leyenda');
  const COLORES_PC = {PC1: '#E8B90C', PC2: '#A78BFA', PC3: '#2DD4BF'};
  const etiquetaPc = (id) => (id === 'PC3' ? 'PC3 / META' : id);
  const actualizaLeyendaMinimapa = () => {
    const P = sim.P;
    if (mmPistaEl) mmPistaEl.textContent = `Pista ${P.id} · ${f(P.largoNominal || P.largo, 2)} m`;
    if (mmLeyendaEl) {
      const items = [`<span><i style="background:#F2603D"></i>INICIO</span>`];
      for (const pc of P.puntosControl || []) {
        items.push(`<span><i style="background:${COLORES_PC[pc.id] || '#2DD4BF'}"></i>${etiquetaPc(pc.id)} ${f(pc.distanciaM, 2)} m</span>`);
      }
      mmLeyendaEl.innerHTML = items.join('');
    }
  };
  const pintaMinimapa = () => {
    if (!mmCanvas || !mmCtx) return;
    const rect = mmCanvas.getBoundingClientRect();
    const cssW = Math.max(160, Math.round(rect.width || mmCanvas.width));
    const cssH = Math.max(64, Math.round(rect.height || mmCanvas.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (mmCanvas.width !== Math.round(cssW * dpr) || mmCanvas.height !== Math.round(cssH * dpr)) {
      mmCanvas.width = Math.round(cssW * dpr);
      mmCanvas.height = Math.round(cssH * dpr);
    }
    const ctx = mmCtx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    ctx.fillStyle = '#07101f';
    ctx.fillRect(0, 0, cssW, cssH);
    ctx.strokeStyle = 'rgba(56,189,248,0.09)';
    ctx.lineWidth = 1;
    for (let x = 20; x < cssW; x += 24) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, cssH); ctx.stroke();
    }
    for (let y = 18; y < cssH; y += 22) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(cssW, y); ctx.stroke();
    }

    const P = sim.P;
    let xMin = Infinity, xMax = -Infinity, zMin = Infinity, zMax = -Infinity;
    for (let i = 0; i < P.N; i += 4) {
      if (P.X[i] < xMin) xMin = P.X[i];
      if (P.X[i] > xMax) xMax = P.X[i];
      if (P.Z[i] < zMin) zMin = P.Z[i];
      if (P.Z[i] > zMax) zMax = P.Z[i];
    }
    const padX = 24;
    const padY = 14;
    const esc = Math.min((cssW - padX * 2) / Math.max(0.1, xMax - xMin), (cssH - padY * 2) / Math.max(0.1, zMax - zMin));
    const ox = (cssW - (xMax - xMin) * esc) / 2;
    const oy = (cssH - (zMax - zMin) * esc) / 2;
    const sx = (x) => ox + (x - xMin) * esc;
    const sy = (z) => oy + (z - zMin) * esc;

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < P.N; i += 4) {
      const px = sx(P.X[i]);
      const py = sy(P.Z[i]);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.strokeStyle = 'rgba(45,212,191,0.22)';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.stroke();

    const progM = sim.idx * P.paso;
    ctx.font = '700 8.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textBaseline = 'middle';
    const dibujarNodo = (x, z, color, etiqueta, dy = -9, activo = false) => {
      const px = sx(x);
      const py = sy(z);
      ctx.beginPath();
      ctx.arc(px, py, activo ? 4 : 3, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = '#07101f';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.fillStyle = '#e2e8f0';
      ctx.textAlign = 'center';
      const ly = Math.max(8, Math.min(cssH - 7, py + dy));
      const lx = Math.max(20, Math.min(cssW - 20, px));
      ctx.fillText(etiqueta, lx, ly);
    };
    dibujarNodo(P.X[0], P.Z[0], '#F2603D', 'INICIO', -9, true);
    for (const pc of P.puntosControl || []) {
      const dy = pc.id === 'PC3' ? 10 : (pc.z < (zMin + zMax) / 2 ? -9 : 10);
      dibujarNodo(pc.x, pc.z, COLORES_PC[pc.id] || '#2DD4BF', etiquetaPc(pc.id), dy, progM >= pc.distanciaM);
    }

    const rx = sx(sim.eje.x);
    const ry = sy(sim.eje.z);
    const ang = Math.atan2(Math.cos(sim.eje.th), Math.sin(sim.eje.th));
    ctx.save();
    ctx.translate(rx, ry);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(6.5, 0);
    ctx.lineTo(-4.5, -4);
    ctx.lineTo(-2.5, 0);
    ctx.lineTo(-4.5, 4);
    ctx.closePath();
    ctx.fillStyle = sim.encendido ? '#4ade80' : '#facc15';
    ctx.fill();
    ctx.strokeStyle = '#07101f';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
  };

  let prevTabla = '';
  let prevClaveTabla = '';
  let prevMarca = '';
  let prevTramoNom = '';
  let prevEstadoTxt = '';
  const calcularDireccion = (L) => {
    if (!sim.encendido || (Math.abs(L.v) < 0.015 && Math.abs(L.w) < 0.08)) return 'DETENIDO';
    if (L.v < -0.02) return 'ATRÁS';
    if (L.w > 0.35) return 'IZQUIERDA';
    if (L.w < -0.35) return 'DERECHA';
    return 'ADELANTE';
  };
  const refresca = () => {
    const L = sim.lectura();
    set('v-raw', L.raw.join(' · '));
    set('v-emed', `${sg(L.eMedido)} mm`);
    set('v-ereal', `${sg(L.eReal)} mm`);
    const estTxt = L.perdida ? 'LÍNEA PERDIDA' : 'LÍNEA OK';
    if (estTxt !== prevEstadoTxt) {
      prevEstadoTxt = estTxt;
      const estadoEl = nodo('#v-estado');
      estadoEl.textContent = estTxt;
      estadoEl.dataset.ok = L.perdida ? '0' : '1';
    }
    const dir = calcularDireccion(L);
    set('v-dir', dir);
    const dirBadge = nodo('#v-dir-badge');
    if (dirBadge) dirBadge.textContent = dir;
    dibujarVelocimetro(L.v);
    set('v-vel', `${f(Math.abs(L.v), 2)} m/s`);
    set('v-dist', `${f(L.distancia, 1)} m`);
    set('v-rumbo', `${Math.round(L.rumbo)}°`);
    set('v-vuelta', `V${L.vuelta} ${seg(L.tVuelta)}`);
    set('v-ultima', `${seg(L.ultimaVuelta)} (mejor ${seg(L.mejorVuelta)})`);
    set('v-tramo', `${L.tramo.id} · ${seg(L.tramo.t)}`);
    set('v-tramo-prev', L.tramoPrev ? `${L.tramoPrev.id}: ${seg(L.tramoPrev.t)}` : '—');
    set('v-salidas', String(L.salidas));
    set('v-pwm', `${Math.round(L.pwm.izq * 100)} / ${Math.round(L.pwm.der * 100)} %`);
    set('v-enc-detalle', `${Math.round(enc.izq)} / ${Math.round(enc.der)} pls`);
    set('v-prog', `${f(L.progresoM, 2)} de ${f(L.largo, 2)} m`);
    if (sim.encendido) registrarMuestraRecorrido(false);
    actualizaDetallesJson(false);
    const marcaLeft = `${((L.progresoM / L.largo) * 100).toFixed(2)}%`;
    if (marcaLeft !== prevMarca) {
      prevMarca = marcaLeft;
      const marcaEl = nodo('#marca');
      if (marcaEl) marcaEl.style.left = marcaLeft;
      else prevMarca = '';
    }
    const tramoNom = `${L.tramo.nombre}${L.tramo.linea ? '' : ' · sin cinta'}`;
    if (tramoNom !== prevTramoNom) {
      prevTramoNom = tramoNom;
      nodo('#tramo-nombre').textContent = tramoNom;
    }
    const resumen = sim.resumen();
    const claveTabla = resumen.map((r) => [r.pista, r.modo, r.vueltas, r.mejor, r.vmedia, r.emax, r.erms, r.salidas].join(':')).join('|');
    if (claveTabla === prevClaveTabla) return;
    prevClaveTabla = claveTabla;
    const filas = resumen.sort((a, b) => (a.pista + a.modo).localeCompare(b.pista + b.modo));
    const tablaHtml = filas.length
      ? filas
          .map((r) => `<tr><th scope="row">${r.pista} · ${r.modo === 'auto' ? 'auto' : 'manual'}</th><td>${r.vueltas}</td><td>${r.mejor === null ? '—' : f(r.mejor)}</td><td>${f(r.vmedia, 2)}</td><td>${f(r.emax)}</td><td>${f(r.erms)}</td><td>${r.salidas}</td></tr>`)
          .join('')
      : '<tr><td colspan="7">Sin datos todavía</td></tr>';
    if (tablaHtml !== prevTabla) {
      prevTabla = tablaHtml;
      nodo('#comparacion tbody').innerHTML = tablaHtml;
    }
  };

  // ---------------------------------------------------------------- animación del robot
  const FLUJO = ['ena', 'enb', 'in1', 'in2', 'in3', 'in4', 'bat_l298', 'bat_lm', 'lm_esp', 'gnd', 'tcrt', 'us_f', 'us_r', 'mot_izq', 'mot_der', 'enc_izq_a', 'enc_izq_b', 'enc_der_a', 'enc_der_b'];
  const animar = (dt) => {
    const RW = 0.0325;
    anim.ang.izq += (sim.vel.izq / RW) * dt;
    anim.ang.der += (sim.vel.der / RW) * dt;
    enc.izq += sim.vel.izq * dt * CUENTAS_POR_METRO;
    enc.der += sim.vel.der * dt * CUENTAS_POR_METRO;
    anim.arm.izq = anim.ang.izq * 4;
    anim.arm.der = anim.ang.der * 4;
    for (const lado of ['izq', 'der']) {
      const fa = (((anim.arm[lado] * 11) / (2 * Math.PI)) % 1 + 1) % 1;
      const fb = (fa + 0.25) % 1;
      anim.hall[lado] = [fa < 0.5, fb < 0.5];
    }
    const a = anim.act;
    const di = Math.abs(sim.pwm.izq);
    const dd = Math.abs(sim.pwm.der);
    a.ena = di;
    a.enb = dd;
    a.in1 = sim.pwm.izq > 0.01 ? 1 : 0;
    a.in2 = sim.pwm.izq < -0.01 ? 1 : 0;
    a.in3 = sim.pwm.der > 0.01 ? 1 : 0;
    a.in4 = sim.pwm.der < -0.01 ? 1 : 0;
    a.bat_l298 = (di + dd) / 2;
    a.mot_izq = di;
    a.mot_der = dd;
    a.bat_lm = a.lm_esp = 0.55;
    a.gnd = 0.4;
    a.tcrt = a.us_f = a.us_r = 0.7;
    a.enc_izq_a = a.enc_izq_b = Math.min(1, Math.abs(sim.vel.izq) / 0.5);
    a.enc_der_a = a.enc_der_b = Math.min(1, Math.abs(sim.vel.der) / 0.5);
    for (const id of FLUJO) anim.flow[id] = ((anim.flow[id] ?? 0) + dt * (0.35 + 1.1 * (a[id] ?? 0))) % 1;
  };

  // ---------------------------------------------------------------- bucle (pausa rAF al estar detenido)
  let rafId = null;
  let ultimo = performance.now();
  let acRef = 0;
  function renderizarCuadro(dt) {
    if (sim.encendido) {
      ui.t += dt;
      mqtt.avanzar(dt);
      sim.avanzar(dt);
      animar(dt);
    }
    pose.position.set(sim.eje.x - Math.sin(sim.eje.th) * ZA, 0, sim.eje.z - Math.cos(sim.eje.th) * ZA);
    pose.rotation.y = sim.eje.th;
    const zF = zonaUltrasonido(us.inyFrente ? us.frenteCm : 400);
    const zR = zonaUltrasonido(us.inyAtras ? us.atrasCm : 400);
    robot.update({
      ang: anim.ang, arm: anim.arm, xray: 0, explode: 0, wires: 1, t: ui.t, flow: anim.flow, act: anim.act, hall: anim.hall,
      sens: sim.lectura().bin, zonaF: zF, zonaR: zR, dF: (us.inyFrente ? us.frenteCm : 400) / 100, dR: (us.inyAtras ? us.atrasCm : 400) / 100, sel: null,
    });
    sol.position.set(sim.eje.x + 1.0, 2.4, sim.eje.z + 0.8);
    sol.target.position.set(sim.eje.x, 0, sim.eje.z);
    seguirCamara(dt > 0 ? dt : 1 / 60);
    controls.update();
    renderer.render(scene, camera);
    if (sim.encendido) {
      pintaPlaca(dt);
      pintaMinimapa();
      acRef += dt;
      if (acRef > 0.1) {
        acRef = 0;
        refresca();
      }
    }
  }
  function bucle(ahora) {
    rafId = null;
    const dt = Math.min(0.25, Math.max(0, (ahora - ultimo) / 1000));
    ultimo = ahora;
    renderizarCuadro(dt);
    if (sim.encendido || Boolean(tween)) {
      rafId = requestAnimationFrame(bucle);
    }
  }
  function solicitarCuadro() {
    if (!rafId) {
      ultimo = performance.now();
      rafId = requestAnimationFrame(bucle);
    }
  }
  controls.addEventListener('change', () => {
    if (!sim.encendido) solicitarCuadro();
  });

  // ---------------------------------------------------------------- arranque
  new ResizeObserver(() => {
    resize();
    desplazaVista();
    sincronizaDpad();
    pintaMinimapa();
    dibujarRadarP02();
    dibujarVelocimetro(sim.v);
    dibujarImu();
    pintarPerfilSvg();
    solicitarCuadro();
  }).observe(canvas);
  resize();
  desplazaVista();
  actualizaUsUi();
  actualizaBateriaUi();
  actualizaMpuUi();
  pintarPerfilSvg();
  if (urlApp) ui.conexion = 'app';
  sincronizaBarraMqtt();
  ponModo('auto');
  ponPista('A');
  ponEncendido(false);
  irA('seguir', true);
  aviso.listo();
  abrirMenuInicio(true);
  avisoTeclado();

  // ayuda para capturas y pruebas del navegador
  window.SIM1 = {sim, ui, mqtt, us, enc, muestras, irA, ponModo, ponPista, ponEncendido, ponConexion, abrirMenuInicio, pintaMinimapa, dibujarRadarP02, pintarPerfilSvg, reiniciar, camera, controls, pulsa, suelta, IDS_PISTA, repintado};
}
