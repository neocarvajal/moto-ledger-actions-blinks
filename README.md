# MotoLedger Trust Layer · Solana Actions & Blinks

**MotoLedger Trust Layer** extiende MotoLedger para que un cliente pueda reclamar un servicio de fidelización desde cualquier lugar, revisar quién está detrás de la operación y firmar con su propia wallet. Después, el concesionario puede consultar el canje y verificarlo cuando el cliente acuda al taller.

El proyecto toma el flujo de canje Token-2022 de MotoLedger y lo lleva a una experiencia compartible mediante **Solana Actions y Blinks**. La prioridad no es mostrar un botón aislado: es ofrecer una operación verificable con información suficiente para que el cliente sepa qué concesionario, qué cuenta y qué beneficio está autorizando.

> **Estado del proyecto:** ya existe una primera base de integración: endpoint Action GET/POST, descubrimiento `actions.json` y página Trust Layer. La Action reutiliza una sesión de canje existente y solo entrega la transacción parcialmente firmada por el concesionario cuando la wallet coincide y las cuentas vuelven a validarse en Solana. La activación remota completa —preparación de la transacción desde el dashboard sin depender del primer acceso QR y callback/verificación del envío desde la wallet— sigue pendiente de completar y probar.

<p align="center">
  <img src="assets/moto-ledger-dashboard.png" alt="Dashboard de MotoLedger" width="100%">
</p>

| Recurso | Referencia |
| --- | --- |
| Programa Anchor de MotoLedger | [Ver programa en Solana Explorer · Devnet](https://explorer.solana.com/address/64dHKqRTBciEidqLJqCvTWEGWkR1QqyYDZgomMt9AWCj?cluster=devnet) |
| Proyecto | [neocarvajal/moto-ledger-actions-blinks](https://github.com/neocarvajal/moto-ledger-actions-blinks) |
| Red de desarrollo | Solana Devnet |

---

## 1. Objetivo de la entrega del bootcamp

Construir una integración funcional de **Solana Actions y Blinks** conectada con el programa real de MotoLedger.

La demostración principal será un cliente que reclama un servicio con puntos Token-2022 sin tener que estar físicamente en el concesionario. Antes de firmar, la página presenta una capa de confianza con los datos del concesionario, la identidad del cliente asociada a la wallet y el detalle exacto del canje.

La integración debe demostrar los conceptos del taller:

| Concepto | Cómo se aplica en MotoLedger |
| --- | --- |
| **Solana Action** | API HTTP: GET publica los metadatos de la acción y POST prepara la transacción que se devolverá para firma. |
| **Blink** | Experiencia visual que presenta el beneficio, la identidad verificada y el botón para iniciar el canje. |
| **Descubrimiento** | actions.json relaciona la página Blink con el endpoint de la Action. |
| **Wallet y firma** | El cliente conecta la wallet vinculada a su registro y firma la transacción en su propia wallet. El servidor no guarda claves privadas ni firma en nombre del cliente. |
| **Programa Solana** | Anchor valida las cuentas, las relaciones y las condiciones del canje; Token-2022 gestiona los puntos. |
| **PDA y recibo** | El canje se relaciona con las cuentas de MotoLedger y puede verificarse on-chain mediante su recibo. |

La operación elegida es el **canje remoto de puntos por un servicio del concesionario**. No se utiliza el ejemplo de venta de café del material de referencia: se aplica el mismo patrón técnico de Actions a una operación real del dominio MotoLedger.

## 2. El problema que resuelve

Actualmente, el dashboard permite al concesionario iniciar una solicitud de canje y mostrar un QR al cliente en el mostrador. El cliente escanea el QR, conecta la wallet vinculada y autoriza la operación.

Con el Blink, el concesionario podrá compartir un enlace del beneficio. El cliente podrá abrirlo desde WhatsApp, redes sociales u otro canal, revisar la información y reclamarlo sin acudir primero al establecimiento.

**El canje y la prestación del servicio son momentos distintos:**

1. El cliente reclama el beneficio y autoriza el uso de sus puntos.
2. MotoLedger registra y permite verificar el canje.
3. Cuando el cliente visita el taller, el personal consulta ese registro y comprueba que corresponde al concesionario y al cliente.
4. El concesionario confirma la atención del servicio mediante el flujo administrativo definido para ello.

Una transacción confirmada demuestra que se ejecutó la operación on-chain; por sí sola no demuestra que el mecánico haya prestado físicamente el servicio. La interfaz y los estados deben conservar esa diferencia.

## 3. MotoLedger Trust Layer: información antes de firmar

La página Blink debe permitir que el cliente compruebe el contexto de la operación antes de autorizarla.

### Identidad del concesionario

- Nombre comercial registrado.
- Dirección pública de la cuenta del concesionario.
- Wallet owner asociada y estado de autorización.
- Programa de fidelización y mint Token-2022 correspondiente.
- Estado del catálogo y del servicio que se ofrece.

### Identidad del cliente

- Nombre del cliente registrado en MotoLedger.
- Identificador de cliente.
- Wallet conectada y wallet vinculada en la cuenta de MotoLedger.
- Moto o venta relacionada cuando sea necesaria para validar la elegibilidad.
- Puntos disponibles y costo del servicio.

### Detalle de la operación

- Nombre y descripción del servicio.
- Cantidad exacta de puntos que se utilizarán.
- Mint del token de fidelización.
- Concesionario al que pertenece el beneficio.
- Resultado esperado: canje registrado, pendiente de utilización en el taller.

> **Privacidad:** no se deben exponer cédulas completas, teléfonos, datos privados ni información de otros clientes en metadatos públicos de una Action. La identidad debe verificarse contra las cuentas de MotoLedger; la página solo debe mostrar los campos mínimos necesarios. Las direcciones de wallet pueden abreviarse visualmente, conservando una forma de inspeccionarlas completas.

La etiqueta «Verificado» solo debe mostrarse cuando el servidor haya contrastado las cuentas y relaciones con la información on-chain. Un nombre recibido como parámetro de URL o enviado por el navegador no es una prueba de identidad.

## 4. Flujo funcional previsto

~~~mermaid
sequenceDiagram
    actor Cliente
    participant Blink as Blink / Trust Layer
    participant API as Solana Actions API
    participant Solana as MotoLedger en Solana
    participant Wallet as Wallet del cliente
    participant Dashboard as Dashboard del concesionario

    Cliente->>Blink: Abre enlace compartido
    Blink->>API: GET metadatos de la Action
    API->>Solana: Consulta concesionario, cliente y catálogo
    Solana-->>API: Cuentas y estado actuales
    API-->>Blink: Contexto verificable de la operación
    Cliente->>Blink: Conecta wallet
    Blink->>API: POST con la wallet pública
    API->>Solana: Revalida elegibilidad y construye transacción
    Solana-->>API: Datos actuales para preparar la operación
    API-->>Blink: Transacción sin firmar
    Blink->>Wallet: Solicita revisión y firma
    Wallet-->>Solana: Envía la transacción firmada
    Solana-->>Blink: Confirmación / firma
    Dashboard->>Solana: Consulta el recibo del canje
    Solana-->>Dashboard: Registro verificable
~~~

### Responsabilidad de cada parte

- **GET:** describe la Action y permite cargar el contexto de confianza. La información de identidad se obtiene de fuentes verificables; no se confía en campos arbitrarios del enlace.
- **POST:** recibe la dirección pública de la wallet, vuelve a comprobar la elegibilidad y devuelve una transacción sin firmar.
- **Wallet:** presenta la transacción al cliente y aporta la firma. El cliente puede rechazarla.
- **Programa Anchor:** vuelve a validar las condiciones críticas durante la ejecución. La validación del servidor no sustituye las restricciones on-chain.
- **Dashboard:** consulta los recibos y permite al concesionario verificar el canje cuando el cliente acude al taller.

El endpoint no debe recibir ni almacenar frases semilla o claves privadas.

## 5. Estado actual del repositorio

El repositorio parte de la aplicación MotoLedger y del flujo de canje por QR. La primera capa de Actions/Blinks ya está añadida sobre esa base. Todavía no debe considerarse un flujo remoto completo: la preparación inicial de la transacción depende del estado de la sesión que hoy inicia el flujo QR.

### Componentes existentes

| Componente | Estado y responsabilidad |
| --- | --- |
| Dashboard de concesionario | Aplicación Next.js que consulta y administra datos de MotoLedger. |
| Módulo de canje de servicios | Selecciona cliente, venta, servicio, puntos y kilometraje; prepara el flujo de canje. |
| QR de canje | Abre /canjear-servicio/[token] para que el cliente conecte su wallet y revise la operación. |
| Sesión temporal | app/lib/service-redemption-store.ts utiliza Upstash Redis con una vigencia de cinco minutos y transiciones de estado controladas. |
| Validación on-chain | app/lib/service-redemption-chain-validation.ts contrasta el owner, el concesionario, el cliente, la wallet vinculada, el mint y el servicio activo del catálogo. |
| Firma del cliente | app/canjear-servicio/[token]/service-redemption-client.tsx verifica la intención y solicita la firma a la wallet vinculada. |
| Verificación del recibo | La página consulta la PDA del recibo de canje para comprobar que coincide con la solicitud. |
| Cliente Codama | app/lib/moto-ledger/ contiene los clientes y tipos generados para interactuar con el programa. |

### Integración Actions/Blinks

| Componente | Estado |
| --- | --- |
| Endpoint Action GET | Implementado. Publica metadatos y contexto de confianza sin exponer la identificación completa del cliente. Revalida las cuentas principales contra Solana. |
| Endpoint Action POST | Implementado como entrega de la transacción ya preparada y parcialmente firmada por el owner. Comprueba la wallet solicitante, la firma del concesionario y vuelve a validar la intención on-chain. No construye todavía una transacción nueva para un canje remoto. |
| `actions.json` | Implementado en `/actions.json` para mapear las páginas de canje a la API Action. |
| Página Blink Trust Layer | Implementada en `/blink/[token]`. Presenta concesionario, cliente con identificación enmascarada, wallet, servicio, puntos y advertencia sobre el alcance del recibo. |
| Preparación remota desde el dashboard | Pendiente. El owner debe poder autorizar la transacción antes de compartir el enlace, sin requerir que el cliente abra primero el QR. |
| Callback y verificación del envío desde Blink | Pendiente. Debe registrar la firma enviada por la wallet y verificar la PDA del recibo para sincronizar el dashboard. |
| Módulo de canjes | El historial existente consulta recibos on-chain; falta integrar explícitamente el origen Blink y su seguimiento. |

## 6. Validaciones de seguridad

La Action debe tratar todos los datos que llegan del navegador como entrada no confiable. Antes de construir la transacción, debe consultar las cuentas reales del programa.

Como mínimo, la validación debe comprobar:

1. Que la cuenta del concesionario existe y pertenece al programa esperado.
2. Que el owner que administra el concesionario coincide con la autoridad registrada.
3. Que la cuenta del cliente existe y corresponde al concesionario/owner esperado.
4. Que la PDA de wallet vinculada relaciona al cliente con la wallet que intenta firmar.
5. Que el programa de fidelización y el mint Token-2022 corresponden al concesionario.
6. Que el catálogo pertenece al concesionario y el servicio está activo.
7. Que el costo de puntos enviado al cliente coincide con el valor actual del catálogo.
8. Que el cliente cumple las condiciones del canje y dispone del saldo necesario.
9. Que la transacción contiene únicamente las instrucciones y cuentas previstas para esa operación.
10. Que el programa Anchor vuelve a validar las condiciones críticas al ejecutar la transacción.

Los mensajes de error deben distinguir, al menos, cliente inexistente, wallet no vinculada, concesionario incorrecto, servicio inactivo, puntos insuficientes, canje duplicado y sesión expirada.

**No basta con mostrar los datos correctos en pantalla.** El contenido que ve el cliente debe corresponder a la misma intención y a las mismas cuentas que se incluyen en la transacción que firma.

## 7. Instalación y ejecución local

### Requisitos

- Node.js 24 o superior.
- npm.
- Git.
- Una wallet compatible con Solana Wallet Standard.
- SOL de Devnet para las pruebas que requieran enviar transacciones.
- Una instancia de Upstash Redis para el flujo de sesiones QR existente.

### Clonar e instalar

~~~bash
git clone https://github.com/neocarvajal/moto-ledger-actions-blinks.git
cd moto-ledger-actions-blinks
npm install
~~~

### Variables de entorno

Crea .env.local en la raíz del proyecto. No subas este archivo al repositorio.

El flujo QR existente necesita:

~~~dotenv
UPSTASH_REDIS_REST_URL=https://<tu-instancia>.upstash.io
UPSTASH_REDIS_REST_TOKEN=<tu-token-privado>
~~~

La configuración de NEXT_PUBLIC_APP_URL puede utilizarse para declarar el origen público permitido durante desarrollo, según next.config.ts:

~~~dotenv
NEXT_PUBLIC_APP_URL=http://localhost:3000
~~~

El cliente Solana define endpoints por cluster en app/lib/solana-client.ts. Devnet utiliza por defecto https://api.devnet.solana.com; no se requiere una clave privada en el servidor para firmar las transacciones del cliente.

Cuando se incorpore la API pública de Actions, sus variables específicas (si las necesita el despliegue) se documentarán aquí junto con su uso. No se deben inventar ni reutilizar variables de otros proyectos.

### Ejecutar

~~~bash
npm run dev
~~~

Abre [http://localhost:3000](http://localhost:3000).

### Comprobaciones del proyecto

~~~bash
npm run typecheck
npm run lint
npm run test
npm run build
npm run ci
~~~

La prueba de integración Devnet disponible se ejecuta con:

~~~bash
npm run test:devnet
~~~

Esta última prueba requiere que la configuración y las cuentas de Devnet correspondan al escenario de integración. No equivale a una prueba unitaria simulada.

## 8. Evidencias que debe incluir la entrega

La documentación y las capturas deben distinguir entre una prueba local y una operación realmente ejecutada en Solana Devnet.

| Evidencia | Qué debe demostrar |
| --- | --- |
| **Action GET** | Respuesta HTTP con los metadatos de la Action y el contexto esperado. |
| **Action POST** | Respuesta con una transacción sin firmar para la wallet correcta. |
| **Descubrimiento** | actions.json relaciona la URL Blink con su endpoint Action. |
| **Blink / Trust Layer** | El cliente ve concesionario, identidad vinculada, servicio, puntos y wallet antes de firmar. |
| **Firma de wallet** | La wallet del cliente muestra la transacción y el cliente la aprueba. |
| **Devnet Explorer** | Firma confirmada, programa correcto y resultado exitoso. |
| **Estado antes/después** | Saldo Token-2022 y recibo de canje contrastados con las cuentas de MotoLedger. |
| **Caso negativo** | Cliente inexistente, wallet distinta/no vinculada o servicio no disponible; la API rechaza la operación y no se produce un canje. |
| **Verificación en el concesionario** | El dashboard encuentra el recibo y puede comprobar que pertenece al cliente y al concesionario correctos. |

### Cómo documentar los resultados

Para cada escenario, registrar:

- Fecha y cluster.
- URL o endpoint probado.
- Parámetros no sensibles utilizados.
- Código HTTP o resultado de la wallet.
- Mensaje devuelto por la aplicación.
- Firma de transacción, si hubo envío.
- Enlace a Solana Explorer.
- Estado on-chain consultado antes y después.

No se debe presentar una respuesta de prueba unitaria, una transacción simulada o una transacción sin confirmar como una operación real de Devnet.

### Escenario de cliente inexistente

La API debe rechazar una solicitud cuya cuenta de cliente no exista o no corresponda al concesionario. La página no debe inventar nombre, wallet, puntos ni historial. La evidencia debe mostrar el rechazo y confirmar que no se creó un recibo de canje.

### Escenario de wallet no vinculada

Conectar una wallet diferente de la registrada para el cliente no debe habilitar el canje. La Action debe rechazar el POST o impedir que se prepare una transacción válida para esa wallet.

## 9. Arquitectura y estructura relevante

~~~text
app/
├── api/
│   ├── service-redemption/       # Sesiones temporales del canje QR existente
│   ├── wallet-link/              # Enlace de wallet de clientes
│   └── ipfs/                     # Integración de metadata/IPFS
├── canjear-servicio/[token]/     # Experiencia actual de canje mediante QR
├── components/
│   └── dashboard/                # Gestión de clientes, fidelización y canjes
└── lib/
    ├── moto-ledger/              # Cliente Codama, PDAs y tipos generados
    ├── service-redemption-store.ts
    └── service-redemption-chain-validation.ts

tests/
└── moto-ledger/                  # Pruebas del proyecto MotoLedger
~~~

La estructura de Actions/Blinks se añadirá manteniendo separadas la API HTTP, la presentación Blink y las funciones compartidas de validación. El objetivo es reutilizar las validaciones y builders existentes, no duplicar las reglas de negocio.

## 10. Alcance y decisiones del proyecto

- La red de demostración es Solana Devnet.
- El programa Anchor existente de MotoLedger sigue siendo la fuente de verdad para las cuentas de concesionarios, clientes, wallets vinculadas, catálogo y recibos.
- Token-2022 representa los puntos de fidelización.
- El cliente firma con su propia wallet; el servidor no custodia fondos ni claves privadas.
- La información personal se limita a lo estrictamente necesario para que el cliente reconozca su operación.
- El recibo on-chain demuestra el canje, no la prestación física del servicio.
- El dashboard debe poder consultar el canje para que el concesionario lo valide al atender al cliente.
- Los resultados de pruebas locales y las evidencias de Devnet se documentan por separado.

## Referencias

- [Documentación oficial de Solana Actions](https://solana.com/docs/tools/actions)
- [Solana Actions specification](https://github.com/solana-developers/solana-actions)
- [Programa MotoLedger en Solana Explorer · Devnet](https://explorer.solana.com/address/64dHKqRTBciEidqLJqCvTWEGWkR1QqyYDZgomMt9AWCj?cluster=devnet)
- [Repositorio MotoLedger Actions & Blinks](https://github.com/neocarvajal/moto-ledger-actions-blinks)
