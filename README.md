# 🛰️ SAS Platform

**Centro de control** para tus aplicaciones y servicios: clientes, planes, facturación
automática, cortes por gracia vencida y monitoreo en tiempo real — con API para que tus
aplicaciones se conecten de forma genérica.

> Backend **TypeScript + Express + MongoDB** · Frontend **React + Vite + Tailwind**
> La librería de conexión vive en el repo hermano [`sas-connect`](../sas-connect).

---

## ✨ Características

| Módulo | Qué hace |
|---|---|
| **Clientes** | RUC/Cédula, **código de negocio (`externalId`)**, razón social, dirección, código postal, ciudad, contactos. Búsqueda, paginación y archivado seguro. |
| **Aplicaciones** | Registro de apps conectadas con **API key** (solo se muestra una vez, guardada como hash SHA-256), rotación, webhook firmado (HMAC-SHA256), **monitoreo por heartbeat** (online / degradada / offline + uptime) y vista de **negocios suscritos con sus IDs**. |
| **Planes** | Por aplicación: precio, moneda, ciclo (mensual/trimestral/semestral/anual), **días de gracia configurables**, días de prueba, features y límites. |
| **Suscripción** | Liga cliente ↔ plan; deriva el **día de facturación** de la fecha de contrato y calcula la próxima factura. Máquina de estados `active → grace → suspended → cancelled`. |
| **Facturación automática** | Cron diario genera la factura el mismo día de contratación (numeración secuencial `FAC-2026-0001`, impuestos configurables, **PDF descargable**). |
| **Corte automático** | Otro cron evalúa vencidos: venció → *gracia* (webhook de aviso); expiró la gracia del plan → **suspensión** y notificación a la aplicación. Pago → reanudación automática. |
| **Seguridad** | JWT (15 min) + refresh rotativo, bcrypt (12 rounds), helmet, CORS restringido, rate limiting global y por API key, validación Zod en cada entrada, errores RFC-consistentes. |
| **Dashboard** | Ingresos del mes, MRR, crecimiento, gráficas de 12 meses, estado de facturas, monitoreo de apps y feed de actividad. |

---

## 🚀 Puesta en marcha

Requisitos: **Node ≥ 20**, **MongoDB ≥ 6** corriendo en `localhost:27017`.

```bash
# 1. Instalar dependencias (workspaces server + client)
npm install

# 2. Configurar entorno
cp server/.env.example server/.env

# 3. Sembrar usuario admin (+ datos demo con gráficas)
npm run seed:demo        # o `npm run seed` solo con el admin

# 4. Levantar todo (API :4000 + UI :5173)
npm run dev
```

Abre **http://localhost:5173** e inicia sesión con lo que imprimió el seed
(por defecto `admin@sas.local` / `ChangeMe123!`).

```bash
npm run typecheck   # verificar tipos en ambos paquetes
npm run build       # build de producción
```

---

## 🔑 Conectar una aplicación

1. En **Aplicaciones → + Conectar aplicación** crea la app y **guarda la API key** (se muestra una sola vez).
2. Instala el agente en tu app (repo [`sas-connect`](../sas-connect)):

```bash
# .env de tu aplicación conectada
SAS_API_KEY=sas_test_...
SAS_PLATFORM_URL=http://localhost:4000
```

3. Tu aplicación ya puede consultar acceso, cortar/reanudar servicio y recibir webhooks:

```bash
# Lista de negocios de tu app con sus IDs (para facturar / suspender)
curl -s http://localhost:4000/api/v1/integrations/businesses -H "X-API-Key: $SAS_API_KEY"

# Acceso / corte usando el código de negocio de TU app
curl -s -X POST http://localhost:4000/api/v1/integrations/access \
  -H "X-API-Key: $SAS_API_KEY" -H "Content-Type: application/json" \
  -d '{"identifier":"NEG-1042"}'

curl -X POST http://localhost:4000/api/v1/integrations/businesses/NEG-1042/suspend \
  -H "X-API-Key: $SAS_API_KEY" -H "Content-Type: application/json" \
  -d '{"reason":"No pago"}'
```

El contrato completo está en [`docs/API.md`](docs/API.md), y la librería con el
middleware de redirect en [`sas-connect`](../sas-connect).

---

## 📁 Estructura

```
sas-platform/
├── docs/API.md            # contrato API compartido con sas-connect
├── server/                # API REST (Express + Mongoose + cron)
│   └── src/
│       ├── config/        # entorno
│       ├── db/            # conexión Mongo
│       ├── middleware/    # auth JWT, API key, validación, errores, rate-limit
│       ├── models/        # User, Client, Application, Plan, Subscription, Invoice…
│       ├── routes/        # auth, clients, applications, plans, subscriptions,
│       │                  # invoices, stats, settings, integrations
│       ├── services/      # facturas, suspensión/gracia, webhooks, PDF
│       ├── jobs/          # ciclo de facturación diario
│       └── scripts/       # seed (+ demo)
└── client/                # panel React (Vite + Tailwind)
    └── src/
        ├── components/    # layout, UI kit (badges, modals, cards)
        ├── context/       # AuthContext (JWT + refresh automático)
        ├── lib/           # cliente API, formatos
        └── pages/         # Dashboard, Clients, Applications, Plans,
                           # Subscriptions, Invoices, Settings
```

---

## 🔐 Seguridad

- **Passwords**: bcrypt con 12 rounds; nunca se persisten en claro.
- **JWT**: access 15 min / refresh 7 días rotativo; `Authorization: Bearer`.
- **API keys**: 32 bytes aleatorios → `sas_test_…`; en BD solo el **hash SHA-256**;
  comparación directa del hash entrante (la clave en claro no existe en el servidor).
- **Webhooks**: firma `sha256=HMAC(secret, timestamp.body)` con ventana de 300 s
  (protege contra replay) + 3 reintentos con backoff.
- **Rate limiting**: global (300/min) y por API key (120/min).
- **Validación**: Zod en *todos* los bodies/query; Mongoose con `runValidators`.
- **CORS**: restringido al origen del panel.

---

## 📜 Scripts del servidor

| Script | Descripción |
|---|---|
| `npm run dev` | API con hot-reload (tsx watch) en :4000 |
| `npm run build` / `start` | Compilar y ejecutar desde `dist/` |
| `npm run seed` | Admin + settings por defecto |
| `npm run seed:demo` | + apps, planes, clientes, suscripciones e histórico de facturas |

---

## 📄 Licencia

MIT — ver [LICENSE](LICENSE).
