# Pruebas de banco sin motores

Seis sketches cortos e independientes para probar **cada pieza por separado**
mientras llegan los motores. Todos usan **exactamente los pines de
`firmware/robot_integrado.ino`**, el Monitor Serie a **115200** y `millis()` en vez
de `delay()`.

| # | Carpeta | Pieza | Hace falta | Tiempo |
|---|---|---|---|---|
| B01 | [`B01_esp32_wifi_mqtt/`](B01_esp32_wifi_mqtt/) | ESP32 + Wi-Fi + MQTT (256dpi) | USB, hotspot 2,4 GHz, MQTTX | 20 min |
| B02 | [`B02_tcrt5000/`](B02_tcrt5000/) | 4 × TCRT5000 | cinta negra, hoja blanca | 20 min |
| B03 | [`B03_ultrasonicos/`](B03_ultrasonicos/) | 2 ultrasónicos con turnos | regla o cinta métrica, una caja | 20 min |
| B04 | [`B04_bateria/`](B04_bateria/) | Batería 3S por divisor 100k + 22k | multímetro, batería o fuente regulable | 20 min |
| B05 | [`B05_l298n_sin_motores/`](B05_l298n_sin_motores/) | L298N con LEDs o multímetro | 2 LEDs + 1 kΩ por canal, batería 3S | 30 min |
| B06 | [`B06_mpu6050/`](B06_mpu6050/) | MPU-6050 (Adafruit) | nada más | 15 min |

**Orden recomendado:** B01 → B02 → B03 → B06 → B04 → B05. Primero todo lo que
va con el USB solo, y al final lo que lleva la batería de 12,6 V.

---

## 0. Antes de empezar

### Software

- Arduino IDE 2.x con el core **esp32 3.x** (el del firmware; probado con 3.3.12).
- Placa: **ESP32 Dev Module**. Puerto: el del CP2102.
- Librerías:
  - **MQTT** de Joel Gaehwiler (256dpi) → para B01. **No** PubSubClient.
  - **Adafruit MPU6050** (instala sola Adafruit Unified Sensor y BusIO) → para B06.
- Cada sketch está en su carpeta con el mismo nombre que el `.ino` (Arduino lo exige):
  abre directamente el `.ino` de la carpeta.
- Solo B01 necesita red: copia `firmware/secrets_ejemplo.h` dentro de
  `B01_esp32_wifi_mqtt/` con el nombre **`secrets.h`** y pon tu red. Está en
  `.gitignore`: no se sube.

### Material de banco

- Multímetro (DC V y continuidad), protoboard, cables dupont.
- Resistencias: 2 × 1 kΩ (L298N), 2 × 1 kΩ + 2 × 2 kΩ (por si los ultrasónicos son de 5 V).
- 4 LEDs (2 rojos, 2 verdes) para el L298N.
- Si hay: fuente de laboratorio regulable con límite de corriente (para B04 y B05).

### Regla de oro

> **Todo cableado se hace con el USB y la batería desconectados.** Se revisa con
> el multímetro, y solo después se energiza.

---

## ⚠️ Checklist de riesgos eléctricos (leer ANTES de conectar)

Marca cada punto antes de la prueba que lo usa.

### 1. 5 V contra 3,3 V
- [ ] **Ningún GPIO recibe más de 3,3 V.** El ESP32 no tolera 5 V en sus entradas.
- [ ] **TCRT5000 a 3V3, nunca a 5 V.** El `AO` va de 0 V a VCC: a 5 V quemaría los
      GPIO 36/39/34/35 (que además son solo entrada, sin protección interna).
- [ ] **Ultrasónicos:** mira la serigrafía.
  - **HC-SR04P** (3-5,5 V): alimentar a **3V3** y el ECHO va directo.
  - **HC-SR04** clásico (solo 5 V): VCC a 5 V y **divisor en cada ECHO**:
    `ECHO — 1 kΩ — GPIO — 2 kΩ — GND` (5 V × 2/3 = 3,33 V).
    Mide el punto medio con el multímetro antes de conectarlo al GPIO 33 / GPIO 5.
  - El TRIG a 3,3 V lo entienden los dos modelos.
- [ ] **MPU-6050 (GY-521)** a 3V3: así las pull-up de SDA/SCL quedan en 3,3 V.

### 2. Pines de arranque del ESP32 (0, 2, 5, 12, 15)
| GPIO | Uso en el robot | Qué cuidar |
|---|---|---|
| 0 | Botón BOOT | No conectarle nada más. En LOW al arrancar entra en modo de carga. |
| 2 | INT de la MPU-6050 (y LED azul de la placa) | Debe estar en LOW o flotante al subir el sketch. La INT de la MPU está en LOW en reposo: bien. Si falla la carga, desconecta INT. |
| 5 | ECHO trasero | El ECHO está en LOW en reposo: sin problema. |
| 12 | **libre** | No lo uses: si está en HIGH al arrancar, el ESP32 pone la flash a 1,8 V y no arranca. |
| 15 | TRIG trasero | En LOW solo apaga los mensajes de arranque. Si la placa no arranca con el módulo puesto, desconéctalo para subir el sketch. |

- [ ] Si una subida falla con "Failed to connect", desconecta lo que va a 2, 5 y 15, sube, y reconecta.

### 3. GND común
- [ ] **Un solo GND para todo:** ESP32, sensores, L298N y el negativo de la batería.
      Sin GND común, las lecturas son basura y el L298N no entiende los IN.

### 4. Batería 3S (12,6 V) — polaridad y corriente
- [ ] Antes de enchufar la batería, mide con el multímetro **qué cable es + y cuál es –**
      en el conector. Invertir la 3S en el L298N lo daña.
- [ ] La LiPo puede dar decenas de amperios en un cortocircuito: **nada de cables
      pelados sueltos**; usa un fusible o un interruptor en línea si lo tienes.
- [ ] Nunca descargues la 3S por debajo de **9,0 V** (3,0 V por celda). Si la usas
      para B04, no la dejes conectada a nada que consuma mientras no miras.
- [ ] La batería **nunca** va a un pin del ESP32 directo: siempre por el divisor (B04)
      o por el regulador del L298N.

### 5. Divisor de batería (B04)
- [ ] Orden correcto: **+bat — 100 kΩ — GPIO 32 — 22 kΩ — GND**.
      Con 12,6 V el punto medio da **2,27 V**.
- [ ] Al revés (22 k arriba) daría **~10,3 V** en el GPIO 32 y lo quema.
      **Mide el punto medio con el multímetro antes de conectarlo al ESP32.**

### 6. L298N
- [ ] **Quitar los puentes (jumpers) de ENA y ENB.** Con el puente, el EN queda fijo
      a 5 V: el canal va al 100 % siempre y, si además se conecta el GPIO, le metes 5 V.
- [ ] **Alimentación:** la 3S va a `+12V` y `GND` del L298N. Con 12,6 V el puente
      **5V-EN** (regulador) puede quedarse puesto; el regulador del L298N acepta hasta 12 V
      nominales y 12,6 V es el máximo de la 3S cargada, así que funciona, pero se calienta.
- [ ] **No conectes el pin `5V` del L298N al ESP32 mientras el ESP32 esté por USB.**
      En las pruebas de banco el ESP32 se alimenta **solo por USB**. Más adelante, si
      se alimenta desde el L298N, va al pin `VIN` (5V) del DevKit y **sin USB a la vez**.
- [ ] Los IN y EN se manejan directo desde los GPIO (3,3 V es "alto" para el L298N).
- [ ] La salida del L298N cae unos **2 V**: con 12,6 V verás ~10,5 V al 100 %.
- [ ] Sin motores, **las salidas necesitan una carga** (LED + 1 kΩ o una resistencia
      de 1 kΩ). Un LED **siempre con resistencia**: a 12 V sin resistencia se quema al instante.

---

## B01 · ESP32 + Wi-Fi + MQTT

**Conexiones:** solo el USB-C de datos.

**Pasos**
1. Copia `secrets.h` (ver "Antes de empezar"), compila y sube `B01_esp32_wifi_mqtt.ino`.
2. Abre el Monitor Serie a 115200.
3. En MQTTX conéctate a `broker.hivemq.com:1883` y suscríbete a `ucab-tg-sf/banco/#`.
4. Publica cualquier texto en `ucab-tg-sf/banco/eco` con QoS 1.
5. Pulsa `t` en el Monitor Serie y luego el botón **BOOT** de la placa.
6. Pulsa `r` (fuerza una desconexión MQTT) y luego apaga el hotspot 10 s y vuelve a encenderlo.
7. Pulsa `i` para ver el resumen.

**Resultado esperado**
- Chip `ESP32-D0WD…`, 240 MHz.
- `[WiFi] conectado en … ms · IP … · RSSI …` (RSSI mejor que −70 dBm en el banco).
- `[MQTT] conectado en … ms` y en MQTTX `ucab-tg-sf/banco/conexion = conectado` (retenido).
- Un `[LATIDO]` cada 2 s en el Monitor y en MQTTX.
- El eco vuelve en `ucab-tg-sf/banco/eco/resp` como `eco:<tu texto>`.
- `t` y BOOT publican una alerta en `ucab-tg-sf/banco/alerta` con **QoS 2** (MQTTX muestra QoS 2).
- Tras `r` o tras apagar el hotspot, reconecta solo (Wi-Fi cada 5 s, MQTT cada 3 s)
  y el contador "Reconexiones" sube.

**Si falla:** la red UCAB es WPA2-Enterprise y no sirve; usa el hotspot de un teléfono en 2,4 GHz.
`returnCode` distinto de 0 = el broker rechazó la conexión; `lastError` −3 suele ser red.

> Los tópicos de banco son `ucab-tg-sf/banco/…` a propósito: no ensucian los del robot
> ni el contrato de `specs/mqtt/contract.json`.

---

## B02 · 4 TCRT5000

**Conexiones** (USB desconectado)

| Módulo | Pin del módulo | ESP32 |
|---|---|---|
| los 4 | VCC | **3V3** |
| los 4 | GND | GND |
| más a la izquierda | AO | GPIO 36 (VP) |
| 2.º | AO | GPIO 39 (VN) |
| 3.º | AO | GPIO 34 |
| más a la derecha | AO | GPIO 35 |

`DO` no se conecta.

**Pasos**
1. Antes de enchufar el USB, revisa con continuidad que ningún VCC de sensor toque 5V/VIN.
2. Sube `B02_tcrt5000.ino`. Con el USB puesto, mide **VCC de cada módulo = 3,3 V**.
3. Pon los sensores a 2-5 mm de una hoja blanca con una tira de cinta negra.
4. Pasa la cinta despacio por debajo de los 4 sensores, de izquierda a derecha.
5. Pulsa `c` para ver la calibración.

**Resultado esperado**
- Sobre blanco, valores bajos (del orden de 100-800). Sobre cinta, altos (del orden de 2500-4000).
- Al mover la cinta de izquierda a derecha, sube primero `IZQ`, luego `CI`, `CD` y `DER`,
  y `pos_mm` va de **+27** (izquierda) a **−27** (derecha) pasando por 0. Si sale al revés,
  hay dos cables cruzados.
- `c` imprime `ADC_PISO` y `ADC_CINTA` sugeridos. **Anótalos en la bitácora**; se pasan
  al firmware cuando se ajuste el seguidor con motores.
- Contraste (max − min) de cada sensor **> 800**. Si es menor, baja el sensor o revisa la altura.

**Si falla:** si la cinta da valores **más bajos** que el blanco, tu módulo invierte la
salida; anótalo, porque el firmware supone cinta > piso.
Un sensor clavado en 0 = falta GND o VCC; clavado en 4095 = AO al aire o VCC en 5 V (¡desconecta!).

---

## B03 · Ultrasónicos con turnos

**Conexiones** (USB desconectado) — revisa primero el punto 1 del checklist (¿P o clásico?)

| Sensor | VCC | TRIG | ECHO |
|---|---|---|---|
| Frente | 3V3 (HC-SR04P) o 5V (HC-SR04) | GPIO 23 | GPIO 33 (divisor si es de 5 V) |
| Atrás | 3V3 (HC-SR04P) o 5V (HC-SR04) | GPIO 15 | GPIO 5 (divisor si es de 5 V) |

**Pasos**
1. Si son HC-SR04 de 5 V: arma los divisores y, con el ESP32 **sin** conectar al ECHO,
   alimenta el módulo y mide el punto medio del divisor: debe ser ≤ 3,4 V.
2. Sube `B03_ultrasonicos.ino` (si no sube, ver pines de arranque 5 y 15).
3. Pon una caja a 10, 20, 50 y 100 cm de cada sensor y compara con la regla.
4. Desconecta el cable ECHO del frente y espera 1 s; vuelve a conectarlo.
5. Repite con el de atrás.
6. Prueba `f`, `a` y `b`.

**Resultado esperado**
- Error **≤ 1 cm** hasta 50 cm y ≤ 2 cm a 1 m.
- Bajo 20 cm, la columna dice `PARADA (<20 cm)`; entre 20 y 50 cm, `aviso`.
- Sin nada delante (más de 4 m), `0.0 cm despejado (>4 m)` y el sensor sigue `OK`.
- Al desconectar un ECHO: a los 600 ms (3 lecturas propias) aparece
  `!! FALLO sensor FRENTE … (alerta fallo_sensor_frente)`. Al reconectar,
  `OK sensor FRENTE recuperado`.
- Los contadores de disparos de frente y atrás crecen al mismo ritmo (5 por segundo cada uno)
  en modo `b`: eso confirma los turnos.

---

## B04 · Batería 3S por divisor

**Conexiones** (todo desconectado)

```
 + batería ──[100 kΩ]──┬──[22 kΩ]── – batería ── GND del ESP32
                       │
                    GPIO 32
```

**Pasos**
1. Mide cada resistencia con el multímetro **suelta** (anota los valores reales).
2. Arma el divisor **sin** conectarlo al ESP32. Conecta la batería y mide:
   - voltaje en bornes de la batería (ej. 12,4 V),
   - voltaje en el punto medio respecto a –: debe ser ≈ **bat × 0,180** (ej. 2,24 V).
   - **Si el punto medio pasa de 3 V, para: el divisor está mal.**
3. Desconecta la batería. Une el – de la batería al GND del ESP32 y el punto medio al GPIO 32.
4. Sube `B04_bateria.ino`, conecta el USB y luego la batería.
5. Escribe en el Monitor Serie el voltaje que marca el multímetro en bornes (ej. `12.41`) y Enter.
6. Si tienes fuente regulable (en lugar de la batería, límite 50 mA): baja de 12,6 V a 9,5 V
   y sube otra vez a 10,5 V.

**Resultado esperado**
- Diferencia ESP32 vs multímetro **≤ 0,15 V** (el ADC del ESP32 tiene algo de error).
  El sketch imprime el factor de corrección sugerido: anótalo en la bitácora.
- Con la fuente: `BAJA` al pasar por 10,30 V; `!! bateria_critica` tras 3 lecturas
  (600 ms) por debajo de 9,90 V; y `OK sobre 10,10 V` al volver a subir.
- Solo con USB (sin batería), estado `USB (sin batería, no corta)`.

---

## B05 · L298N sin motores

**Conexiones** (todo desconectado; ver punto 6 del checklist)

| ESP32 | L298N |
|---|---|
| GPIO 25 | ENA (puente **quitado**) |
| GPIO 26 / 27 | IN1 / IN2 |
| GPIO 14 | ENB (puente **quitado**) |
| GPIO 4 / 13 | IN3 / IN4 |
| GND | GND (el mismo borne que el – de la batería) |
| — | `+12V` ← + batería 3S |

Carga en cada salida (en lugar del motor):

```
 OUT1 ──[1 kΩ]──┬──[LED rojo  ▶|]──┬── OUT2
                └──[LED verde |◀]──┘
```

Igual en OUT3/OUT4. Los dos LEDs van al revés uno del otro (antiparalelo):
así cada sentido enciende uno y el otro queda protegido de la tensión inversa.
Corriente ≈ (10,5 V − 2 V) / 1 kΩ ≈ **8 mA**: seguro para el LED y para la resistencia de 1/4 W.

**Pasos**
1. Con todo desconectado, comprueba con continuidad que **no** hay corto entre `+12V` y `GND`.
2. Sube `B05_l298n_sin_motores.ino` **solo con el USB**: sin batería no debe encenderse
   ningún LED (el L298N no tiene potencia).
3. Conecta la batería. Pulsa `w`, `x`, `s`, `x`, `a`, `d`.
4. Con `w` puesto, pulsa `-` varias veces y luego `+`.
5. Pulsa `1` (solo canal A) y `2` (solo canal B) con `w` puesto.
6. Pulsa `q` para la secuencia automática; `q` otra vez para pararla.
7. Opcional, con multímetro en DC V: mide ENA respecto a GND y OUT1-OUT2 al 50 % y al 100 %.

**Resultado esperado**

| Tecla | Canal A (OUT1/OUT2) | Canal B (OUT3/OUT4) |
|---|---|---|
| `w` adelante | LED rojo | LED rojo |
| `s` atrás | LED verde | LED verde |
| `a` izquierda | verde | rojo |
| `d` derecha | rojo | verde |
| `x` / espacio | apagados | apagados |

- Con `-`/`+` el brillo baja y sube (el PWM es de 20 kHz: no parpadea, solo cambia el brillo).
- Multímetro: **ENA ≈ 3,3 V × duty** (≈ 1,65 V al 50 %). **OUT1-OUT2 ≈ (Vbat − 2 V) × duty**,
  positivo en adelante y negativo en atrás.
- El L298N **no debe calentarse** en esta prueba (son 8 mA). Si se calienta, desconecta:
  hay un corto o una carga mal puesta.
- Qué color corresponde a "adelante" depende de cómo pongas los LEDs; lo importante
  es que `w` y `s` enciendan LEDs **distintos** y que `x` apague todo. Cuando lleguen los
  motores se ajusta el sentido real (cambiando cables del motor, no el código).

**Si falla:** el canal va siempre al 100 % → el puente ENA/ENB sigue puesto.
No enciende nada → falta GND común o la batería no llega a `+12V`.

---

## B06 · MPU-6050

**Conexiones** (USB desconectado)

| MPU-6050 | ESP32 |
|---|---|
| VCC | 3V3 |
| GND | GND |
| SDA | GPIO 21 |
| SCL | GPIO 22 |
| INT | GPIO 2 |
| AD0 | sin conectar (0x68) |

**Pasos**
1. Sube `B06_mpu6050.ino` (si no sube, desconecta INT del GPIO 2, sube y reconecta).
2. Deja la placa quieta y plana 2 s mientras calibra el giróscopo.
3. Inclínala ~45° hacia adelante, hacia atrás y de lado.
4. Dale un golpecito o una sacudida.
5. Pulsa `s` para repetir el escaneo I2C.

**Resultado esperado**
- `[I2C] dispositivos: 0x68` y `[IMU] lista`.
- Quieta y plana: `|a|` ≈ **9,8 m/s²** (±0,5), casi todo en el eje Z; pitch y roll ≈ 0°.
- Giróscopo tras calibrar: **< ±1 °/s** quieta.
- Inclinada 45°: pitch o roll ≈ ±45°.
- Temperatura razonable (unos 25-35 °C).
- Con la sacudida, el contador `INT` sube y, si es fuerte, aparece
  `!! |a| … > 12: el firmware mandaría antirrobo_imu`.

**Si falla:** escaneo vacío → revisa VCC/GND y que SDA/SCL no estén cruzados.
Aparece 0x69 → AD0 está en alto (el sketch también lo acepta).

---

## Registro de resultados

Copia esta tabla en `docs/bitacora/` con la fecha de la sesión.

| Prueba | Fecha | Resultado | Valores medidos / notas |
|---|---|---|---|
| B01 Wi-Fi + MQTT | | ☐ OK ☐ Falla | RSSI: · tiempo Wi-Fi: · tiempo MQTT: |
| B02 TCRT5000 | | ☐ OK ☐ Falla | ADC_PISO: · ADC_CINTA: · contraste mín.: |
| B03 Ultrasónicos | | ☐ OK ☐ Falla | modelo (P/clásico): · error a 20 cm: · error a 1 m: |
| B04 Batería | | ☐ OK ☐ Falla | R reales: · V multímetro: · V ESP32: · factor: |
| B05 L298N | | ☐ OK ☐ Falla | ENA al 50 %: · OUT al 100 %: |
| B06 MPU-6050 | | ☐ OK ☐ Falla | dirección I2C: · deriva giro: |

## Cuando lleguen los motores

Con esto validado, lo que queda es: encoders (937,2 cuentas por vuelta de rueda),
sentido de giro de cada motor, PID de velocidad y el ajuste del seguidor de línea con
los `ADC_PISO`/`ADC_CINTA` medidos en B02.
