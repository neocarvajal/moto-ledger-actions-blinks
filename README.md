# MotoLedger · Trust Layer, Solana Actions & Blinks

MotoLedger conecta la fidelización de concesionarios de motocicletas con Solana. Este repositorio reúne el dashboard web, los flujos QR para vincular wallets y canjear servicios, y una capa pública de **Solana Actions/Blinks** que permite iniciar un canje remoto con verificación de identidad y autorización explícita desde la wallet del cliente.

El objetivo es que el cliente pueda comprobar quién ofrece el beneficio, qué servicio va a canjear y cuántos puntos utilizará antes de firmar. El concesionario conserva el control de la operación y el programa MotoLedger en Solana sigue siendo la autoridad final para las reglas on-chain.

<p align="center">
  <img src="assets/moto-ledger-dashboard.png" alt="Dashboard de MotoLedger" width="100%">
</p>

<p align="center">
  <img src="assets/moto-ledger-preview.png" alt="Vista previa de MotoLedger" width="100%">
</p>

| Recurso | Referencia |
| --- | --- |
| Repositorio | [neocarvajal/moto-ledger-actions-blinks](https://github.com/neocarvajal/moto-ledger-actions-blinks) |
| Programa Anchor | [MotoLedger · Solana Explorer (Devnet)](https://explorer.solana.com/address/64dHKqRTBciEidqLJqCvTWEGWkR1QqyYDZgomMt9AWCj?cluster=devnet) |
| Red de referencia | Solana Devnet |

## Funcionalidades

### Dashboard y fidelización

- Gestión de concesionarios, clientes, motos, ventas y servicios.
- Programa de fidelización basado en **Token-2022**.
- Catálogo de servicios y canje de puntos.
- Consulta de cuentas y recibos on-chain.
- Integración de metadata e imágenes mediante IPFS/Pinata.

### Vinculación de wallet mediante QR

El concesionario selecciona un cliente ya registrado y crea una solicitud temporal. El cliente abre el enlace desde su teléfono, conecta su wallet y participa en la firma de una transacción preparada por el concesionario.

- Sesiones temporales con expiración de cinco minutos.
- El concesionario autoriza primero la transacción; el cliente revisa y firma desde su wallet.
- El servidor comprueba que la transacción firmada conserva exactamente el mismo mensaje y la firma original del concesionario.
- La vinculación no se completa por el simple hecho de abrir el QR: requiere la firma del cliente y el flujo de confirmación correspondiente.
- Validación para impedir que dos clientes con ventas en el mismo concesionario compartan la misma wallet. La misma wallet puede estar asociada a clientes de concesionarios distintos.
- La firma de vinculación no transfiere puntos ni ejecuta un canje.

Ruta de la experiencia: `/vincular-wallet/[token]`.

### Canje de servicios mediante QR

El dashboard crea una solicitud de canje asociada a un cliente, concesionario, wallet, servicio, mint y cantidad de puntos.

- Sesión temporal de cinco minutos almacenada en Upstash Redis.
- Verificación de que la wallet conectada es la vinculada al cliente.
- El cliente firma un mensaje de verificación sin comisión antes de continuar.
- El concesionario prepara y autoriza la transacción; la firma del cliente es un paso separado.
- El backend verifica que la transacción firmada por el cliente contiene el mismo mensaje y conserva la firma del concesionario.
- Estados controlados para evitar sustituir la intención, publicar otra transacción o reutilizar una firma.
- Validación on-chain de las cuentas y condiciones del canje.

Ruta de la experiencia: `/canjear-servicio/[token]`.

### MotoLedger Trust Layer · Solana Actions/Blinks

Un canje puede compartirse como enlace y abrirse desde una experiencia Blink compatible.

- Endpoint Action con soporte CORS y metadatos públicos genéricos.
- Descubrimiento mediante `/actions.json`.
- Página Trust Layer en `/blink/[token]`.
- Antes de verificar la wallet, la página no revela identidad, servicio, saldo ni detalles privados del canje.
- El cliente conecta la wallet vinculada y firma un desafío de un solo uso.
- El servidor consume el desafío, verifica la firma Ed25519 y vuelve a validar la intención contra Solana.
- Después de verificar, la Trust Layer muestra el contexto necesario: concesionario, cliente con identificador enmascarado, wallet, servicio, puntos, kilometraje y red.
- Se emite un token de acceso temporal para recuperar los datos privados y autorizar la Action.
- El POST de la Action consume ese acceso de un solo uso, valida que la wallet coincide con la del cliente y vuelve a comprobar las cuentas on-chain.
- La Action devuelve la transacción autorizada por el concesionario y pendiente de la firma del cliente.

La firma del desafío solo demuestra el control de la wallet: **no mueve fondos, no quema puntos y no autoriza el canje**. El cliente debe revisar y firmar la transacción por separado.

## Flujo de confianza y autorización

1. El concesionario crea la solicitud desde el dashboard y autoriza la operación.
2. El cliente abre el enlace QR o Blink.
3. La vista pública presenta únicamente información genérica.
4. El cliente conecta la wallet vinculada al registro del cliente en ese concesionario.
5. La API emite un desafío temporal de un solo uso.
6. El cliente firma el mensaje de verificación sin pagar comisión.
7. El servidor consume el desafío, verifica criptográficamente la firma y consulta de nuevo las cuentas de MotoLedger.
8. La Trust Layer revela los datos mínimos para reconocer la operación y emite un acceso temporal.
9. La Action valida la wallet, consume el acceso y revalida la intención on-chain.
10. La wallet presenta la transacción autorizada por el concesionario; el cliente decide si la firma.
11. El programa Anchor aplica las reglas definitivas y registra el resultado on-chain.
12. El dashboard puede consultar el recibo para verificar el canje.

## Canje y prestación del servicio: no son lo mismo

El canje de puntos y la prestación física del servicio son eventos diferentes:

- **Canje:** el cliente autoriza la operación y MotoLedger registra el uso de puntos en Solana.
- **Atención en el taller:** el cliente acude al concesionario y el personal realiza el servicio.
- **Validación del concesionario:** el personal consulta el recibo y confirma la atención mediante el flujo administrativo correspondiente.

Una transacción confirmada demuestra que el canje se registró on-chain. **No demuestra por sí sola que el trabajo mecánico se haya realizado.** La interfaz y los estados del sistema deben mantener esa distinción.

## Arquitectura

| Capa | Responsabilidad |
| --- | --- |
| Next.js / React | Dashboard, páginas QR, Blink y experiencia de wallet. |
| Solana Actions API | Metadatos públicos, verificación de wallet y entrega de transacciones para Blinks. |
| Trust Layer | Separa los datos públicos de los datos privados y presenta el contexto después de verificar la wallet. |
| Upstash Redis | Almacena sesiones temporales, desafíos y accesos de verificación con expiración. |
| `@solana/kit` | Conexión RPC, decodificación y preparación/validación de transacciones. |
| Codama | Cliente TypeScript generado para interactuar con el programa Anchor. |
| Anchor / Solana | Fuente de verdad de las cuentas, relaciones y reglas de negocio. |
| Token-2022 | Mint y saldos del token de fidelización. |
| Pinata / IPFS | Almacenamiento y resolución de metadata e imágenes. |

### Estructura relevante

```text
app/
├── actions.json/                         # Descubrimiento de Actions
├── api/
│   ├── actions/service-redemption/       # Action GET/POST y verificación
│   ├── service-redemption/               # Sesiones, preparación y firma QR
│   ├── wallet-link/                      # Solicitudes de vinculación de wallet
│   └── ipfs/                             # Metadata y carga a IPFS
├── blink/[token]/                        # Blink Trust Layer
├── canjear-servicio/[token]/             # Experiencia QR de canje
├── vincular-wallet/[token]/              # Experiencia QR de vinculación
├── components/                           # Dashboard y componentes de interfaz
└── lib/
    ├── moto-ledger/                       # Cliente Codama y tipos generados
    ├── service-redemption-store.ts        # Sesiones de canje
    ├── service-redemption-chain-validation.ts
    ├── wallet-link-store.ts               # Sesiones de vinculación
    └── wallet-link-validation.ts          # Unicidad de wallet por concesionario

programs/registro/src/lib.rs              # Programa Anchor
tests/moto-ledger/                         # Pruebas del proyecto
agente/                                    # Agente auxiliar e integración MotoLedger
assets/                                    # Capturas y demostraciones
```

## Seguridad y privacidad

- Los parámetros enviados por el navegador se consideran datos no confiables.
- La identidad y las relaciones cliente/concesionario/wallet se contrastan con las cuentas on-chain; no se confía en nombres o direcciones declarados por el cliente.
- El endpoint público GET no debe exponer nombre, identificación, wallet, servicio, kilometraje, saldo ni intención privada del cliente.
- La cédula se muestra enmascarada en la Trust Layer. No se deben publicar teléfonos ni datos personales innecesarios.
- Los desafíos de wallet son de un solo uso y tienen expiración.
- Los tokens de acceso son temporales y se consumen al autorizar el POST de la Action.
- Las sesiones QR expiran a los cinco minutos.
- La transacción del cliente debe corresponder exactamente al mensaje autorizado por el concesionario.
- El servidor no solicita ni almacena frases semilla o claves privadas.
- La verificación del servidor no sustituye las validaciones del programa Anchor durante la ejecución.

**Nota sobre enlaces compartidos:** el flujo Blink utiliza un comprobante temporal en la URL para que la Action pueda autorizar el POST. Como cualquier credencial incluida en una URL, debe tratarse como dato sensible y evitarse su exposición en capturas, registros, analítica o enlaces reenviados. Su vigencia y uso están limitados por el mecanismo de acceso temporal.

## Stack tecnológico

- Next.js 16
- React 19
- TypeScript
- Solana Kit (`@solana/kit`)
- Solana Wallet Standard
- Anchor
- Codama-generated TypeScript client
- SPL Token-2022
- Upstash Redis
- Pinata / IPFS
- Tailwind CSS
- Vitest

## Requisitos

- Node.js 24 o superior.
- npm.
- Una wallet compatible con Solana Wallet Standard.
- SOL en el cluster elegido para las operaciones que requieran comisión.
- Una instancia de Upstash Redis para los flujos QR y sesiones temporales.

## Configuración local

Clona el repositorio e instala dependencias:

```bash
git clone https://github.com/neocarvajal/moto-ledger-actions-blinks.git
cd moto-ledger-actions-blinks
npm install
```

Crea `.env.local` en la raíz del proyecto:

```dotenv
UPSTASH_REDIS_REST_URL=https://<tu-instancia>.upstash.io
UPSTASH_REDIS_REST_TOKEN=<tu-token-privado>
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

- `UPSTASH_REDIS_REST_URL` y `UPSTASH_REDIS_REST_TOKEN` son necesarios para crear y consultar sesiones QR, desafíos y accesos temporales.
- `NEXT_PUBLIC_APP_URL` define el origen público de la aplicación cuando la configuración del proyecto lo utiliza.
- El cliente Solana usa los RPC definidos en `app/lib/solana-client.ts`; Devnet utiliza el RPC público de Solana por defecto.
- Configura las credenciales de Pinata únicamente si vas a utilizar las funciones de carga de metadata/IPFS.
- Nunca subas `.env.local`, tokens de Upstash, claves API ni secretos al repositorio.

Inicia el entorno:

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
npm run test:devnet     # Prueba de integración contra Devnet
npm run format:check    # Verificación Prettier
npm run ci              # Build + typecheck + lint + formato + tests
```

La prueba `test:devnet` requiere cuentas y configuración válidas en Devnet. Un build o una prueba unitaria no sustituyen una prueba funcional de conexión de wallet, firma, envío y confirmación de una transacción real.

## Verificación funcional recomendada

Al probar los flujos completos, comprobar como mínimo:

### Vinculación de wallet

- Solicitud creada desde un cliente registrado en el concesionario correcto.
- El QR muestra el tiempo restante y expira al cumplirse cinco minutos.
- El cliente conecta una wallet y firma la transacción preparada por el concesionario.
- Una wallet ya asignada a otro cliente con ventas en el mismo concesionario es rechazada.
- Una wallet perteneciente a un cliente de otro concesionario no se bloquea por esa regla de unicidad.
- La vinculación solo se considera completada cuando la operación se confirma según el flujo.

### Canje QR y Blink

- La vista pública no expone datos personales ni detalles privados.
- Una wallet distinta de la vinculada no puede verificar ni continuar.
- El desafío expira y no puede reutilizarse.
- La firma de verificación no genera una transacción ni quema puntos.
- La Trust Layer muestra el contexto privado solo después de una verificación correcta.
- La Action rechaza tokens vencidos, consumidos o pertenecientes a otra wallet.
- La transacción que firma el cliente conserva exactamente el mensaje y la firma del concesionario.
- La operación confirmada corresponde al programa, mint, cliente, servicio y concesionario esperados.
- El dashboard puede consultar el recibo on-chain.
- El canje no se confunde con la prestación física del servicio.

## Estado de validación

En el último ciclo de cambios de la Trust Layer, el usuario ejecutó `npm run lint` y `npm run build` y reportó que ambos finalizaron **sin errores**. Esto valida lint y compilación en ese momento; no implica que todos los escenarios de wallet, Actions, QR y transacciones hayan sido probados end-to-end.

## Decisiones y límites del proyecto

- El programa MotoLedger en Solana es la autoridad para las reglas y el estado on-chain.
- Token-2022 representa los puntos de fidelización.
- El cliente siempre utiliza su propia wallet para firmar.
- La firma del mensaje de verificación es independiente de la firma de la transacción.
- Los datos privados se revelan solo después de verificar la propiedad de la wallet vinculada.
- El backend administra sesiones temporales, pero no custodia las claves del usuario.
- Un recibo on-chain acredita el canje, no la ejecución material del servicio.

## Referencias

- [Solana Actions documentation](https://solana.com/docs/tools/actions)
- [Solana Actions specification](https://github.com/solana-developers/solana-actions)
- [Solana Explorer · Programa MotoLedger (Devnet)](https://explorer.solana.com/address/64dHKqRTBciEidqLJqCvTWEGWkR1QqyYDZgomMt9AWCj?cluster=devnet)
- [Repositorio MotoLedger Actions & Blinks](https://github.com/neocarvajal/moto-ledger-actions-blinks)
