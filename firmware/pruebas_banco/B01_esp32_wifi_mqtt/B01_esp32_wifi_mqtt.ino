// =====================================================================
// B01 · ESP32 + Wi-Fi + MQTT (prueba de banco, sin motores)
// =====================================================================
// Qué prueba:
//   1. Que el ESP32 arranca y habla por el Monitor Serie a 115200.
//   2. Que se conecta al Wi-Fi (2,4 GHz) y obtiene IP.
//   3. Que se conecta al broker con la librería MQTT de 256dpi.
//   4. Que publica un latido cada 2 s (QoS 0), responde a un eco (QoS 1)
//      y manda una alerta de prueba con QoS 2.
//   5. Que reconecta solo si se cae el Wi-Fi o el broker (sin delay()).
//
// Conexiones: SOLO el cable USB-C de datos. Nada más conectado.
//
// Antes de compilar:
//   - Copia firmware/secrets_ejemplo.h a ESTA carpeta con el nombre secrets.h
//     y pon tu red y tu clave (secrets.h está en .gitignore: no se sube).
//   - Librería "MQTT" de Joel Gaehwiler (256dpi). NO PubSubClient.
//
// Tópicos de banco (NO son los del robot, para no ensuciar la app):
//   ucab-tg-sf/banco/latido     ESP32 -> PC   QoS 0   cada 2 s
//   ucab-tg-sf/banco/eco        PC -> ESP32   QoS 1   (cualquier texto)
//   ucab-tg-sf/banco/eco/resp   ESP32 -> PC   QoS 1   devuelve el texto
//   ucab-tg-sf/banco/alerta     ESP32 -> PC   QoS 2   tecla t o botón BOOT
//   ucab-tg-sf/banco/conexion   LWT retenido: "conectado" / "desconectado"
//
// Monitor Serie (115200): t = alerta QoS 2 · i = info de red · r = forzar
// reconexión MQTT.
// =====================================================================
#include <Arduino.h>
#include <WiFi.h>
#include <MQTT.h>
#include "secrets.h"   // WIFI_SSID, WIFI_PASS, MQTT_BROKER, MQTT_PUERTO

const uint8_t PIN_BOOT = 0;   // botón BOOT (activo en bajo)

const char* T_LATIDO   = "ucab-tg-sf/banco/latido";
const char* T_ECO      = "ucab-tg-sf/banco/eco";
const char* T_ECO_RESP = "ucab-tg-sf/banco/eco/resp";
const char* T_ALERTA   = "ucab-tg-sf/banco/alerta";
const char* T_CONEXION = "ucab-tg-sf/banco/conexion";

const uint32_t PERIODO_LATIDO_MS = 2000;
const uint32_t REINTENTO_WIFI_MS = 5000;
const uint32_t REINTENTO_MQTT_MS = 3000;
const uint32_t TIMEOUT_MQTT_MS   = 1000;
const uint32_t ANTIRREBOTE_MS    = 50;

WiFiClient red;
MQTTClient mqtt(512);

enum FaseRed { ESPERANDO_WIFI, CONECTANDO_MQTT, LISTO };
FaseRed fase = ESPERANDO_WIFI;

uint32_t ultimoIntento   = 0;
uint32_t ultimoLatido    = 0;
uint32_t inicioConexion  = 0;   // para medir cuánto tarda en conectar
uint32_t latidosEnviados = 0;
uint32_t ecosRecibidos   = 0;
uint32_t alertasEnviadas = 0;
uint32_t reconexiones    = 0;
char idCliente[32];

// ---------------------------------------------------------------------
void alRecibir(String &topico, String &mensaje) {
  // Se ejecuta dentro de mqtt.loop(): nada lento aquí.
  ecosRecibidos++;
  Serial.print("[MQTT] recibido en ");
  Serial.print(topico);
  Serial.print(": ");
  Serial.println(mensaje);
  if (topico == T_ECO) {
    mqtt.publish(T_ECO_RESP, String("eco:") + mensaje, false, 1);
  }
}

bool conectarMQTT() {
  Serial.print("[MQTT] conectando a ");
  Serial.print(MQTT_BROKER);
  Serial.print(" como ");
  Serial.println(idCliente);
  uint32_t t0 = millis();
  if (!mqtt.connect(idCliente)) {
    Serial.print("[MQTT] fallo. lastError=");
    Serial.print((int)mqtt.lastError());
    Serial.print(" returnCode=");
    Serial.println((int)mqtt.returnCode());
    return false;
  }
  Serial.print("[MQTT] conectado en ");
  Serial.print(millis() - t0);
  Serial.println(" ms");
  mqtt.publish(T_CONEXION, "conectado", true, 1);
  mqtt.subscribe(T_ECO, 1);
  return true;
}

void gestionarRed() {
  uint32_t ahora = millis();
  switch (fase) {
    case ESPERANDO_WIFI:
      if (WiFi.status() == WL_CONNECTED) {
        Serial.print("[WiFi] conectado en ");
        Serial.print(ahora - inicioConexion);
        Serial.print(" ms · IP ");
        Serial.print(WiFi.localIP());
        Serial.print(" · RSSI ");
        Serial.print(WiFi.RSSI());
        Serial.println(" dBm");
        fase = CONECTANDO_MQTT;
        ultimoIntento = ahora - REINTENTO_MQTT_MS;   // intenta ya
      } else if (ahora - ultimoIntento >= REINTENTO_WIFI_MS) {
        ultimoIntento = ahora;
        Serial.println("[WiFi] reintentando...");
        WiFi.disconnect();
        WiFi.begin(WIFI_SSID, WIFI_PASS);
      }
      break;

    case CONECTANDO_MQTT:
      if (WiFi.status() != WL_CONNECTED) {
        Serial.println("[WiFi] caído");
        fase = ESPERANDO_WIFI;
        ultimoIntento = ahora;
        inicioConexion = ahora;
        break;
      }
      if (ahora - ultimoIntento < REINTENTO_MQTT_MS) break;
      ultimoIntento = ahora;
      if (conectarMQTT()) fase = LISTO;   // bloquea como máximo TIMEOUT_MQTT_MS
      break;

    case LISTO:
      if (WiFi.status() != WL_CONNECTED) {
        Serial.println("[WiFi] caído");
        reconexiones++;
        fase = ESPERANDO_WIFI;
        ultimoIntento = ahora;
        inicioConexion = ahora;
      } else if (!mqtt.connected()) {
        Serial.println("[MQTT] caído");
        reconexiones++;
        fase = CONECTANDO_MQTT;
        ultimoIntento = ahora;
      }
      break;
  }
}

void enviarAlerta(const char *origen) {
  if (fase != LISTO) {
    Serial.println("[ALERTA] sin MQTT: no se envía");
    return;
  }
  alertasEnviadas++;
  String json = String("{\"tipo\":\"prueba_banco\",\"origen\":\"") + origen +
                "\",\"n\":" + alertasEnviadas + ",\"ms\":" + millis() + "}";
  bool ok = mqtt.publish(T_ALERTA, json, false, 2);
  Serial.print("[ALERTA] QoS 2 ");
  Serial.print(ok ? "enviada: " : "FALLÓ: ");
  Serial.println(json);
}

void imprimirInfo() {
  Serial.println("---- info ----");
  Serial.print("MAC: ");            Serial.println(WiFi.macAddress());
  Serial.print("Wi-Fi: ");          Serial.println(WiFi.status() == WL_CONNECTED ? "conectado" : "NO");
  Serial.print("IP: ");             Serial.println(WiFi.localIP());
  Serial.print("RSSI (dBm): ");     Serial.println(WiFi.RSSI());
  Serial.print("MQTT: ");           Serial.println(mqtt.connected() ? "conectado" : "NO");
  Serial.print("Latidos: ");        Serial.println(latidosEnviados);
  Serial.print("Ecos recibidos: "); Serial.println(ecosRecibidos);
  Serial.print("Alertas QoS 2: ");  Serial.println(alertasEnviadas);
  Serial.print("Reconexiones: ");   Serial.println(reconexiones);
  Serial.print("Heap libre: ");     Serial.println(ESP.getFreeHeap());
  Serial.println("--------------");
}

// ---------------------------------------------------------------------
void setup() {
  Serial.begin(115200);
  pinMode(PIN_BOOT, INPUT_PULLUP);

  Serial.println();
  Serial.println("B01 · ESP32 + Wi-Fi + MQTT (banco)");
  Serial.print("Chip: ");
  Serial.print(ESP.getChipModel());
  Serial.print(" rev ");
  Serial.print(ESP.getChipRevision());
  Serial.print(" · ");
  Serial.print(ESP.getCpuFreqMHz());
  Serial.println(" MHz");

  // ID de cliente único (dos clientes con el mismo ID se patean en el broker)
  uint64_t mac = ESP.getEfuseMac();
  snprintf(idCliente, sizeof(idCliente), "banco-%04X%08X",
           (uint16_t)(mac >> 32), (uint32_t)mac);

  if (String(WIFI_SSID) == "TU_RED_WIFI") {
    Serial.println("AVISO: edita secrets.h con tu red y tu clave");
  }

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  inicioConexion = millis();
  ultimoIntento  = millis();

  mqtt.begin(MQTT_BROKER, MQTT_PUERTO, red);
  red.setTimeout(TIMEOUT_MQTT_MS);
  mqtt.setOptions(15, true, TIMEOUT_MQTT_MS);   // keepAlive 15 s
  mqtt.setWill(T_CONEXION, "desconectado", true, 1);
  mqtt.onMessage(alRecibir);

  Serial.println("Teclas: t alerta QoS 2 | i info | r reconectar MQTT");
}

void loop() {
  uint32_t ahora = millis();

  gestionarRed();
  if (fase == LISTO) mqtt.loop();

  // Latido cada 2 s
  if (fase == LISTO && ahora - ultimoLatido >= PERIODO_LATIDO_MS) {
    ultimoLatido = ahora;
    latidosEnviados++;
    String json = String("{\"n\":") + latidosEnviados +
                  ",\"ms\":" + ahora +
                  ",\"rssi\":" + WiFi.RSSI() +
                  ",\"heap\":" + ESP.getFreeHeap() + "}";
    mqtt.publish(T_LATIDO, json, false, 0);
    Serial.print("[LATIDO] ");
    Serial.println(json);
  }

  // Botón BOOT con antirrebote por millis()
  static bool bootAntes = HIGH;
  static uint32_t cambioBoot = 0;
  bool boot = digitalRead(PIN_BOOT);
  if (boot != bootAntes && ahora - cambioBoot >= ANTIRREBOTE_MS) {
    cambioBoot = ahora;
    bootAntes = boot;
    if (boot == LOW) enviarAlerta("boton_boot");
  }

  // Teclado
  while (Serial.available()) {
    char k = Serial.read();
    if (k == 't')      enviarAlerta("teclado");
    else if (k == 'i') imprimirInfo();
    else if (k == 'r') {
      Serial.println("[MQTT] desconexión forzada para probar la reconexión");
      mqtt.disconnect();
    }
  }
}
