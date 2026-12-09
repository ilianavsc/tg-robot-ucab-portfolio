// =====================================================================
// B05 · L298N SIN motores: LEDs o multímetro (prueba de banco)
// =====================================================================
// Qué prueba:
//   1. Que cada canal del L298N obedece al sentido (IN1/IN2, IN3/IN4).
//   2. Que el PWM por ENA/ENB (20 kHz, 10 bits, core 3.x) regula la salida.
//   3. Que el freno (IN = LOW, LOW) deja la salida en 0.
//   Usa la misma moverMotor() que robot_integrado.ino.
//
// Pines (iguales al firmware):
//   Motor izq. (canal A): ENA 25 (PWM) · IN1 26 · IN2 27 -> OUT1/OUT2
//   Motor der. (canal B): ENB 14 (PWM) · IN3 4  · IN4 13 -> OUT3/OUT4
//   QUITAR los puentes (jumpers) de ENA y ENB del L298N: si se quedan,
//   el canal va siempre al 100 % y además unen el GPIO a 5 V.
//
// Carga de prueba en cada salida, en lugar del motor (ver la guía):
//   OUT1 -- 1 kΩ -- [LED rojo  ->|] -- OUT2
//                 \- [LED verde |<-] -/      (dos LEDs en antiparalelo)
//   Adelante enciende uno, atrás el otro, freno ninguno. La resistencia
//   de 1 kΩ (mín. 1/4 W) limita la corriente a ~8 mA con la 3S.
//   O bien: multímetro en DC V entre OUT1 y OUT2 con una resistencia de
//   1 kΩ como carga (sin carga, el L298N da lecturas raras).
//
// Monitor Serie (115200), como el firmware:
//   w adelante · s atrás · a izquierda · d derecha · espacio o x frenar
//   + / - velocidad (pasos de 5 %) · 1 solo canal A · 2 solo canal B · 3 ambos
//   q secuencia automática (adelante, freno, atrás, freno, rampa) · q otra vez para pararla
// =====================================================================
#include <Arduino.h>

const uint8_t PIN_ENA = 25, PIN_IN1 = 26, PIN_IN2 = 27;
const uint8_t PIN_ENB = 14, PIN_IN3 = 4,  PIN_IN4 = 13;

const uint32_t PWM_HZ   = 20000;
const uint8_t  PWM_BITS = 10;
const int      PWM_MAX  = (1 << PWM_BITS) - 1;
const float    PASO_VEL = 0.05f;

float vel = 0.50f;            // 0 a 1
int8_t dirIzq = 0, dirDer = 0;
bool usarA = true, usarB = true;
bool secuencia = false;
uint8_t pasoSec = 0;
uint32_t inicioPaso = 0, ultimaImpresion = 0;

float limitar(float x, float a, float b) { return x < a ? a : (x > b ? b : x); }

// Positivo = adelante, negativo = atrás, 0 = frena (IN1 = IN2 = LOW)
void moverMotor(uint8_t pinEn, uint8_t pinA, uint8_t pinB, float pwm) {
  if (pwm > 0.001f)       { digitalWrite(pinA, HIGH); digitalWrite(pinB, LOW); }
  else if (pwm < -0.001f) { digitalWrite(pinA, LOW);  digitalWrite(pinB, HIGH); }
  else                    { digitalWrite(pinA, LOW);  digitalWrite(pinB, LOW); pwm = 0.0f; }
  pwm = limitar(pwm, -1.0f, 1.0f);
  ledcWrite(pinEn, (int)(fabsf(pwm) * PWM_MAX + 0.5f));
}

void aplicar(float pwmIzq, float pwmDer) {
  moverMotor(PIN_ENA, PIN_IN1, PIN_IN2, usarA ? pwmIzq : 0.0f);
  moverMotor(PIN_ENB, PIN_IN3, PIN_IN4, usarB ? pwmDer : 0.0f);
}

void ordenar(int8_t i, int8_t d) {
  dirIzq = i; dirDer = d;
  aplicar(dirIzq * vel, dirDer * vel);
}

void imprimirEstado(const char *titulo, float pwmIzq, float pwmDer) {
  // Lo que deberías medir: ENA/ENB en el ESP32 ≈ 3,3 V × duty (promedio);
  // OUT1-OUT2 ≈ (Vbat - ~2 V de caída del L298N) × duty, con signo.
  Serial.printf("%-10s | A: IN1=%d IN2=%d duty %3.0f %% | B: IN3=%d IN4=%d duty %3.0f %% | "
                "ENA≈%.2f V ENB≈%.2f V\n",
                titulo,
                digitalRead(PIN_IN1), digitalRead(PIN_IN2), fabsf(usarA ? pwmIzq : 0) * 100,
                digitalRead(PIN_IN3), digitalRead(PIN_IN4), fabsf(usarB ? pwmDer : 0) * 100,
                3.3f * fabsf(usarA ? pwmIzq : 0), 3.3f * fabsf(usarB ? pwmDer : 0));
}

// Secuencia automática: 3 s por paso, sin delay()
void correrSecuencia(uint32_t ahora) {
  const uint32_t DURACION_MS = 3000;
  if (ahora - inicioPaso < DURACION_MS && pasoSec != 4) return;
  float pI = 0, pD = 0;
  const char *nombre = "";
  switch (pasoSec) {
    case 0: pI = pD = vel;  nombre = "adelante"; break;
    case 1: pI = pD = 0;    nombre = "freno";    break;
    case 2: pI = pD = -vel; nombre = "atras";    break;
    case 3: pI = pD = 0;    nombre = "freno";    break;
    case 4: {   // rampa 0 -> 100 % en 5 s, el LED debe ir subiendo de brillo
      float t = (ahora - inicioPaso) / 5000.0f;
      if (t >= 1.0f) { pasoSec = 0; inicioPaso = ahora; aplicar(0, 0); return; }
      pI = pD = t;
      aplicar(pI, pD);
      if (ahora - ultimaImpresion >= 500) { ultimaImpresion = ahora; imprimirEstado("rampa", pI, pD); }
      return;
    }
  }
  aplicar(pI, pD);
  imprimirEstado(nombre, pI, pD);
  pasoSec++;
  inicioPaso = ahora;
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_IN1, OUTPUT); pinMode(PIN_IN2, OUTPUT);
  pinMode(PIN_IN3, OUTPUT); pinMode(PIN_IN4, OUTPUT);
  ledcAttach(PIN_ENA, PWM_HZ, PWM_BITS);   // CORE 3.x
  ledcAttach(PIN_ENB, PWM_HZ, PWM_BITS);
  aplicar(0, 0);

  Serial.println();
  Serial.println("B05 · L298N sin motores (banco)");
  Serial.println("Teclas: w s a d | espacio/x frenar | + - velocidad | 1 A | 2 B | 3 ambos | q secuencia");
  imprimirEstado("freno", 0, 0);
}

void loop() {
  uint32_t ahora = millis();
  if (secuencia) correrSecuencia(ahora);

  while (Serial.available()) {
    char k = Serial.read();
    if (k == '\n' || k == '\r') continue;
    if (k == 'q') {
      secuencia = !secuencia;
      pasoSec = 0;
      inicioPaso = ahora - 3000;   // arranca enseguida
      if (!secuencia) { ordenar(0, 0); Serial.println("Secuencia detenida"); }
      continue;
    }
    secuencia = false;
    if (k == 'w')                   ordenar(+1, +1);
    else if (k == 's')              ordenar(-1, -1);
    else if (k == 'a')              ordenar(-1, +1);   // gira a la izquierda
    else if (k == 'd')              ordenar(+1, -1);   // gira a la derecha
    else if (k == ' ' || k == 'x')  ordenar(0, 0);
    else if (k == '+' || k == '=')  { vel = limitar(vel + PASO_VEL, 0, 1); ordenar(dirIzq, dirDer); }
    else if (k == '-')              { vel = limitar(vel - PASO_VEL, 0, 1); ordenar(dirIzq, dirDer); }
    else if (k == '1')              { usarA = true;  usarB = false; ordenar(dirIzq, dirDer); }
    else if (k == '2')              { usarA = false; usarB = true;  ordenar(dirIzq, dirDer); }
    else if (k == '3')              { usarA = true;  usarB = true;  ordenar(dirIzq, dirDer); }
    else continue;
    imprimirEstado(k == ' ' ? "frenar" : String(k).c_str(), dirIzq * vel, dirDer * vel);
  }
}
