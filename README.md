# MotoLedger · Solana Actions & Blinks

**MotoLedger Trust Layer** lleva el programa de fidelización de MotoLedger a **Solana Actions y Blinks**, permitiendo que un cliente consulte y autorice un canje de puntos desde un enlace compartible, sin tener que iniciar el proceso presencialmente en el concesionario.

El nuevo flujo está diseñado para que el cliente pueda verificar la wallet vinculada a su registro, reconocer el concesionario y los detalles de la operación, y firmar conscientemente la transacción que ejecuta el canje en Solana.

<p align="center">
  <img src="assets/moto-ledger-blinks.png" alt="MotoLedger dashboard" width="100%">
</p>

| Recurso | Referencia |
| --- | --- |
| Programa MotoLedger | [Solana Explorer · Devnet](https://explorer.solana.com/address/64dHKqRTBciEidqLJqCvTWEGWkR1QqyYDZgomMt9AWCj?cluster=devnet) |
| Red de referencia | Solana Devnet |

## El nuevo flujo: canjes con Blinks

La funcionalidad principal de este proyecto es transformar una solicitud de canje creada por el concesionario en una experiencia **Solana Action/Blink** que el cliente puede abrir desde un enlace compartible.

### Cómo funciona

1. **Evaluación de oportunidades:** desde POSVENTA → Canjes con Blinks, el dashboard consulta clientes y motos del concesionario. Solo muestra oportunidades con wallet vinculada, puntos disponibles, catálogo activo y garantía no activa según fecha y kilometraje registrados.
2. **Enlace compartible:** el concesionario selecciona la oportunidad y genera una URL temporal normal. El enlace no fija un servicio específico; el cliente elige desde el catálogo.
3. **Trust Layer:** el cliente abre el enlace. La vista pública no revela información privada hasta verificar la wallet vinculada.
4. **Verificación de wallet:** el cliente conecta su wallet y firma un mensaje de desafío Ed25519. Esta firma solo demuestra control de la wallet; no es una transacción ni autoriza un canje.
5. **Catálogo personalizado:** después de verificar, el cliente ve el concesionario, el saldo Token-2022 y los servicios activos del catálogo con su costo en puntos. Las opciones que exceden su saldo aparecen deshabilitadas.
6. **Selección del servicio:** el cliente elige un servicio. El servidor revalida el catálogo y el saldo en Solana, y la sesión pasa a `ready_to_prepare`.
7. **Preparación en tiempo real:** el dashboard del concesionario detecta la selección, prepara una transacción con blockhash reciente, la firma parcialmente con la wallet del concesionario y la publica en la sesión temporal.
8. **Firma y transmisión del cliente:** el cliente revisa la transacción y la firma desde su wallet. La wallet compatible transmite la transacción a Solana; el dashboard no suplanta la firma del cliente ni vuelve a enviar la transacción.
9. **Confirmación on-chain:** el dashboard verifica el recibo `CanjeServicio` en Solana, confirma que corresponde a la intención original y cierra la sesión.

### Qué aporta la Trust Layer

- **Identidad verificable:** comprueba criptográficamente que el usuario controla la wallet asociada al cliente.
- **Catálogo antes de firmar:** muestra quién ofrece el beneficio, el saldo del cliente y los servicios que puede canjear.
- **Selección del cliente:** el concesionario comparte el catálogo, pero el cliente elige el servicio que necesita.
- **Privacidad por defecto:** la vista pública no revela nombre, identificación, wallet, servicio, kilometraje ni detalles privados del canje.
- **Verificación on-chain:** contrasta la intención con las cuentas del programa MotoLedger, en lugar de confiar únicamente en datos enviados por el navegador.
- **Autorización separada:** verificar la wallet y firmar el canje son acciones distintas.
- **Acceso temporal:** los desafíos y credenciales de acceso expiran y tienen controles de uso único.

La firma del mensaje de verificación **no mueve fondos, no quema puntos y no ejecuta el servicio**. La operación solo continúa cuando el cliente revisa y firma la transacción de canje.

## Cómo se realizaba antes: canje presencial

En el flujo tradicional, el cliente acudía al concesionario y solicitaba el servicio. El personal identificaba al cliente, consultaba sus puntos y gestionaba el canje desde el dashboard. El cliente debía estar presente para que el concesionario procesara la operación y coordinara la atención.

Con Blinks, la autorización del canje puede iniciarse de forma remota mediante un enlace. El cliente verifica su wallet, elige el servicio y firma la transacción desde su propio dispositivo. El concesionario mantiene el control de la solicitud y prepara la autorización en tiempo real; el programa on-chain aplica las reglas definitivas.

**Importante:** registrar el canje en Solana no demuestra que el trabajo mecánico se haya realizado. La prestación física del servicio sigue siendo responsabilidad del concesionario y debe verificarse por separado.

## Arquitectura

| Componente | Función |
| --- | --- |
| Next.js / React | Aplicación web, dashboard y experiencia Blink. |
| Solana Actions API | Publica los metadatos de la Action y entrega la transacción de canje seleccionada por el cliente. |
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
│   ├── actions/blink-redemption/
│   │   └── [token]/
│   │       ├── route.ts                       # Action GET/POST Blink
│   │       └── verify/
│   │           ├── challenge/route.ts         # Emisión del desafío
│   │           └── route.ts                   # Verificación Ed25519 + trust
│   ├── blink-redemption/
│   │   ├── route.ts                           # Crear sesión Blink
│   │   └── [token]/
│   │       ├── route.ts                       # GET/DELETE sesión
│   │       ├── select/route.ts                # Selección de servicio
│   │       ├── transaction/route.ts           # Tx parcial firmada por concesionario
│   │       ├── signed/route.ts                # Firma enviada por cliente
│   │       └── complete/route.ts              # Cierre tras verificar recibo
│   └── service-redemption/                     # Flujo de fidelización (POSVENTA)
├── blink/[token]/                             # Trust Layer / selección cliente
├── firmar-blink/[token]/                      # Firma y transmisión del cliente
└── lib/
    ├── blink-redemption-store.ts              # Sesiones temporales Blink (Redis)
    ├── blink-redemption-chain-validation.ts   # Validación de intención on-chain
    ├── devnet-signer.ts                       # Wrapper de firma devnet/wallet
    ├── solana-client.ts                       # Cliente Solana
    └── moto-ledger/                           # Cliente generado con Codama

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
- La transacción entregada al cliente debe conservar la autorización parcial del concesionario y permanecer pendiente de la firma del cliente. La wallet compatible transmite la transacción; el dashboard no suplanta la firma del cliente ni vuelve a enviarla.
- Las sesiones de Blink son temporales y expiran según `SERVICE_REDEMPTION_TTL_SECONDS` (valor por defecto: 1800 segundos).
- El enlace público no contiene el token privado de control del concesionario. El dashboard utiliza una credencial de propietario separada para consultar el estado y cancelar la sesión.
- El cliente selecciona un servicio por sesión; la selección y el saldo se revalidan en Solana antes de preparar la transacción.
- El servidor no solicita ni almacena frases semilla ni claves privadas.

**Consideración sobre enlaces:** el flujo actual utiliza un comprobante temporal en el parámetro `proof` de la URL de la Action. Debe tratarse como una credencial sensible: evitar compartirlo, registrarlo en analítica o exponerlo en capturas. Su acceso está limitado por expiración y consumo de un solo uso.

## Limitación actual y evolución prevista

### Arquitectura actual de doble firma

El canje Blink ejecuta la instrucción `canjear_servicio` del programa MotoLedger. En su interfaz actual, esta instrucción requiere **dos firmantes en la misma transacción**:

- **`owner` (concesionario):** autoriza la operación desde el concesionario.
- **`wallet` (cliente):** firma como titular de la wallet vinculada y autoriza la quema de puntos.

Esto implica una coordinación en tiempo real:

1. El cliente verifica su wallet y selecciona un servicio.
2. El dashboard del concesionario detecta la selección, prepara la transacción con un blockhash reciente y la firma parcialmente.
3. El cliente firma y transmite la transacción desde su wallet antes de que expire el blockhash.
4. El dashboard verifica el recibo `CanjeServicio` on-chain y cierra la sesión.

**Limitaciones de esta arquitectura:**

- **Dependencia de disponibilidad:** el concesionario debe tener el dashboard abierto y su wallet disponible para firmar parcialmente cuando el cliente esté listo.
- **Ventana temporal:** la transacción usa blockhash reciente; si el cliente tarda demasiado, puede requerir una nueva preparación.
- **Experiencia móvil:** en algunos wallets móviles, la firma en navegador puede verse afectada por el comportamiento Wallet Standard/cadena activa. El flujo actual está restringido a devnet y usa un wrapper de firma para reducir fricción, pero la experiencia depende del wallet provider.
- **No hay delegación on-chain:** el programa no expone actualmente un mecanismo de autorización delegada para que el cliente complete el canje sin la co-firma en tiempo real del concesionario.

### Posible evolución en una próxima versión

Una próxima versión del programa podría agregar una nueva instrucción o un mecanismo de autorización compatible, sin romper `canjear_servicio`, para mejorar la experiencia Blink. Opciones posibles a evaluar:

- **Autorización previa on-chain:** el concesionario registra una intención de canje firmada/autorizada en una cuenta PDA; el cliente consume esa autorización con su sola firma.
- **Delegado/relayer controlado:** una autoridad delegada o relayer autorizado ejecuta el canje bajo restricciones estrictas (cliente, servicio, puntos, monto máximo, expiración).
- **Flujo de dos pasos:** el concesionario autoriza y el cliente redime en transacciones separadas, manteniendo las validaciones on-chain y evitando la co-firma simultánea.

Cualquier cambio on-chain debe preservar la compatibilidad con registros pasados, mantener las validaciones del programa y pasar por auditoría/revisión de seguridad antes de desplegarse.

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
- El cliente Solana utiliza la configuración RPC del proyecto a través de `NEXT_PUBLIC_SOLANA_RPC_URL` y `NEXT_PUBLIC_SOLANA_WS_URL`.
- En el entorno de desarrollo actual, esas variables apuntan a Helius Devnet:

  ```dotenv
  NEXT_PUBLIC_SOLANA_RPC_URL=https://devnet.helius-rpc.com/?api-key=<HELIUS_API_KEY>
  NEXT_PUBLIC_SOLANA_WS_URL=wss://devnet.helius-rpc.com/?api-key=<HELIUS_API_KEY>
  ```

- La aplicación solo acepta URLs que contengan `devnet`; cualquier configuración no devnet se ignora y se usa el RPC público de devnet.
- Estas variables son `NEXT_PUBLIC_*`, por lo que el navegador puede verlas. Usa una clave de Helius restringida a devnet y no reutilices una clave privada de producción.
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

- El dashboard lista únicamente clientes con wallet vinculada, saldo positivo, al menos un servicio asequible en el catálogo y moto fuera de garantía según los límites registrados.
- El enlace compartido abre `/blink/<token>` sin mostrar un QR.
- La Action publica metadatos genéricos sin filtrar información privada.
- Una wallet distinta de la vinculada al cliente no puede verificar la solicitud.
- El catálogo y el saldo aparecen solo después de verificar la wallet.
- El cliente puede seleccionar un servicio cuyo costo no supere su saldo; la API vuelve a comprobarlo en Solana.
- El desafío expira y no puede utilizarse más de una vez.
- La firma del desafío solo verifica la propiedad de la wallet y no ejecuta un canje.
- Los datos privados aparecen únicamente después de verificar correctamente.
- Una credencial expirada o consumida no permite solicitar nuevamente la transacción.
- La transacción entregada conserva la firma del concesionario y requiere la firma del cliente.
- El programa valida el canje y registra el resultado en la red esperada.
- El recibo on-chain corresponde al cliente, concesionario, venta, moto, mint, servicio y puntos correctos.
- El dashboard detecta el recibo transmitido por la wallet y cierra la sesión sin volver a enviar la transacción.
- Una sesión ya entregada a la wallet no puede cancelarse desde el dashboard.

## Estado de validación

La última iteración del flujo Blink (rediseño a preparación en tiempo real, selección de servicio, verificación y cierre por recibo on-chain) pasó `npm run typecheck`, `npm run lint` y `npm run build` localmente. Sigue siendo recomendable ejecutar `npm run ci` y pruebas end-to-end en devnet para validar el flujo completo con wallets reales, especialmente la experiencia móvil/MWA.

## Referencias

- [Solana Actions documentation](https://solana.com/docs/tools/actions)
- [Solana Actions specification](https://github.com/solana-developers/solana-actions)
- [Solana Explorer · Programa MotoLedger (Devnet)](https://explorer.solana.com/address/64dHKqRTBciEidqLJqCvTWEGWkR1QqyYDZgomMt9AWCj?cluster=devnet)
- [Repositorio MotoLedger Actions & Blinks](https://github.com/neocarvajal/moto-ledger-actions-blinks)
