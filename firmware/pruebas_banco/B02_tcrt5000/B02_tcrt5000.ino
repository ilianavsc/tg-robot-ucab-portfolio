// =====================================================================
// B02 · 4 sensores de línea TCRT5000 (prueba de banco, sin motores)
// =====================================================================
// Qué prueba:
//   1. Que los 4 sensores responden y están en el orden correcto
//      (de IZQUIERDA a DERECHA: GPIO 36, 39, 34, 35, igual que el firmware).
//   2. Cuánto lee cada uno sobre el piso claro y sobre la cinta negra,
//      para calibrar ADC_PISO y ADC_CINTA de robot_integrado.ino
//      (hoy están en 500 y 3300, que son valores supuestos).
//   3. Que la posición de la línea (mm) sale con el signo correcto
//      (+ = línea a la izquierda), con la misma cuenta que el firmware.
//
// Conexiones (TODO con el USB desconectado):
//   VCC de los 4 módulos -> 3V3 del ESP32 (NUNCA 5 V: el AO llegaría a 5 V
//                           y los GPIO 34-39 solo aguantan 3,3 V)
//   GND de los 4 módulos -> GND del ESP32
//   AO  izq. -> GPIO 36 (VP) · 2.º -> GPIO 39 (VN) · 3.º -> 34 · der. -> 35
//   DO no se conecta.
//
// Monitor Serie (115200):
//   p = pausar/reanudar la impresión
//   r = reiniciar los mínimos y máximos de calibración
//   c = imprimir la calibración sugerida (para copiar al firmware)
// =====================================================================
#include <Arduino.h>

const uint8_t PIN_SENSOR[4] = {36, 39, 34, 35};   // izquierda -> derecha
const char*   NOMBRE[4]     = {"IZQ", "CI ", "CD ", "DER"};

// Mismos parámetros que robot_integrado.ino (para comparar)
const int   ADC_PISO  = 500;
const int   ADC_CINTA = 3300;
const float UMBRAL    = 0.20f;
const float SUMA_MIN  = 0.30f;
const float SEP_MM    = 18.0f;

const uint32_t PERIODO_LECTURA_MS = 10;    // 100 Hz, como el lazo del PD
const uint32_t PERIODO_IMPRIME_MS = 200;   // 5 líneas por segundo

int lectura[4];
int minimo[4], maximo[4];
bool pausa = false;
uint32_t ultimaLectura = 0, ultimaImpresion = 0;

float xSensor(int i) { return (1.5f - i) * SEP_MM; }

void reiniciarCalibracion() {
  for (int i = 0; i < 4; i++) { minimo[i] = 4095; maximo[i] = 0; }
  Serial.println("[CAL] mínimos y máximos reiniciados. Pasa cada sensor por piso y cinta.");
}

void imprimirCalibracion() {
  Serial.println("---- calibración medida ----");
  int pisoMax = 0, cintaMin = 4095;
  for (int i = 0; i < 4; i++) {
    Serial.printf("%s (GPIO %2d): min %4d  max %4d  contraste %4d\n",
                  NOMBRE[i], PIN_SENSOR[i], minimo[i], maximo[i], maximo[i] - minimo[i]);
    if (minimo[i] > pisoMax)  pisoMax  = minimo[i];   // el piso "más oscuro"
    if (maximo[i] < cintaMin) cintaMin = maximo[i];   // la cinta "más clara"
  }
  Serial.printf("Sugerencia para robot_integrado.ino:\n"
                "  const int ADC_PISO  = %d;\n  const int ADC_CINTA = %d;\n",
                pisoMax, cintaMin);
  if (cintaMin - pisoMax < 800) {
    Serial.println("OJO: contraste bajo (< 800). Baja la altura del sensor (2-5 mm del piso)");
    Serial.println("     o revisa que todos los sensores hayan pasado por piso Y por cinta.");
  }
  Serial.println("----------------------------");
}

void setup() {
  Serial.begin(115200);
  analogReadResolution(12);
  for (int i = 0; i < 4; i++) {
    pinMode(PIN_SENSOR[i], INPUT);
    analogSetPinAttenuation(PIN_SENSOR[i], ADC_11db);   // rango ~0-3,1 V
  }
  reiniciarCalibracion();
  Serial.println();
  Serial.println("B02 · TCRT5000 x4 (banco)");
  Serial.println("Teclas: p pausa | r reiniciar calibración | c ver calibración");
  Serial.println("Columnas: IZQ CI CD DER (crudo 0-4095) | normalizado | pos_mm | estado");
}

void loop() {
  uint32_t ahora = millis();

  if (ahora - ultimaLectura >= PERIODO_LECTURA_MS) {
    ultimaLectura = ahora;
    for (int i = 0; i < 4; i++) {
      lectura[i] = analogRead(PIN_SENSOR[i]);
      if (lectura[i] < minimo[i]) minimo[i] = lectura[i];
      if (lectura[i] > maximo[i]) maximo[i] = lectura[i];
    }
  }

  if (!pausa && ahora - ultimaImpresion >= PERIODO_IMPRIME_MS) {
    ultimaImpresion = ahora;
    // Misma normalización y posición que calcularControl() del firmware
    float n[4], suma = 0.0f, pond = 0.0f;
    for (int i = 0; i < 4; i++) {
      float v = (lectura[i] - ADC_PISO) / float(ADC_CINTA - ADC_PISO);
      n[i] = (v < UMBRAL) ? 0.0f : (v > 1.0f ? 1.0f : v);
      suma += n[i];
      pond += n[i] * xSensor(i);
    }
    Serial.printf("%4d %4d %4d %4d | %.2f %.2f %.2f %.2f | ",
                  lectura[0], lectura[1], lectura[2], lectura[3],
                  n[0], n[1], n[2], n[3]);
    if (suma < SUMA_MIN) {
      Serial.println("  ----  | sin línea");
    } else {
      float pos = pond / suma;
      Serial.printf("%+6.1f | %s\n", pos,
                    pos > 4.0f ? "línea a la IZQUIERDA" :
                    pos < -4.0f ? "línea a la DERECHA" : "centrado");
    }
  }

  while (Serial.available()) {
    char k = Serial.read();
    if (k == 'p') pausa = !pausa;
    else if (k == 'r') reiniciarCalibracion();
    else if (k == 'c') imprimirCalibracion();
  }
}
