@titulo Robot móvil para búsqueda y transporte de componentes en el laboratorio de la UCAB con aplicación de solicitudes y alertas

@resumen En los laboratorios de la Escuela de Ingeniería en Telecomunicaciones de la Universidad Católica Andrés Bello (UCAB), la entrega de componentes electrónicos es un proceso manual y centralizado que obliga a estudiantes y técnicos a desplazarse hasta el almacén y que no deja registro de qué se retira, quién lo solicita ni cuándo. Este trabajo tiene como objetivo desarrollar un prototipo funcional de robot móvil autónomo de bajo costo, integrado con una aplicación de solicitudes y un sistema de comunicación IoT, para el transporte y la trazabilidad de componentes, con alertas de seguridad ante manipulación no autorizada. El alcance se limita a un prototipo validado en una maqueta controlada del laboratorio. El sustento teórico abarca la robótica móvil de tracción diferencial, el seguimiento de línea con control PID, la odometría y la fusión de sensores inerciales, la re-localización por intensidad de señal de balizas Bluetooth de baja energía, el protocolo MQTT con niveles de calidad de servicio diferenciados y la detección de manipulación con un acelerómetro. La investigación es aplicada, de modalidad proyecto especial, con un diseño documental, de campo y experimental, y se organiza en siete fases durante 32 semanas. El prototipo se evalúa con siete criterios: precisión de navegación, éxito por segmento, tiempo de entrega, robustez de las alertas, autonomía energética, recuperación ante fallos y latencia de los mensajes por nivel de calidad de servicio, con al menos 20 repeticiones por ensayo. Los resultados y las conclusiones se incorporarán al completar la fase de pruebas.

@claves robot móvil, MQTT, navegación progresiva, trazabilidad, Internet de las cosas

# Introducción

En los laboratorios de la Escuela de Ingeniería en Telecomunicaciones de la UCAB, el almacén de componentes está ubicado en un punto fijo de la planta baja, por lo que estudiantes y técnicos deben desplazarse repetidamente para solicitar resistencias, sensores, microcontroladores y otros materiales. Este flujo genera interrupciones, reduce las horas efectivas de trabajo y, además, no existe un registro automatizado que permita conocer qué componentes se retiran, quién los solicita y en qué momento.

El problema central es, por tanto, la ausencia de un sistema automatizado de transporte interno y de trazabilidad de componentes. Para resolverlo, el objetivo general del trabajo es desarrollar un prototipo funcional de robot móvil autónomo de bajo costo, integrado con una aplicación de solicitudes y un sistema de comunicación IoT, para el transporte y la trazabilidad de componentes electrónicos en el laboratorio, incorporando un mecanismo de alertas de seguridad ante manipulación no autorizada.

El trabajo se justifica en cuatro planos. En lo práctico, reduce los desplazamientos y deja un registro de cada entrega. En lo tecnológico, propone una plataforma de bajo costo y replicable, en la línea de las plataformas robóticas académicas impresas en 3D [@c2:7]. En el área de las telecomunicaciones, aporta mediciones propias de la latencia y la fiabilidad de MQTT según su nivel de calidad de servicio (QoS) en una red real [@c2:9], y del uso de la intensidad de señal recibida (RSSI) de balizas BLE para corregir la posición en interiores [@c2:22]. Por último, la estrategia de navegación progresiva, que parte del seguimiento de línea y avanza hacia la navegación con odometría y fusión de sensores, reduce el riesgo técnico al validar cada etapa por separado [@c2:18].

El artículo se organiza de la siguiente manera: la sección II sintetiza el marco teórico, la sección III describe la metodología, la sección IV presentará los resultados y la sección V, las conclusiones.

# Marco teórico

## Robótica móvil y tracción diferencial

La robótica móvil estudia los mecanismos que permiten a un robot desplazarse en un entorno real para cumplir tareas de locomoción, percepción, localización y planificación de movimiento [@c2:11]. En interiores de espacio reducido se emplea la tracción diferencial, con dos ruedas motrices independientes y una rueda loca de apoyo, porque permite girar sobre el propio eje y controlar la trayectoria a partir de la velocidad relativa de las ruedas [@c2:11]. El prototipo adopta esta configuración sobre un chasis impreso en 3D, una estrategia que reduce costos y facilita la réplica del diseño [@c2:7].

## Seguimiento de línea y control PID

El seguimiento de línea guía al robot por rutas fijas mediante sensores ópticos reflectivos que distinguen una cinta de contraste del piso; el TCRT5000 integra un emisor infrarrojo y un fototransistor adecuados para esta tarea [@c2:12]. La corrección de la trayectoria se realiza con un controlador proporcional-integral-derivativo (PID), que calcula la acción sobre los motores a partir del error lateral, de su acumulación y de su variación [@c2:15].

## Odometría, fusión de sensores y re-localización

La odometría estima el desplazamiento a partir de los encoders de las ruedas, pero acumula errores sistemáticos y aleatorios que hacen crecer la incertidumbre de la pose [@c2:17]. Para acotarla, se combinan los encoders con la unidad inercial MPU-6050 [@c2:13] mediante un filtro complementario o un filtro de Kalman, solución de referencia para robots con recursos de cómputo limitados [@c2:18]. Como la estimación relativa sigue derivando, se añaden puntos de re-localización absoluta basados en el RSSI de balizas BLE fijas, técnica estudiada para el posicionamiento en interiores donde el GPS no es viable [@c2:21], [@c2:22].

## Protocolo MQTT y calidad de servicio

El intercambio de mensajes entre el robot, basado en el SoC ESP32 con Wi-Fi y BLE integrados [@c2:24], y la aplicación se realiza con MQTT, un protocolo ligero de publicación y suscripción estandarizado por OASIS [@c2:29]. Los clientes no se comunican directamente, sino a través de un broker, lo que desacopla ambos extremos. MQTT define tres niveles de QoS: QoS 0 entrega el mensaje a lo sumo una vez, QoS 1 al menos una vez y QoS 2 exactamente una vez [@c2:29]. Como un nivel más alto intercambia más paquetes, aumenta la fiabilidad a costa del retardo [@c2:9]. Por ello, el estado periódico del robot se publica con QoS 0, las órdenes de entrega con QoS 1 y las alertas de seguridad con QoS 2, y el mensaje de última voluntad informa de la desconexión del robot. La Fig. 1 resume esta arquitectura.

@figura media/propuesta/figura2.jpg | Arquitectura de mensajería MQTT del prototipo: tópicos y niveles de QoS.

## Aplicación, trazabilidad y alertas

La aplicación de solicitudes se desarrolla en Flutter [@c2:41] y se apoya en servicios de backend en la nube para la base de datos de pedidos y entregas, la autenticación de usuarios y las notificaciones *push* [@c2:38], [@c2:39], [@c2:40]. La seguridad física se aborda con el acelerómetro de la MPU-6050: una aceleración anómala mientras el robot no está en misión genera una alerta. El detector se evalúa con la tasa de detección (TD) y la tasa de falsas alarmas (TFA), y su umbral se elige sobre la curva ROC, que muestra el compromiso entre ambas [@c2:42].

# Metodología

## Modalidad, tipo y diseño de la investigación

El trabajo se enmarca en la modalidad de proyecto especial, que conduce a creaciones tangibles, como prototipos, que solucionan problemas demostrados [@upel]. La investigación es aplicada, porque emplea el conocimiento disponible para resolver un problema práctico y organiza sus objetivos en fases, tareas e hitos [@valerino], y es proyectiva, porque propone y desarrolla una solución a una necesidad diagnosticada [@hurtado]. El diseño combina tres estrategias [@arias]: documental, en la revisión de las fuentes y de cinco trabajos de grado previos; de campo, en la entrevista al personal del almacén y la observación del laboratorio; y experimental, en la evaluación del prototipo, en la que se manipulan el modo de navegación y el nivel de QoS y se miden sus efectos.

## Unidad de estudio y entorno de validación

La unidad de estudio es el sistema completo, formado por el robot, la aplicación con su backend y la red inalámbrica que los vincula. La validación se realiza en una maqueta controlada que reproduce el trayecto entre el almacén y los puestos de trabajo: una ruta guiada por cinta negra, dividida en segmentos con puntos de referencia de posición conocida y con dos balizas BLE en sus extremos. Quedan fuera del alcance la operación de varios robots, la navegación en entornos no mapeados y la manipulación automatizada de la carga.

## Procedimiento

El procedimiento se organiza en siete fases durante 32 semanas, cada una asociada a los objetivos específicos (OE) del trabajo y cerrada por un hito verificable, como resume la Tabla I. El núcleo es la fase IV, de navegación progresiva: el robot recorre primero la ruta con la línea mientras registra sus sensores, construye un mapa relativo, retira la dependencia de la línea por segmentos con retorno al modo línea si la desviación supera un umbral (*fallback*), fusiona encoders e IMU y corrige la deriva en las balizas BLE.

@tabla Fases del procedimiento metodológico
| Fase | Sem. | OE | Hito |
| --- | --- | --- | --- |
| I. Investigación y diseño conceptual | 4 | 2 | Requerimientos y tabla comparativa de hardware |
| II. Diseño mecánico y electrónico | 4 | 1, 3 | Planos del chasis, diagrama electrónico y arquitectura MQTT |
| III. Firmware de control y comunicaciones | 6 | 3, 4 | Firmware con pruebas unitarias de lectura, control y transmisión |
| IV. Navegación progresiva | 5 | 5 | Navegación validada por segmentos con su error de posición |
| V. Aplicación y backend | 5 | 6 | Aplicación integrada con trazabilidad de entregas |
| VI. Integración y sistema de alertas | 3 | 7 | Prototipo integrado con alertas operativas |
| VII. Pruebas, validación y documentación | 5 | 8, 9 | Informe de resultados y documento final |

## Criterios de validación y análisis de datos

El prototipo se evalúa con siete criterios, operacionalizados como métricas con un criterio de aceptación fijado antes de medir (Tabla II). Cada ensayo se repite al menos 20 veces. Las magnitudes continuas se resumen con la media, la desviación estándar, el máximo y, para el error de posición, la raíz del error cuadrático medio [@c2:11]; las proporciones se acompañan de su intervalo de confianza al 95 % por el método exacto de Clopper y Pearson [@clopper]. El tiempo de entrega y el error de posición se comparan entre el modo línea y el modo híbrido o autónomo, y la latencia, entre los tres niveles de QoS.

@tabla Criterios de validación y criterios de aceptación preliminares
| Criterio | Métrica | Aceptación preliminar |
| --- | --- | --- |
| Precisión de navegación | Error de posición (cm) | Medio ≤ 5 cm; máximo ≤ 10 cm |
| Éxito por segmento | Segmentos sin *fallback* (%) | ≥ 80 % |
| Tiempo de entrega | Ciclo solicitud–entrega (s) | ≤ 3 min; híbrido ≤ +10 % frente a línea |
| Robustez de las alertas | TD y TFA (%) | TD ≥ 95 %; TFA ≤ 5 %; aviso en ≤ 5 s |
| Consumo energético | Autonomía (h) | ≥ 2 h de operación continua |
| Recuperación ante fallo | Tiempo a modo seguro (s) | ≤ 2 s; desconexión avisada en < 30 s |
| Latencia de comunicación | RTT por nivel de QoS (ms) | Mediana ≤ 200, 300 y 500 ms (QoS 0, 1 y 2) |

# Resultados

# Conclusiones
