// =====================================================================
// B03 · 2 ultrasónicos con turnos (prueba de banco, sin motores)
// =====================================================================
// Qué prueba:
//   1. Que cada sensor mide bien (comparar con una regla o cinta métrica).
//   2. Los turnos del firmware: ciclo de 100 ms, en los pares dispara el de
//      ADELANTE y en los impares el de ATRÁS (cada uno lee cada 200 ms).
//      Cada módulo tiene su TRIG propio: solo emite el de turno.
//   3. El diagnóstico de fallo: 3 lecturas propias seguidas sin eco (600 ms)
//      -> FALLO (equivale a fallo_sensor_frente / fallo_sensor_atras).
//      Se recupera con 2 ecos buenos seguidos.
//   4. El umbral de parada de 20 cm (aviso hasta 50 cm).
//
// Igual que el firmware, el eco se mide con interrupciones y micros():
// nada de pulseIn() (bloquea hasta 1 s si no hay eco).
//
// Conexiones (TODO con el USB desconectado):
//   Frente: TRIG -> GPIO 23 · ECHO -> GPIO 33
//   Atrás:  TRIG -> GPIO 15 · ECHO -> GPIO 5
//   HC-SR04P (versión 3-5,5 V): VCC -> 3V3, GND -> GND. ECHO directo.
//   HC-SR04 clásico (solo 5 V): VCC -> 5V (VIN), GND -> GND, y el ECHO
//     por un DIVISOR: ECHO -- 1 kΩ -- GPIO -- 2 kΩ -- GND (5 V -> 3,3 V).
//     Sin divisor, el ECHO mete 5 V al GPIO 33 / GPIO 5.
//   GPIO 15 y GPIO 5 son pines de arranque: si la placa no arranca con
//   el módulo trasero puesto, desconéctalo, sube el sketch y vuelve a ponerlo.
//
// Monitor Serie (115200):
//   f = solo frente · a = solo atrás · b = los dos alternados (por defecto)
//   p = pausar/reanudar la impresión
// =====================================================================
#include <Arduino.h>

const uint8_t PIN_TRIG_FRENTE = 23;
const uint8_t PIN_TRIG_ATRAS  = 15;
const uint8_t PIN_ECHO_FRENTE = 33;
const uint8_t PIN_ECHO_ATRAS  = 5;

const uint32_t PERIODO_CICLO_MS  = 100;   // 1 ciclo = 100 ms
const uint32_t PERIODO_IMPRIME_MS = 200;
const float UMBRAL_PARADA_CM = 20.0f;
const float UMBRAL_AVISO_CM  = 50.0f;
const uint8_t FALLO_ECO_MAX    = 3;   // lecturas propias sin eco -> fallo
const uint8_t ECO_RECUPERA_MIN = 2;   // ecos buenos seguidos -> sano

// Medición por interrupción (como robot_integrado.ino)
volatile uint32_t inicioFrente = 0, pulsoFrente = 0;
volatile uint32_t inicioAtras  = 0, pulsoAtras  = 0;

void IRAM_ATTR isrEchoFrente() {
  if (digitalRead(PIN_ECHO_FRENTE)) inicioFrente = micros();
  else pulsoFrente = micros() - inicioFrente;
}
void IRAM_ATTR isrEchoAtras() {
  if (digitalRead(PIN_ECHO_ATRAS)) inicioAtras = micros();
  else pulsoAtras = micros() - inicioAtras;
}

struct Sensor {
  const char *nombre;
  float cm = 0.0f;        // 0 = nada en rango o sin eco
  uint8_t sinEco = 0, ecoOk = 0;
  bool ok = true;
  uint32_t disparos = 0, fallos = 0;
};
Sensor frente{"FRENTE"}, atras{"ATRAS "};

enum Modo { AMBOS, SOLO_FRENTE, SOLO_ATRAS };
Modo modo = AMBOS;
bool pausa = false;
bool turnoFrente = true;
bool hayDisparoPendiente = false;
uint32_t ciclo = 0, ultimoCiclo = 0, ultimaImpresion = 0;

// Ancho de pulso (us) -> cm. 0 = sin eco o fuera de rango.
float cmDesdePulso(uint32_t us) {
  if (us == 0) return 0.0f;
  float cm = us / 58.0f;
  if (cm < 2.0f) return 2.0f;
  if (cm > 400.0f) return 0.0f;   // pulso de timeout (~38 ms): nada en 4 m
  return cm;
}

void evaluar(Sensor &s, uint32_t pulso) {
  if (pulso == 0) {
    s.ecoOk = 0;
    if (s.sinEco < 255) s.sinEco++;
    if (s.ok && s.sinEco >= FALLO_ECO_MAX) {
      s.ok = false;
      s.fallos++;
      Serial.printf("!! FALLO sensor %s: %u lecturas sin eco (alerta fallo_sensor_%s)\n",
                    s.nombre, FALLO_ECO_MAX, &s == &frente ? "frente" : "atras");
    }
    s.cm = 0.0f;
  } else {
    s.sinEco = 0;
    if (s.ecoOk < 255) s.ecoOk++;
    if (!s.ok && s.ecoOk >= ECO_RECUPERA_MIN) {
      s.ok = true;
      Serial.printf("OK sensor %s recuperado\n", s.nombre);
    }
    s.cm = cmDesdePulso(pulso);
  }
}

void disparar(bool esFrente) {
  turnoFrente = esFrente;
  if (esFrente) { pulsoFrente = 0; frente.disparos++; }
  else          { pulsoAtras  = 0; atras.disparos++; }
  uint8_t trig = esFrente ? PIN_TRIG_FRENTE : PIN_TRIG_ATRAS;
  digitalWrite(trig, HIGH);
  delayMicroseconds(10);   // pulso de disparo de 10 us (no es un delay() de ms)
  digitalWrite(trig, LOW);
  hayDisparoPendiente = true;
}

const char *zona(const Sensor &s) {
  if (!s.ok) return "FALLO";
  if (s.cm == 0.0f) return "despejado (>4 m)";
  if (s.cm < UMBRAL_PARADA_CM) return "PARADA (<20 cm)";
  if (s.cm < UMBRAL_AVISO_CM)  return "aviso (<50 cm)";
  return "despejado";
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_TRIG_FRENTE, OUTPUT);
  pinMode(PIN_TRIG_ATRAS, OUTPUT);
  digitalWrite(PIN_TRIG_FRENTE, LOW);
  digitalWrite(PIN_TRIG_ATRAS, LOW);
  pinMode(PIN_ECHO_FRENTE, INPUT);
  pinMode(PIN_ECHO_ATRAS, INPUT);
  attachInterrupt(digitalPinToInterrupt(PIN_ECHO_FRENTE), isrEchoFrente, CHANGE);
  attachInterrupt(digitalPinToInterrupt(PIN_ECHO_ATRAS), isrEchoAtras, CHANGE);

  Serial.println();
  Serial.println("B03 · Ultrasónicos frente/atrás con turnos (banco)");
  Serial.println("Teclas: f solo frente | a solo atrás | b ambos | p pausa");
}

void loop() {
  uint32_t ahora = millis();

  if (ahora - ultimoCiclo >= PERIODO_CICLO_MS) {
    ultimoCiclo = ahora;
    // 1) Primero se evalúa el eco del disparo anterior (ya terminó: 100 ms > 38 ms)
    if (hayDisparoPendiente) {
      noInterrupts();
      uint32_t p = turnoFrente ? pulsoFrente : pulsoAtras;
      interrupts();
      evaluar(turnoFrente ? frente : atras, p);
      hayDisparoPendiente = false;
    }
    // 2) Después se dispara el sensor de turno
    bool tocaFrente = (modo == SOLO_FRENTE) ? true :
                      (modo == SOLO_ATRAS)  ? false : (ciclo % 2 == 0);
    disparar(tocaFrente);
    ciclo++;
  }

  if (!pausa && ahora - ultimaImpresion >= PERIODO_IMPRIME_MS) {
    ultimaImpresion = ahora;
    Serial.printf("FRENTE %6.1f cm %-18s | ATRAS %6.1f cm %-18s | disparos %lu/%lu\n",
                  frente.cm, zona(frente), atras.cm, zona(atras),
                  (unsigned long)frente.disparos, (unsigned long)atras.disparos);
  }

  while (Serial.available()) {
    char k = Serial.read();
    if (k == 'f')      { modo = SOLO_FRENTE; Serial.println("Modo: solo frente"); }
    else if (k == 'a') { modo = SOLO_ATRAS;  Serial.println("Modo: solo atrás"); }
    else if (k == 'b') { modo = AMBOS;       Serial.println("Modo: alternados"); }
    else if (k == 'p') pausa = !pausa;
  }
}
