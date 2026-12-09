// =====================================================================
// B04 · Lectura de la batería 3S por divisor (prueba de banco)
// =====================================================================
// Qué prueba:
//   1. Que el divisor 100 kΩ + 22 kΩ en GPIO 32 da el voltaje correcto
//      (comparar contra el multímetro en los bornes de la batería).
//   2. Los umbrales del firmware:
//        <= 10,30 V  -> bateria_baja (aviso)
//        <=  9,90 V  -> bateria_critica (3 lecturas de 200 ms seguidas) -> frena
//        >  10,10 V  -> se puede volver a mover (con una orden nueva)
//        <=  1,00 V  -> USB sin batería: no se corta nada
//   3. Cuánto error tiene el ADC y qué factor de corrección haría falta.
//
// Conexiones (ver la guía, paso a paso y CON MULTÍMETRO ANTES):
//   + batería -- 100 kΩ --+-- 22 kΩ -- GND (– batería)
//                         |
//                      GPIO 32
//   GND de la batería unido al GND del ESP32.
//   Con 12,6 V el punto medio da 12,6 × 22 / 122 = 2,27 V (seguro para el ADC).
//   Si el divisor está AL REVÉS (22 k arriba, 100 k abajo) el punto medio
//   da ~10,3 V y quema el GPIO 32: mídelo antes de conectarlo al ESP32.
//
// Para probar los umbrales sin descargar la batería: usa una fuente de
// laboratorio regulable en lugar de la batería, con límite de corriente
// bajo (50 mA basta: el divisor consume ~0,1 mA).
//
// Monitor Serie (115200):
//   escribe el voltaje que marca el multímetro (p. ej. 12.31) y Enter:
//   el sketch calcula el error y el factor de corrección sugerido.
//   p = pausar/reanudar
// =====================================================================
#include <Arduino.h>

const uint8_t PIN_BATERIA = 32;
const float DIVISOR = (100.0f + 22.0f) / 22.0f;   // = 5,545

// Umbrales del firmware (robot_integrado.ino)
const float VOLTAJE_AVISO_V  = 10.30f;
const float VOLTAJE_CORTE_V  =  9.90f;
const float VOLTAJE_REARME_V = 10.10f;
const float VOLTAJE_USB_V    =  1.00f;
const uint8_t LECTURAS_CORTE = 3;

const uint32_t PERIODO_LECTURA_MS = 200;
const uint8_t  MUESTRAS = 16;   // promedio por lectura para bajar el ruido

uint32_t ultimaLectura = 0;
uint8_t  bajoCorte = 0;
bool     critica = false;
bool     pausa = false;
float    ultimoV = 0.0f;
uint32_t ultimoMvPin = 0;
char     buf[16];
uint8_t  nbuf = 0;

void leer() {
  uint32_t suma = 0;
  for (uint8_t i = 0; i < MUESTRAS; i++) suma += analogReadMilliVolts(PIN_BATERIA);
  ultimoMvPin = suma / MUESTRAS;
  ultimoV = ultimoMvPin / 1000.0f * DIVISOR;
}

const char *estado(float v) {
  if (v <= VOLTAJE_USB_V)   return "USB (sin batería, no corta)";
  if (critica)              return "CRITICA -> frenado (bateria_critica)";
  if (v <= VOLTAJE_AVISO_V) return "BAJA (bateria_baja)";
  return "OK";
}

void procesarMultimetro(const char *txt) {
  float vMedido = atof(txt);
  if (vMedido < 1.0f || vMedido > 20.0f) {
    Serial.println("[CAL] escribe el voltaje del multímetro, p. ej. 12.31");
    return;
  }
  float error = ultimoV - vMedido;
  float factor = vMedido / ultimoV;
  Serial.printf("[CAL] multímetro %.2f V · ESP32 %.2f V · error %+.2f V (%+.1f %%)\n",
                vMedido, ultimoV, error, 100.0f * error / vMedido);
  Serial.printf("[CAL] factor sugerido: %.4f  (DIVISOR corregido = %.4f)\n",
                factor, DIVISOR * factor);
  if (fabsf(error) > 0.15f) {
    Serial.println("[CAL] error > 0,15 V: los umbrales de 10,30/9,90 V quedarían corridos.");
    Serial.println("      Mide las resistencias reales con el multímetro (sin conectar)");
    Serial.println("      y anota el factor en la bitácora antes de tocar el firmware.");
  }
}

void setup() {
  Serial.begin(115200);
  analogReadResolution(12);
  analogSetPinAttenuation(PIN_BATERIA, ADC_11db);   // hasta ~3,1 V en el pin
  Serial.println();
  Serial.println("B04 · Batería 3S por divisor 100k + 22k en GPIO 32 (banco)");
  Serial.println("Escribe el voltaje del multímetro + Enter para calibrar | p pausa");
}

void loop() {
  uint32_t ahora = millis();

  if (ahora - ultimaLectura >= PERIODO_LECTURA_MS) {
    ultimaLectura = ahora;
    leer();

    // Misma lógica de corte que el firmware: 3 lecturas seguidas <= 9,90 V
    if (ultimoV > VOLTAJE_USB_V && ultimoV <= VOLTAJE_CORTE_V) {
      if (bajoCorte < 255) bajoCorte++;
      if (!critica && bajoCorte >= LECTURAS_CORTE) {
        critica = true;
        Serial.println("!! bateria_critica: el robot frenaría aquí");
      }
    } else {
      bajoCorte = 0;
    }
    if (critica && ultimoV > VOLTAJE_REARME_V) {
      critica = false;
      Serial.println("OK sobre 10,10 V: con una orden nueva volvería a moverse");
    }

    if (!pausa) {
      Serial.printf("pin %4lu mV | batería %5.2f V | %4.0f %% aprox | %s\n",
                    (unsigned long)ultimoMvPin, ultimoV,
                    // 3S: 9,0 V vacía -> 12,6 V llena (aproximación lineal)
                    constrain((ultimoV - 9.0f) / 3.6f * 100.0f, 0.0f, 100.0f),
                    estado(ultimoV));
    }
  }

  // Lectura no bloqueante de un número terminado en Enter
  while (Serial.available()) {
    char k = Serial.read();
    if (k == 'p') { pausa = !pausa; continue; }
    if (k == '\n' || k == '\r') {
      if (nbuf > 0) {
        buf[nbuf] = '\0';
        procesarMultimetro(buf);
        nbuf = 0;
      }
    } else if (nbuf < sizeof(buf) - 1 && (isdigit(k) || k == '.' || k == ',')) {
      buf[nbuf++] = (k == ',') ? '.' : k;
    }
  }
}
