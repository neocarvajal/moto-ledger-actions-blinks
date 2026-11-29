# MotoLedger · Solana Actions & Blinks

**MotoLedger Trust Layer** lleva el programa de fidelización de MotoLedger a **Solana Actions y Blinks**, permitiendo que un cliente consulte y autorice un canje de puntos desde un enlace compartible, sin tener que iniciar el proceso presencialmente en el concesionario.

El nuevo flujo está diseñado para que el cliente pueda verificar la wallet vinculada a su registro, reconocer el concesionario y los detalles de la operación, y firmar conscientemente la transacción que ejecuta el canje en Solana.

<p align="center">
  <img src="assets/moto-ledger-dashboard.png" alt="MotoLedger dashboard" width="100%">
</p>

<p align="center">
  <img src="assets/moto-ledger-preview.png" alt="MotoLedger preview" width="100%">
</p>

| Recurso | Referencia |
| --- | --- |
| Repositorio | [neocarvajal/moto-ledger-actions-blinks](https://github.com/neocarvajal/moto-ledger-actions-blinks) |
| Programa MotoLedger | [Solana Explorer · Devnet](https://explorer.solana.com/address/64dHKqRTBciEidqLJqCvTWEGWkR1QqyYDZgomMt9AWCj?cluster=devnet) |
| Red de referencia | Solana Devnet |

## El nuevo flujo: canjes con Blinks

La funcionalidad principal de este proyecto es transformar una solicitud de canje creada por el concesionario en una experiencia **Solana Action/Blink** que el cliente puede abrir desde un enlace compatible.

### Cómo funciona

1. **Solicitud desde MotoLedger:** el concesionario selecciona al cliente, el servicio y los puntos que se utilizarán. El sistema crea una sesión temporal de canje.
2. **Enlace Blink:** el cliente abre el enlace compartido desde una wallet o plataforma compatible con Solana Actions.
3. **Trust Layer:** se presenta una vista de confianza con información pública mínima. Los datos del cliente y del canje permanecen ocultos hasta verificar la wallet.
4. **Verificación de wallet:** el cliente conecta la wallet vinculada a su registro y firma un mensaje de desafío. Esta firma demuestra el control de la wallet; no es una transacción ni autoriza el canje.
5. **Contexto verificado:** el servidor valida la firma, consulta nuevamente la información on-chain y habilita la vista con el concesionario, el cliente (identificación enmascarada), el servicio y los puntos.
6. **Autorización del canje:** la Blink solicita la transacción previamente autorizada por el concesionario. El cliente revisa la operación y firma desde su propia wallet.
7. **Ejecución on-chain:** el programa MotoLedger valida las reglas y registra el canje en Solana. El resultado puede consultarse mediante el recibo on-chain.

### Qué aporta la Trust Layer

- **Identidad verificable:** comprueba criptográficamente que el usuario controla la wallet asociada al cliente.
- **Contexto antes de firmar:** muestra quién ofrece el beneficio y qué operación se está autorizando.
- **Privacidad por defecto:** la vista pública no revela nombre, identificación, wallet, servicio, kilometraje ni detalles privados del canje.
- **Verificación on-chain:** contrasta la intención con las cuentas del programa MotoLedger, en lugar de confiar únicamente en datos enviados por el navegador.
- **Autorización separada:** verificar la wallet y firmar el canje son acciones distintas.
- **Acceso temporal:** los desafíos y credenciales de acceso expiran y tienen controles de uso único.

La firma del mensaje de verificación **no mueve fondos, no quema puntos y no ejecuta el servicio**. La operación solo continúa cuando el cliente revisa y firma la transacción de canje.

## Cómo se realizaba antes: canje presencial

En el flujo tradicional, el cliente acudía al concesionario y solicitaba el servicio. El personal identificaba al cliente, consultaba sus puntos y gestionaba el canje desde el dashboard. El cliente debía estar presente para que el concesionario procesara la operación y coordinara la atención.

Con Blinks, la autorización del canje puede iniciarse de forma remota mediante un enlace. El cliente verifica su wallet y firma la transacción desde su propio dispositivo, mientras el concesionario mantiene el control de la solicitud y el programa on-chain aplica las reglas.

**Importante:** registrar el canje en Solana no demuestra que el trabajo mecánico se haya realizado. La prestación física del servicio sigue siendo responsabilidad del concesionario y debe verificarse por separado.

## Arquitectura

| Componente | Función |
| --- | --- |
| Next.js / React | Aplicación web, dashboard y experiencia Blink. |
| Solana Actions API | Publica los metadatos de la Action y entrega la transacción de canje. |
| Trust Layer | Verifica la wallet y habilita el contexto privado de la solicitud. |
| Upstash Redis | Mantiene sesiones, desafíos y credenciales temporales con expiración. |
| `@solana/kit` | Interacción RPC, decodificación y validación de transacciones Solana. |
| Codama | Cliente TypeScript generado para interactuar con el programa Anchor. |
| Anchor / Solana | Valida las cuentas y ejecuta las reglas definitivas del canje. |
| Token-2022 | Infraestructura del token de puntos de fidelización. |

### Componentes principales del repositorio

```text
app/
├── actions.json/                              # Descubrimiento de Solana Actions
├── api/
│   └── actions/service-redemption/
│       └── [token]/
│           ├── route.ts                       # Action GET/POST
│           └── verify/
│               ├── challenge/route.ts         # Emisión del desafío
│               └── route.ts                   # Verificación de firma
├── blink/[token]/                             # Trust Layer del Blink
└── lib/
    ├── service-redemption-store.ts             # Sesiones y credenciales temporales
    ├── service-redemption-chain-validation.ts # Validación de intención on-chain
    ├── solana-client.ts                        # Cliente Solana
    └── moto-ledger/                            # Cliente generado con Codama

programs/registro/src/lib.rs                   # Programa Anchor
assets/                                        # Capturas y recursos visuales
```

## Seguridad y privacidad

- La API pública de la Action devuelve metadatos genéricos; no expone información privada del cliente ni los detalles de su canje.
- La wallet debe coincidir con la registrada para el cliente en la solicitud.
- El servidor emite un desafío de verificación temporal y lo consume al comprobar la firma.
- La firma se verifica criptográficamente con Ed25519.
- Después de verificar, el servidor vuelve a consultar las cuentas on-chain y valida la intención del canje.
- La credencial temporal de acceso se consume al solicitar la transacción mediante el POST de la Action.
- La transacción entregada al cliente debe conservar la autorización del concesionario y permanecer pendiente de la firma del cliente.
- Las sesiones de canje tienen una duración máxima de cinco minutos.
- El servidor no solicita ni almacena frases semilla ni claves privadas.

**Consideración sobre enlaces:** el flujo actual utiliza un comprobante temporal en el parámetro `proof` de la URL de la Action. Debe tratarse como una credencial sensible: evitar compartirlo, registrarlo en analítica o exponerlo en capturas. Su acceso está limitado por expiración y consumo de un solo uso.

## Stack tecnológico

- Next.js 16 y React 19
- TypeScript
- Solana Kit (`@solana/kit`)
- Solana Wallet Standard
- Solana Actions / Blinks
- Anchor y Codama
- SPL Token-2022
- Upstash Redis
- Tailwind CSS
- Vitest

## Requisitos

- Node.js 24 o superior.
- npm.
- Una wallet compatible con Solana Wallet Standard.
- SOL en el cluster seleccionado para pagar las comisiones de transacción.
- Una instancia de Upstash Redis para las sesiones y credenciales temporales.

## Configuración local

Clona el repositorio e instala las dependencias:

```bash
git clone https://github.com/neocarvajal/moto-ledger-actions-blinks.git
cd moto-ledger-actions-blinks
npm install
```

Crea el archivo `.env.local` en la raíz:

```dotenv
UPSTASH_REDIS_REST_URL=https://<tu-instancia>.upstash.io
UPSTASH_REDIS_REST_TOKEN=<tu-token-privado>
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

- Upstash es necesario para almacenar las sesiones, desafíos y credenciales temporales.
- Configura la URL pública de la aplicación para generar enlaces que puedan abrirse desde otras plataformas.
- El cliente Solana utiliza la configuración RPC del proyecto.
- Nunca subas tokens, claves API ni archivos de entorno con secretos al repositorio.

Inicia el servidor de desarrollo:

```bash
npm run dev
```

Abre [http://localhost:3000](http://localhost:3000).

## Comandos

```bash
npm run dev             # Desarrollo
npm run build           # Build de producción
npm run start           # Servidor de producción
npm run typecheck       # TypeScript
npm run lint            # ESLint
npm run test            # Suite Vitest
npm run test:devnet     # Pruebas de integración en Devnet
npm run format:check    # Verificación Prettier
npm run ci              # Build, typecheck, lint, formato y tests
```

## Pruebas funcionales del flujo Blink

Al validar una integración completa, comprobar:

- La Action publica metadatos genéricos sin filtrar información privada.
- Una wallet distinta de la vinculada al cliente no puede verificar la solicitud.
- El desafío expira y no puede utilizarse más de una vez.
- La firma del desafío solo verifica la propiedad de la wallet y no ejecuta un canje.
- Los datos privados aparecen únicamente después de verificar correctamente.
- Una credencial expirada o consumida no permite solicitar nuevamente la transacción.
- La transacción entregada conserva la firma del concesionario y requiere la firma del cliente.
- El programa valida el canje y registra el resultado en la red esperada.
- El recibo on-chain corresponde al cliente, concesionario, mint y servicio correctos.

## Estado de validación

En el último ciclo de cambios de la Trust Layer, se ejecutaron `npm run lint` y `npm run build`; ambos fueron reportados **sin errores**. Esto confirma lint y compilación en ese momento, pero no sustituye las pruebas end-to-end de conexión de wallet, firma, Action y confirmación on-chain.

## Referencias

- [Solana Actions documentation](https://solana.com/docs/tools/actions)
- [Solana Actions specification](https://github.com/solana-developers/solana-actions)
- [Solana Explorer · Programa MotoLedger (Devnet)](https://explorer.solana.com/address/64dHKqRTBciEidqLJqCvTWEGWkR1QqyYDZgomMt9AWCj?cluster=devnet)
- [Repositorio MotoLedger Actions & Blinks](https://github.com/neocarvajal/moto-ledger-actions-blinks)
