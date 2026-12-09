# Guía paso a paso: pruebas de banco sin motores

Son 6 pruebas cortas, una por pieza, que se hacen sin motores. Cada una tiene su
propio sketch en esta carpeta y usa exactamente los mismos pines que
`firmware/robot_integrado.ino`, `millis()` en vez de `delay()` y el Monitor Serie a 115200.

**Orden recomendado:** B01 → B02 → B03 → B06 → B04 → B05. Primero va todo lo que
funciona solo con el USB, y al final lo que lleva la batería de 12,6 V.

| Prueba | Carpeta | Pieza | Tiempo aprox. |
| --- | --- | --- | --- |
| B01 | [`B01_esp32_wifi_mqtt/`](B01_esp32_wifi_mqtt/) | ESP32 + Wi-Fi + MQTT | 20 min |
| B02 | [`B02_tcrt5000/`](B02_tcrt5000/) | 4 × TCRT5000 | 20 min |
| B03 | [`B03_ultrasonicos/`](B03_ultrasonicos/) | 2 ultrasónicos | 20 min |
| B06 | [`B06_mpu6050/`](B06_mpu6050/) | MPU-6050 | 15 min |
| B04 | [`B04_bateria/`](B04_bateria/) | Batería 3S por divisor | 20 min |
| B05 | [`B05_l298n_sin_motores/`](B05_l298n_sin_motores/) | L298N sin motores | 30 min |

**Índice:** [Antes de empezar](#antes-de-empezar) ·
[Checklist de riesgos](#checklist-de-riesgos-eléctricos) ·
[B01](#b01--esp32--wi-fi--mqtt) · [B02](#b02--4-sensores-de-línea-tcrt5000) ·
[B03](#b03--ultrasónicos-frente-y-atrás) · [B06](#b06--imu-mpu-6050) ·
[B04](#b04--batería-3s-por-divisor) · [B05](#b05--l298n-sin-motores) ·
[Registro](#registro-de-resultados)

---

## Antes de empezar

### Regla de oro

Todo el cableado se hace **con el USB y la batería desconectados**. Primero se
revisa con el multímetro y solo después se energiza. Cuando termines una prueba,
desconecta todo antes de pasar a la siguiente.

### Material

- [ ] ESP32 DevKit de 30 pines y cable USB-C **de datos** (algunos cables solo cargan; si el PC no detecta la placa, cambia de cable).
- [ ] Protoboard y cables dupont macho-macho y macho-hembra.
- [ ] Multímetro con escala DC V (20 V) y continuidad (el pitido).
- [ ] 4 TCRT5000, 2 ultrasónicos, MPU-6050, L298N y batería 3S.
- [ ] Resistencias: 100 kΩ y 22 kΩ (batería), 2 × 1 kΩ (L298N), y además 2 × 1 kΩ + 2 × 2 kΩ si los ultrasónicos son HC-SR04 de 5 V.
- [ ] 4 LEDs: 2 rojos y 2 verdes.
- [ ] Una hoja blanca con una tira de cinta aislante negra, una regla o cinta métrica y una caja de cartón.
- [ ] Teléfono con hotspot en 2,4 GHz (la red UCAB no sirve) y MQTTX instalado en el PC.
- [ ] Si hay: fuente de laboratorio regulable con límite de corriente.

### Instalar el software (una sola vez)

1. Instala **Arduino IDE 2.x** desde arduino.cc.
2. Abre **Archivo → Preferencias**. En "URLs adicionales de gestor de placas" pega
   `https://espressif.github.io/arduino-esp32/package_esp32_index.json` y pulsa OK.
3. Abre **Herramientas → Placa → Gestor de placas**, busca **esp32** (de Espressif Systems)
   e instala la versión **3.x** (el firmware está probado con 3.3.12).
4. Abre **Herramientas → Gestionar bibliotecas** (o el icono de libros a la izquierda) e instala:
    1. **MQTT** de **Joel Gaehwiler** (256dpi). No instales PubSubClient.
    2. **Adafruit MPU6050**. Cuando pregunte si instalar las dependencias, pulsa **Install all**
       (trae Adafruit Unified Sensor y Adafruit BusIO).
5. Si Windows no reconoce la placa al conectarla, instala el driver **CP210x** de Silicon Labs.

### Bajar los sketches

1. En GitHub abre el repo, cambia a la rama `pruebas-banco-sin-motores` y pulsa
   **Code → Download ZIP**. (Si el PR ya está fusionado, basta la rama `main`.)
2. Descomprime y entra en `firmware/pruebas_banco/`. Hay una carpeta por prueba,
   por ejemplo `B02_tcrt5000/B02_tcrt5000.ino`.
3. Abre siempre el `.ino` **desde su carpeta**: Arduino exige que la carpeta y el archivo se llamen igual.

### Cómo subir un sketch (se repite en cada prueba)

1. Conecta el ESP32 por USB.
2. **Herramientas → Placa → esp32 → ESP32 Dev Module.**
3. **Herramientas → Puerto →** el que aparece al conectar la placa (COM3, COM5… en Windows;
   `/dev/ttyUSB0` en Linux; `/dev/cu.SLAB_USBtoUART` en Mac).
4. Pulsa **✓ Verificar**. Debe terminar con "Sketch uses … bytes" sin errores en rojo.
5. Pulsa **→ Subir**. Si ves `Connecting.....` y no avanza, mantén pulsado el botón
   **BOOT** de la placa hasta que aparezca `Writing at 0x…`, y suéltalo.
6. Al final debe decir `Hard resetting via RTS pin...`.
7. Abre **Herramientas → Monitor Serie**. Arriba a la derecha elige **115200 baud** y
   **Nueva línea** (o "Both NL & CR").
8. Pulsa el botón **EN** (reset) de la placa para ver el mensaje de arranque desde el principio.
9. Para mandar una tecla, escríbela en la caja de arriba del Monitor Serie y pulsa Enter.

---

## Checklist de riesgos eléctricos

Revisa esta lista antes de cada prueba. Cada punto dice qué se daña si se pasa por alto.

### 5 V contra 3,3 V

- [ ] **Ningún GPIO recibe más de 3,3 V.** El ESP32 no tolera 5 V en sus entradas: el pin se quema y a veces la placa entera.
- [ ] **TCRT5000 a 3V3, nunca a 5 V.** Su salida `AO` va de 0 V a VCC; a 5 V quemaría los GPIO 36, 39, 34 y 35, que son solo de entrada y no tienen protección.
- [ ] **Ultrasónicos: mira la serigrafía del módulo antes de cablear.** El HC-SR04**P** (3 a 5,5 V) va a 3V3 con el ECHO directo. El HC-SR04 clásico (solo 5 V) va a 5V y **cada ECHO lleva un divisor**: `ECHO — 1 kΩ — GPIO — 2 kΩ — GND`, que baja 5 V a 3,33 V.
- [ ] **MPU-6050 (GY-521) a 3V3**, para que las resistencias pull-up de SDA y SCL queden en 3,3 V.

### Pines de arranque del ESP32 (0, 2, 5, 12 y 15)

Estos pines deciden cómo arranca la placa. Si algo los fuerza al nivel equivocado al
encender o al subir un sketch, la placa no arranca o no se deja programar.

| GPIO | Uso en el robot | Qué cuidar |
| --- | --- | --- |
| 0 | Botón BOOT | No conectarle nada más. En LOW al encender entra en modo de carga. |
| 2 | INT de la MPU-6050 y LED azul de la placa | Debe estar en LOW o al aire al subir. La INT está en LOW en reposo, así que va bien. Si falla la carga, desconecta INT. |
| 5 | ECHO trasero | El ECHO está en LOW en reposo: sin problema. |
| 12 | Libre | No lo uses: en HIGH al encender pone la flash a 1,8 V y la placa no arranca. |
| 15 | TRIG trasero | En LOW solo apaga los mensajes de arranque. Si no arranca con el módulo puesto, desconéctalo para subir. |

- [ ] Si una subida falla con `Failed to connect to ESP32`, desconecta lo que va a los GPIO 2, 5 y 15, sube el sketch y vuelve a conectarlos.

### GND común

- [ ] **Un solo GND para todo:** el ESP32, los sensores, el L298N y el negativo de la batería. Sin GND común las lecturas son basura y el L298N no entiende las órdenes.

### Batería 3S (12,6 V): polaridad y corriente

- [ ] Antes de enchufarla, mide con el multímetro en DC V **cuál cable es + y cuál es –** en el conector. Si la pantalla muestra un signo menos, las puntas están al revés. Invertir la 3S daña el L298N.
- [ ] Una LiPo da decenas de amperios en un cortocircuito: **ningún cable pelado suelto** y, si lo tienes, un fusible o un interruptor en línea.
- [ ] No la descargues por debajo de **9,0 V** (3,0 V por celda). No la dejes conectada a nada cuando no estés mirando.
- [ ] La batería **nunca** va directa a un pin del ESP32: solo por el divisor (B04) o por el L298N.

### Divisor de batería (B04)

- [ ] El orden es **+bat → 100 kΩ → GPIO 32 → 22 kΩ → GND**. Con 12,6 V el punto medio da **2,27 V**.
- [ ] Al revés (22 kΩ arriba) daría **unos 10,3 V** en el GPIO 32 y lo quema. **Mide el punto medio antes de conectarlo al ESP32.** Si pasa de 3 V, para.

### L298N

- [ ] **Quita los puentes (jumpers) de ENA y ENB.** Con el puente puesto, el EN queda fijo a 5 V: el canal va siempre al 100 % y, si además conectas el GPIO ahí, le metes 5 V.
- [ ] La batería va a los bornes `+12V` y `GND` del L298N. El puente **5V-EN** (el del regulador) puede quedarse puesto con la 3S, pero el regulador se calienta algo.
- [ ] **No conectes el pin `5V` del L298N al ESP32 mientras el ESP32 esté por USB.** En el banco el ESP32 se alimenta solo por USB.
- [ ] Sin motores, **cada salida necesita una carga**: LED con resistencia de 1 kΩ, o una resistencia de 1 kΩ sola. Un LED sin resistencia a 12 V se quema al instante.

---

## B01 · ESP32 + Wi-Fi + MQTT

Comprueba que la placa arranca, se conecta al hotspot y al broker, publica, recibe y
se reconecta sola. Sketch: [`B01_esp32_wifi_mqtt/B01_esp32_wifi_mqtt.ino`](B01_esp32_wifi_mqtt/B01_esp32_wifi_mqtt.ino).

**Material:** ESP32, cable USB-C, teléfono con hotspot de 2,4 GHz, PC con MQTTX.

**Cableado:** ninguno. Solo el cable USB. Quita cualquier otra cosa conectada a la placa.

### Preparar la red

1. En el teléfono activa el hotspot. En iPhone activa "Maximizar compatibilidad" para que use 2,4 GHz; en Android elige banda 2,4 GHz.
2. Copia `firmware/secrets_ejemplo.h` dentro de la carpeta `B01_esp32_wifi_mqtt/` y renómbralo a **`secrets.h`**.
3. Abre `secrets.h` y cambia `TU_RED_WIFI` por el nombre del hotspot y `TU_CLAVE_WIFI` por su clave. Respeta mayúsculas y espacios. Guarda.
4. Abre `B01_esp32_wifi_mqtt.ino`. En el IDE debe aparecer también la pestaña `secrets.h`. Este archivo no se sube a GitHub (está en `.gitignore`).

### Preparar MQTTX

1. Pulsa **+ New Connection**. Name: `banco`. Host: `mqtt://` + `broker.hivemq.com`. Port: `1883`. Pulsa **Connect**.
2. Pulsa **+ New Subscription**, Topic `ucab-tg-sf/banco/#`, QoS 2, **Confirm**.

### Subir y observar

1. Sube el sketch (ver "Cómo subir un sketch") y abre el Monitor Serie a 115200.
2. Pulsa **EN** en la placa. En unos 5 a 10 s deberías ver:

```text
B01 · ESP32 + Wi-Fi + MQTT (banco)
Chip: ESP32-D0WD-V3 rev 3 · 240 MHz
[WiFi] conectado en 3120 ms · IP 192.168.43.57 · RSSI -48 dBm
[MQTT] conectando a broker.hivemq.com como banco-XXXXXXXXXXXX
[MQTT] conectado en 412 ms
[LATIDO] {"n":1,"ms":4021,"rssi":-48,"heap":245000}
```

3. En MQTTX debe aparecer `ucab-tg-sf/banco/conexion` = `conectado` y un mensaje en `ucab-tg-sf/banco/latido` cada 2 s.

### Pruebas en orden

1. **Eco:** en MQTTX, abajo, escribe el topic `ucab-tg-sf/banco/eco`, QoS 1, payload `hola` y pulsa enviar. En el Monitor Serie sale `[MQTT] recibido en ucab-tg-sf/banco/eco: hola` y en MQTTX llega `eco:hola` en `ucab-tg-sf/banco/eco/resp`.
2. **Alerta QoS 2 por teclado:** escribe `t` en el Monitor Serie y Enter. Sale `[ALERTA] QoS 2 enviada: {...}` y en MQTTX el mensaje de `ucab-tg-sf/banco/alerta` muestra QoS 2.
3. **Alerta por botón:** pulsa el botón **BOOT** de la placa. Debe salir una alerta con `"origen":"boton_boot"`.
4. **Reconexión MQTT:** escribe `r`. Sale `[MQTT] caído` y unos 3 s después `[MQTT] conectado`.
5. **Reconexión Wi-Fi:** apaga el hotspot 10 s y vuelve a encenderlo. Sale `[WiFi] caído`, luego `[WiFi] reintentando...` cada 5 s, y al volver el hotspot se reconecta sola, primero el Wi-Fi y después MQTT.
6. **Resumen:** escribe `i`. Anota el RSSI, los latidos y las reconexiones.

### Resultado esperado

- Wi-Fi conectado en menos de 10 s y RSSI mejor que −70 dBm con el teléfono cerca.
- MQTT conectado en menos de 2 s.
- Un latido cada 2 s, sin huecos.
- El eco vuelve, las dos alertas llegan con QoS 2 y las dos reconexiones funcionan solas.

### Si falla

| Síntoma | Causa probable | Qué hacer |
| --- | --- | --- |
| El PC no ve ningún puerto | Cable solo de carga o falta el driver | Cambia de cable e instala el driver CP210x |
| `fatal error: secrets.h: No such file` | Falta `secrets.h` en la carpeta | Repite "Preparar la red", pasos 2 y 3 |
| `AVISO: edita secrets.h` | Quedó la red de ejemplo | Pon el nombre y la clave reales |
| Se queda en `[WiFi] reintentando...` | Hotspot en 5 GHz, clave mal o red UCAB | Fuerza 2,4 GHz y revisa la clave letra por letra |
| `[MQTT] fallo. lastError=-3` | Hay Wi-Fi pero no internet, o el broker no responde | Abre una web en el teléfono; prueba más tarde |
| `returnCode` distinto de 0 | El broker rechazó la conexión | Anótalo y avísame |

Los tópicos `ucab-tg-sf/banco/...` son solo de banco: no se mezclan con los del robot
ni con el contrato de `specs/mqtt/contract.json`.

---

## B02 · 4 sensores de línea TCRT5000

Comprueba que los 4 sensores leen, que están en el orden correcto y mide los valores
de piso y cinta para calibrar el seguidor de línea. Sketch: [`B02_tcrt5000/B02_tcrt5000.ino`](B02_tcrt5000/B02_tcrt5000.ino).

**Material:** 4 módulos TCRT5000, cables dupont, hoja blanca con una tira de cinta aislante negra, multímetro.

### Cableado (USB desconectado)

Coloca los 4 módulos en fila, uno al lado del otro, y numéralos de izquierda a derecha
mirando el robot desde atrás.

| Módulo | Pin del módulo | Pin del ESP32 |
| --- | --- | --- |
| Los 4 | VCC | **3V3** |
| Los 4 | GND | GND |
| 1 (más a la izquierda) | AO | GPIO 36 (serigrafía VP) |
| 2 | AO | GPIO 39 (serigrafía VN) |
| 3 | AO | GPIO 34 |
| 4 (más a la derecha) | AO | GPIO 35 |
| Los 4 | DO | Sin conectar |

1. Lleva el 3V3 del ESP32 a una línea de la protoboard y el GND a otra. De ahí salen los VCC y GND de los 4 módulos.
2. Conecta cada `AO` a su GPIO según la tabla.

### Revisión con el multímetro antes de energizar

1. Multímetro en continuidad. Toca una punta en el VCC de cada módulo y la otra en el pin **3V3** del ESP32: debe pitar.
2. Toca VCC de cada módulo contra el pin **VIN / 5V** del ESP32: **no** debe pitar.
3. Toca VCC contra GND: **no** debe pitar (si pita hay un corto).

### Subir y medir

1. Conecta el USB y sube el sketch.
2. Multímetro en DC V: punta negra en GND y roja en VCC de cada módulo. Debe marcar **3,3 V**. Si marca 5 V, desconecta el USB ya.
3. Mide también cada `AO` con la mano tapando el sensor y sin tapar: nunca debe pasar de 3,3 V.
4. Abre el Monitor Serie. Cada 200 ms sale una línea así:

```text
 312  295  340  301 | 0.00 0.00 0.00 0.00 |   ----  | sin línea
```

Las 4 primeras columnas son las lecturas crudas (0 a 4095) de IZQ, CI, CD y DER. Las
siguientes 4 son las mismas normalizadas (0 a 1), después la posición de la línea en mm y el estado.

### Pruebas en orden

1. Coloca los sensores a **2 a 5 mm** de la hoja blanca, mirando hacia abajo. Anota los 4 valores crudos.
2. Pon la cinta negra debajo del sensor 1 solamente. Solo la primera columna debe subir. Repite con el 2, el 3 y el 4: cada vez debe subir solo su columna.
3. Pasa la cinta despacio de izquierda a derecha por debajo de los 4. `pos_mm` debe ir de **+27** a **−27** pasando por 0, y el estado de "línea a la IZQUIERDA" a "centrado" y a "línea a la DERECHA".
4. Escribe `r` para reiniciar la calibración. Pasa la cinta 3 o 4 veces por debajo de los 4 sensores, de un lado al otro.
5. Escribe `c`. Sale algo así:

```text
---- calibración medida ----
IZQ (GPIO 36): min  280  max 3510  contraste 3230
...
Sugerencia para robot_integrado.ino:
  const int ADC_PISO  = 340;
  const int ADC_CINTA = 3320;
```

6. Copia esos dos números y los 4 contrastes en el registro de resultados. No hace falta tocar el firmware todavía; se ajusta cuando lleguen los motores.
7. Escribe `p` si quieres pausar la impresión para leer con calma; `p` otra vez la reanuda.

### Resultado esperado

- Sobre blanco, valores bajos (de unos 100 a 800). Sobre cinta, valores altos (de unos 2500 a 4000).
- Cada sensor responde solo cuando la cinta está debajo de él, y en el orden IZQ, CI, CD, DER.
- Contraste (máx − mín) **mayor que 800** en los 4.

### Si falla

| Síntoma | Causa probable | Qué hacer |
| --- | --- | --- |
| Una columna siempre en 0 | Falta GND o VCC en ese módulo | Revisa sus dos cables |
| Una columna siempre en 4095 | `AO` suelto o VCC a 5 V | Desconecta el USB y revisa VCC con el multímetro |
| Sube la columna equivocada | Cables de `AO` cruzados | Intercambia los cables hasta que coincida el orden |
| `pos_mm` va al revés (−27 a la izquierda) | Orden de los módulos invertido | Revisa que el 1 esté conectado al GPIO 36 |
| La cinta lee **más bajo** que el blanco | Tu módulo invierte la salida | Anótalo y avísame: el firmware supone cinta > piso |
| Contraste menor que 800 | Sensor muy alto o luz fuerte encima | Acércalo a 2 a 3 mm y evita luz directa del sol |

---

## B03 · Ultrasónicos frente y atrás

Comprueba que los dos sensores miden bien, que se turnan como en el firmware (cada uno
cada 200 ms) y que se detecta el fallo de un sensor. Sketch: [`B03_ultrasonicos/B03_ultrasonicos.ino`](B03_ultrasonicos/B03_ultrasonicos.ino).

**Material:** 2 ultrasónicos, cables, regla o cinta métrica, una caja de cartón. Si son HC-SR04 de 5 V: 2 resistencias de 1 kΩ y 2 de 2 kΩ.

### Paso 0: ¿qué modelo tienes?

Mira el frente del módulo. Si dice **HC-SR04P** (o "3.3V-5V"), es la versión de 3,3 V.
Si dice solo **HC-SR04**, es la de 5 V y necesita el divisor en el ECHO. Si no estás
segura, trátalo como de 5 V y pon el divisor: no hace daño.

### Cableado (USB desconectado)

| Sensor | VCC | GND | TRIG | ECHO |
| --- | --- | --- | --- | --- |
| Frente | 3V3 si es P · VIN/5V si es clásico | GND | GPIO 23 | GPIO 33 (con divisor si es clásico) |
| Atrás | 3V3 si es P · VIN/5V si es clásico | GND | GPIO 15 | GPIO 5 (con divisor si es clásico) |

**Divisor del ECHO (solo HC-SR04 de 5 V), uno por sensor:**

```text
ECHO del módulo ──[1 kΩ]──┬── GPIO 33 (o GPIO 5)
                          │
                       [2 kΩ]
                          │
                         GND
```

### Revisión con el multímetro antes de conectar el ECHO al ESP32

1. Arma el divisor pero deja el cable que va al GPIO **sin conectar**.
2. Conecta el USB (el módulo se alimenta). Multímetro en DC V entre el punto medio del divisor y GND.
3. Pon la mano a 10 cm del sensor: la lectura salta un poco. Nunca debe pasar de **3,4 V**.
4. Desconecta el USB, conecta el punto medio al GPIO y sigue.

### Subir y observar

1. Sube el sketch. Si falla con `Failed to connect`, desconecta el TRIG del GPIO 15 y el ECHO del GPIO 5, sube, y vuelve a conectarlos.
2. En el Monitor Serie sale una línea cada 200 ms:

```text
FRENTE   35.2 cm aviso (<50 cm)     | ATRAS  120.4 cm despejado          | disparos 52/52
```

### Pruebas en orden

1. **Distancia:** pon la caja delante del sensor del frente a **10, 20, 50 y 100 cm** medidos con la regla desde la cara del sensor. Anota lo que marca. Repite con el de atrás.
2. **Umbral de parada:** acerca la caja a menos de 20 cm. El estado debe pasar a `PARADA (<20 cm)`. Entre 20 y 50 cm dice `aviso`.
3. **Nada delante:** apunta el sensor al techo o a un espacio abierto. Debe marcar `0.0 cm despejado (>4 m)` y seguir sano.
4. **Turnos:** con la tecla `b` (modo por defecto) los dos contadores de disparos deben crecer igual, unos 5 por segundo cada uno.
5. **Solo uno:** escribe `f` (solo el frente) y luego `a` (solo el de atrás). Vuelve con `b`.
6. **Fallo del frente:** desconecta el cable del ECHO del frente. En menos de 1 s sale `!! FALLO sensor FRENTE ... (alerta fallo_sensor_frente)`. Reconéctalo: sale `OK sensor FRENTE recuperado`.
7. **Fallo de atrás:** lo mismo con el ECHO de atrás.

### Resultado esperado

- Error de **1 cm o menos** hasta 50 cm, y de 2 cm o menos a 1 m.
- Bajo 20 cm aparece `PARADA`; entre 20 y 50 cm, `aviso`.
- El fallo aparece a los 600 ms (3 lecturas propias sin eco) y se recupera con 2 ecos buenos.

### Si falla

| Síntoma | Causa probable | Qué hacer |
| --- | --- | --- |
| Siempre `FALLO` desde el inicio | ECHO o TRIG mal, o sin alimentación | Revisa VCC, GND y que TRIG y ECHO no estén cruzados |
| Siempre `0.0 cm` aunque haya caja | Módulo de 5 V alimentado a 3,3 V | Revisa el modelo; aliméntalo a 5 V con divisor |
| Lecturas que saltan mucho | Superficie inclinada o blanda | Usa una caja plana de frente al sensor |
| La placa no arranca o no sube | Módulo trasero en los pines de arranque 15 y 5 | Desconéctalo para subir y vuelve a ponerlo |
| Medida siempre unos cm de más | Se mide desde otro punto | Mide desde la cara de las "latas" del sensor |

---

## B06 · IMU MPU-6050

Comprueba que el bus I2C ve la IMU, que el acelerómetro y el giróscopo dan valores
lógicos y que la línea INT avisa de un movimiento brusco. Sketch: [`B06_mpu6050/B06_mpu6050.ino`](B06_mpu6050/B06_mpu6050.ino).

**Material:** módulo MPU-6050 (GY-521) con sus pines soldados, 5 cables.

### Cableado (USB desconectado)

| MPU-6050 | ESP32 |
| --- | --- |
| VCC | **3V3** |
| GND | GND |
| SCL | GPIO 22 |
| SDA | GPIO 21 |
| INT | GPIO 2 |
| AD0 | Sin conectar (dirección 0x68) |
| XDA, XCL | Sin conectar |

### Revisión con el multímetro antes de energizar

1. Continuidad entre VCC del módulo y 3V3 del ESP32: debe pitar.
2. Continuidad entre VCC y GND: **no** debe pitar.
3. Revisa que SDA vaya al 21 y SCL al 22, no cruzados.

### Subir y observar

1. Sube el sketch. Si falla con `Failed to connect`, desconecta el cable de INT (GPIO 2), sube y vuelve a conectarlo.
2. Deja la placa **quieta y plana sobre la mesa**. Al arrancar sale:

```text
B06 · MPU-6050 (banco)
[I2C] dispositivos: 0x68
[IMU] lista
[CAL] no muevas la IMU durante 2 s...
[CAL] cero del giróscopo (°/s): +1.12 -0.85 +0.40 (100 muestras)
```

3. Después sale una línea cada 200 ms con aceleración (m/s²), módulo `|a|`, giro (°/s), pitch, roll, temperatura y el contador de `INT`.

### Pruebas en orden

1. **Quieta y plana:** `|a|` cerca de **9,8**, casi todo en el eje Z. Pitch y roll cerca de 0°. Giro en menos de ±1 °/s.
2. **Inclinación:** levanta un lado unos 45° y sostenla. Pitch o roll debe marcar cerca de ±45°. Prueba hacia adelante, atrás y los dos lados, y anota qué eje cambia con cada uno.
3. **Giro:** gira la placa despacio sobre la mesa. El giro en Z sube mientras gira y vuelve a 0 al parar.
4. **Golpe:** dale un golpecito a la mesa o sacude la placa. El contador `INT` sube. Si la sacudida es fuerte sale `!! |a| = ... > 12: el firmware mandaría antirrobo_imu`.
5. **Recalibrar:** deja la placa quieta y escribe `z` para repetir el cero del giróscopo.
6. **Escaneo:** escribe `s` para repetir el escaneo I2C.

### Resultado esperado

- Dirección `0x68` en el escaneo e `[IMU] lista`.
- `|a|` entre 9,3 y 10,3 m/s² quieta.
- Inclinada 45°: pitch o roll entre 40° y 50°.
- Temperatura entre 20 y 40 °C.
- `INT` sube con cada golpe.

### Si falla

| Síntoma | Causa probable | Qué hacer |
| --- | --- | --- |
| `[I2C] dispositivos: ninguno` | Sin alimentación o SDA/SCL mal | Revisa VCC, GND y que SDA esté en 21 y SCL en 22 |
| Aparece `0x69` | AD0 en alto | Funciona igual; anótalo |
| `[IMU] NO responde` pero el escaneo ve 0x68 | Otro chip con la misma dirección | Anota la dirección y avísame |
| `INT` nunca sube | INT sin conectar | Revisa el cable del GPIO 2 |
| No sube el sketch | INT tira del GPIO 2 al arrancar | Desconecta INT para subir |

---

## B04 · Batería 3S por divisor

Comprueba que el ESP32 lee bien el voltaje de la batería por el divisor de 100 kΩ + 22 kΩ
en el GPIO 32, y cuánto se equivoca respecto al multímetro. Sketch: [`B04_bateria/B04_bateria.ino`](B04_bateria/B04_bateria.ino).

**Material:** batería 3S cargada (o fuente regulable), resistencias de 100 kΩ y 22 kΩ, multímetro, cables.

### Paso 1: medir las piezas sueltas

1. Multímetro en Ω. Mide la resistencia de 100 kΩ (colores marrón, negro, amarillo) y anótala. Debe dar entre 95 y 105 kΩ.
2. Mide la de 22 kΩ (rojo, rojo, naranja) y anótala. Debe dar entre 20,9 y 23,1 kΩ.
3. Multímetro en DC V (escala 20 V). Mide la batería: punta roja en el cable que crees que es +. Si sale un número positivo (por ejemplo 12,40), esa punta es el +. Si sale negativo, está al revés. Marca el + con cinta.

### Paso 2: armar el divisor SIN el ESP32

```text
 + batería ──[100 kΩ]──┬──[22 kΩ]── – batería
                       │
                  punto medio  (todavía NO va al ESP32)
```

1. Con la batería desconectada, coloca en la protoboard la de 100 kΩ y la de 22 kΩ en serie.
2. El extremo libre de la de 100 kΩ va al + de la batería. El extremo libre de la de 22 kΩ va al – de la batería.
3. Conecta la batería.
4. Mide entre el punto medio y el –. Debe dar **voltaje de la batería × 0,18**. Ejemplo: con 12,40 V, unos **2,24 V**.
5. **Si el punto medio pasa de 3 V, desconecta la batería: las resistencias están al revés.**
6. Desconecta la batería.

### Paso 3: conectar al ESP32

| Desde | Hasta |
| --- | --- |
| Punto medio del divisor | GPIO 32 |
| – de la batería | GND del ESP32 |

1. Sube el sketch **solo con el USB**, sin batería. Debe decir `USB (sin batería, no corta)` y un voltaje cercano a 0.
2. Conecta la batería. En el Monitor Serie sale cada 200 ms:

```text
pin 2236 mV | batería 12.39 V |  94 % aprox | OK
```

### Pruebas en orden

1. **Comparar con el multímetro:** mide la batería en sus bornes. Escribe ese número en el Monitor Serie (por ejemplo `12.41`) y pulsa Enter. El sketch responde con el error y el factor de corrección:

```text
[CAL] multímetro 12.41 V · ESP32 12.39 V · error -0.02 V (-0.2 %)
[CAL] factor sugerido: 1.0016  (DIVISOR corregido = 5.5543)
```

2. Anota el error y el factor en el registro de resultados.
3. **Umbrales (solo con fuente regulable):** cambia la batería por la fuente, con el límite de corriente en 50 mA. Arranca en 12,6 V y baja despacio:
    1. Al pasar por **10,30 V** el estado cambia a `BAJA (bateria_baja)`.
    2. Por debajo de **9,90 V**, a los 600 ms sale `!! bateria_critica: el robot frenaría aquí`.
    3. Sube otra vez. Al pasar de **10,10 V** sale `OK sobre 10,10 V`.
4. Sin fuente regulable, salta el paso 3: no descargues la batería solo para probarlo.
5. Desconecta la batería al terminar.

### Resultado esperado

- Diferencia entre el ESP32 y el multímetro de **0,15 V o menos**.
- Con la fuente, los tres umbrales aparecen en 10,30 V, 9,90 V y 10,10 V (± el error medido).
- Solo con USB, el estado es `USB (sin batería, no corta)`.

### Si falla

| Síntoma | Causa probable | Qué hacer |
| --- | --- | --- |
| Siempre 0 V con la batería puesta | Falta el GND común | Une el – de la batería al GND del ESP32 |
| Marca más de 13 V | Resistencias distintas a las previstas | Revisa los valores medidos en el paso 1 |
| Error mayor de 0,15 V | Tolerancia de las resistencias y del ADC | Anota el factor sugerido y avísame antes de cambiar el firmware |
| Valor que salta mucho | Mala conexión en la protoboard | Aprieta las resistencias o usa otro hueco |

---

## B05 · L298N sin motores

Comprueba que cada canal del L298N obedece al sentido y a la velocidad que manda el
ESP32, usando LEDs en lugar de motores. Usa la misma función `moverMotor()` y las
mismas teclas que el firmware. Sketch: [`B05_l298n_sin_motores/B05_l298n_sin_motores.ino`](B05_l298n_sin_motores/B05_l298n_sin_motores.ino).

**Material:** L298N, batería 3S, 2 resistencias de 1 kΩ (1/4 W o más), 2 LEDs rojos y 2 verdes, cables, multímetro.

### Paso 1: preparar el L298N (sin nada conectado)

1. Busca los dos puentes (jumpers) junto a los pines **ENA** y **ENB** y **quítalos**. Guárdalos.
2. Deja puesto el puente **5V-EN** (o "12V jumper"), el que está junto a los bornes de alimentación.
3. Multímetro en continuidad entre los bornes `+12V` y `GND` del L298N: **no** debe pitar.

### Paso 2: armar las cargas con LEDs

Una carga por canal. Los dos LEDs van en paralelo pero al revés uno del otro
(antiparalelo). Así cada sentido enciende uno, y el otro queda protegido de la tensión inversa.

```text
 OUT1 ──[1 kΩ]──┬──[LED rojo  ▶|]──┬── OUT2
                └──[LED verde |◀]──┘
```

1. La pata larga del LED es el + (ánodo). En el rojo, la pata larga va hacia la resistencia; en el verde, la pata corta va hacia la resistencia.
2. Arma lo mismo para OUT3 y OUT4.
3. Corriente esperada: unos (10,5 V − 2 V) / 1 kΩ ≈ **8 mA**. Es segura para el LED y para la resistencia.

### Paso 3: cableado con el ESP32 (todo desconectado)

| ESP32 | L298N |
| --- | --- |
| GPIO 25 | ENA (el pin de abajo, donde estaba el puente) |
| GPIO 26 | IN1 |
| GPIO 27 | IN2 |
| GPIO 14 | ENB (el pin de abajo, donde estaba el puente) |
| GPIO 4 | IN3 |
| GPIO 13 | IN4 |
| GND | GND del L298N (el mismo borne que el – de la batería) |
| Nada | El pin `5V` del L298N queda **sin conectar** |

La batería se conecta al final: + al borne `+12V`, – al borne `GND`.

### Paso 4: subir sin batería

1. Conecta solo el USB y sube el sketch.
2. Sin batería ningún LED debe encenderse: el L298N no tiene potencia.
3. Abre el Monitor Serie. Sale una línea con el estado de los IN y el duty.

### Paso 5: conectar la batería y probar

1. Con el USB puesto, conecta la batería al L298N (+ a `+12V`, – a `GND`). Debe encenderse el LED rojo de la placa L298N.
2. Escribe cada tecla y Enter, y comprueba la tabla:

| Tecla | Canal A (OUT1/OUT2) | Canal B (OUT3/OUT4) |
| --- | --- | --- |
| `w` adelante | LED rojo | LED rojo |
| `x` frenar | Apagados | Apagados |
| `s` atrás | LED verde | LED verde |
| `a` izquierda | Verde | Rojo |
| `d` derecha | Rojo | Verde |

3. **Velocidad:** con `w` puesto, escribe `-` varias veces: el brillo baja en pasos de 5 %. Con `+` sube. No parpadea porque el PWM es de 20 kHz.
4. **Canales por separado:** con `w` puesto escribe `1` (solo canal A) y luego `2` (solo canal B). Vuelve con `3`.
5. **Secuencia automática:** escribe `q`. Cada 3 s cambia: adelante, freno, atrás, freno y una rampa de 0 a 100 % en 5 s. Escribe `q` otra vez para pararla.
6. **Mediciones (opcional):** con `w` al 50 %:
    1. Multímetro en DC V entre GPIO 25 y GND: unos **1,65 V** (3,3 V × 50 %).
    2. Entre OUT1 y OUT2: unos **(V batería − 2 V) × 50 %**. Con 12,4 V, unos 5,2 V. Con `s` el signo cambia.
7. Toca el disipador del L298N: debe estar frío. Desconecta primero la batería y después el USB.

### Resultado esperado

- `w` y `s` encienden LEDs **distintos** en cada canal y `x` los apaga todos.
- `a` y `d` encienden colores opuestos en los dos canales.
- El brillo cambia con `+` y `-`.
- El L298N no se calienta.

Qué color es "adelante" depende de cómo pusiste los LEDs. Cuando lleguen los motores,
el sentido real se ajusta cambiando los cables del motor, no el código.

### Si falla

| Síntoma | Causa probable | Qué hacer |
| --- | --- | --- |
| Un canal siempre al 100 % | Sigue puesto el puente ENA o ENB | Quítalo |
| No enciende nada | Falta GND común o la batería no llega | Revisa GND ESP32 ↔ GND L298N y los bornes |
| Solo enciende un LED en ambos sentidos | El otro LED está al revés o quemado | Revisa la pata larga |
| Se enciende un LED sin mandar nada | Un IN al aire o cruzado | Revisa los cables IN1 a IN4 |
| El L298N se calienta | Corto o carga sin resistencia | Desconecta la batería ya y revisa las cargas |

---

## Registro de resultados

Llena una fila por prueba (o cópiala en `docs/bitacora/` con la fecha). Los valores
medidos se usan después para ajustar el firmware.

| Prueba | Fecha | Resultado | Valores medidos y notas |
| --- | --- | --- | --- |
| B01 Wi-Fi + MQTT | | | RSSI: · tiempo Wi-Fi: · tiempo MQTT: |
| B02 TCRT5000 | | | ADC_PISO: · ADC_CINTA: · contraste mínimo: |
| B03 Ultrasónicos | | | modelo (P o clásico): · error a 20 cm: · error a 1 m: |
| B06 MPU-6050 | | | dirección I2C: · cero del giro: |
| B04 Batería | | | R reales: · V multímetro: · V ESP32: · factor: |
| B05 L298N | | | ENA al 50 %: · OUT al 100 %: |

Cuando lleguen los motores siguen los encoders (937,2 cuentas por vuelta de rueda), el
sentido de giro de cada motor, el PID de velocidad y el ajuste del seguidor de línea con
los `ADC_PISO` y `ADC_CINTA` medidos en B02.
