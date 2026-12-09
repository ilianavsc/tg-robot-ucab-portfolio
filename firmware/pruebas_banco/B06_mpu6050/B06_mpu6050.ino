// =====================================================================
// B06 · IMU MPU-6050 (prueba de banco, sin motores)
// =====================================================================
// Qué prueba:
//   1. Que el bus I2C ve la IMU (escaneo: debe aparecer 0x68, o 0x69 si
//      AD0 está en alto).
//   2. Que el acelerómetro marca ~1 g en el eje que apunta hacia arriba
//      y el giróscopo ~0 °/s quieto (y cuánto deriva).
//   3. Pitch y roll al inclinar la placa a mano.
//   4. Que la línea INT (GPIO 2) se activa con un movimiento brusco
//      (la interrupción de movimiento de la librería Adafruit).
//   5. El umbral de "antirrobo" del gancho del firmware: |a| > 12 m/s² (~1,2 g).
//
// Conexiones (TODO con el USB desconectado):
//   VCC -> 3V3 del ESP32 (el GY-521 también acepta 5 V por su regulador,
//          pero a 3V3 las resistencias pull-up de SDA/SCL quedan a 3,3 V seguro)
//   GND -> GND · SDA -> GPIO 21 · SCL -> GPIO 22 · INT -> GPIO 2
//   AD0 sin conectar (dirección 0x68).
//   GPIO 2 es pin de arranque y lleva el LED azul de la placa: la INT de la
//   MPU está en bajo en reposo, así que no molesta. Si la placa no entra en
//   modo de carga, desconecta INT, sube el sketch y vuelve a conectarla.
//
// Librería: "Adafruit MPU6050" (instala sola Adafruit Unified Sensor y BusIO).
//
// Monitor Serie (115200):
//   z = recalibrar el cero del giróscopo (dejar quieta 2 s) · s = escanear I2C
//   p = pausar/reanudar
// =====================================================================
#include <Arduino.h>
#include <Wire.h>
#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>

const uint8_t PIN_SDA = 21, PIN_SCL = 22, PIN_INT = 2;
const uint32_t PERIODO_LECTURA_MS  = 20;    // 50 Hz
const uint32_t PERIODO_IMPRIME_MS  = 200;
const uint32_t CALIBRACION_MS      = 2000;
const uint32_t REINTENTO_IMU_MS    = 2000;
const float    UMBRAL_ANTIRROBO    = 12.0f; // m/s², como el gancho del firmware

Adafruit_MPU6050 imu;
bool imuLista = false;
bool pausa = false;

volatile uint32_t pulsosInt = 0;
void IRAM_ATTR isrInt() { pulsosInt++; }

uint32_t ultimaLectura = 0, ultimaImpresion = 0, ultimoIntento = 0;

// Calibración del cero del giróscopo, repartida en el tiempo (sin delay)
bool calibrando = false;
uint32_t inicioCal = 0, nCal = 0;
float sumaGx = 0, sumaGy = 0, sumaGz = 0;
float offGx = 0, offGy = 0, offGz = 0;

sensors_event_t a, g, temp;
float pitch = 0, roll = 0, modulo = 0;
uint32_t alertas = 0;

void escanearI2C() {
  Serial.print("[I2C] dispositivos: ");
  uint8_t n = 0;
  for (uint8_t dir = 1; dir < 127; dir++) {
    Wire.beginTransmission(dir);
    if (Wire.endTransmission() == 0) {
      Serial.printf("0x%02X ", dir);
      n++;
    }
  }
  if (n == 0) Serial.print("ninguno (revisa VCC, GND, SDA 21, SCL 22)");
  Serial.println();
}

void empezarCalibracion() {
  calibrando = true;
  inicioCal = millis();
  nCal = 0;
  sumaGx = sumaGy = sumaGz = 0;
  Serial.println("[CAL] no muevas la IMU durante 2 s...");
}

bool iniciarIMU() {
  if (!imu.begin(0x68, &Wire) && !imu.begin(0x69, &Wire)) return false;
  imu.setAccelerometerRange(MPU6050_RANGE_4_G);
  imu.setGyroRange(MPU6050_RANGE_500_DEG);
  imu.setFilterBandwidth(MPU6050_BAND_21_HZ);
  // Interrupción por movimiento en la pata INT
  imu.setHighPassFilter(MPU6050_HIGHPASS_0_63_HZ);
  imu.setMotionDetectionThreshold(2);     // ~2 × 32 mg = 64 mg
  imu.setMotionDetectionDuration(20);     // ms
  imu.setInterruptPinLatch(false);        // pulso, no enclavado
  imu.setInterruptPinPolarity(false);     // activo en alto
  imu.setMotionInterrupt(true);
  return true;
}

void setup() {
  Serial.begin(115200);
  Wire.begin(PIN_SDA, PIN_SCL);
  Wire.setClock(400000);
  pinMode(PIN_INT, INPUT);
  attachInterrupt(digitalPinToInterrupt(PIN_INT), isrInt, RISING);

  Serial.println();
  Serial.println("B06 · MPU-6050 (banco)");
  escanearI2C();
  imuLista = iniciarIMU();
  Serial.println(imuLista ? "[IMU] lista" : "[IMU] NO responde, reintento cada 2 s");
  if (imuLista) empezarCalibracion();
  ultimoIntento = millis();
  Serial.println("Teclas: z recalibrar giróscopo | s escanear I2C | p pausa");
}

void loop() {
  uint32_t ahora = millis();

  if (!imuLista) {
    if (ahora - ultimoIntento >= REINTENTO_IMU_MS) {
      ultimoIntento = ahora;
      imuLista = iniciarIMU();
      if (imuLista) { Serial.println("[IMU] lista"); empezarCalibracion(); }
      else Serial.println("[IMU] sigue sin responder");
    }
  } else if (ahora - ultimaLectura >= PERIODO_LECTURA_MS) {
    ultimaLectura = ahora;
    imu.getEvent(&a, &g, &temp);

    if (calibrando) {
      sumaGx += g.gyro.x; sumaGy += g.gyro.y; sumaGz += g.gyro.z; nCal++;
      if (ahora - inicioCal >= CALIBRACION_MS && nCal > 0) {
        offGx = sumaGx / nCal; offGy = sumaGy / nCal; offGz = sumaGz / nCal;
        calibrando = false;
        Serial.printf("[CAL] cero del giróscopo (°/s): %+.2f %+.2f %+.2f (%lu muestras)\n",
                      offGx * RAD_TO_DEG, offGy * RAD_TO_DEG, offGz * RAD_TO_DEG,
                      (unsigned long)nCal);
      }
    }

    float ax = a.acceleration.x, ay = a.acceleration.y, az = a.acceleration.z;
    modulo = sqrtf(ax * ax + ay * ay + az * az);
    pitch = atan2f(-ax, sqrtf(ay * ay + az * az)) * RAD_TO_DEG;
    roll  = atan2f(ay, az) * RAD_TO_DEG;
    if (modulo > UMBRAL_ANTIRROBO) {
      alertas++;
      Serial.printf("!! |a| = %.1f m/s² > 12: el firmware mandaría antirrobo_imu\n", modulo);
    }
  }

  if (imuLista && !pausa && !calibrando && ahora - ultimaImpresion >= PERIODO_IMPRIME_MS) {
    ultimaImpresion = ahora;
    noInterrupts();
    uint32_t ints = pulsosInt;
    interrupts();
    Serial.printf("a[m/s²] %+6.2f %+6.2f %+6.2f |a| %5.2f | g[°/s] %+7.2f %+7.2f %+7.2f | "
                  "pitch %+6.1f roll %+6.1f | %.1f °C | INT %lu\n",
                  a.acceleration.x, a.acceleration.y, a.acceleration.z, modulo,
                  (g.gyro.x - offGx) * RAD_TO_DEG, (g.gyro.y - offGy) * RAD_TO_DEG,
                  (g.gyro.z - offGz) * RAD_TO_DEG,
                  pitch, roll, temp.temperature, (unsigned long)ints);
  }

  while (Serial.available()) {
    char k = Serial.read();
    if (k == 'z' && imuLista) empezarCalibracion();
    else if (k == 's') escanearI2C();
    else if (k == 'p') pausa = !pausa;
  }
}
