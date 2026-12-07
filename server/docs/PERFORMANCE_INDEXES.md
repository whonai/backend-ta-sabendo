# Índices e listagens — performance

## Gargalos tratados

| Área | Problema | Correção |
|------|----------|----------|
| `GET /admin/users/stats` | `find({})` sem limite (tabela inteira em RAM) | `countDocuments` + `skip/limit` (50/pg) |
| `GET /api/events` | Scan de todos os eventos públicos | Horizonte 45 dias + `sort` + `skip/limit` |
| Participações | `aggregate` a cada GET / toggle | Contadores desnormalizados em `events` + `$inc` atômico |
| Participações | Índice só `eventId + userId` | Único parcial em `kind: going` + `{ eventId, kind, createdAt }` |
| Front mapa | Filtro local a cada tecla | Debounce 400ms |
| Front eventos | Uma página só na API | Cliente busca páginas até `totalPages` |

## Aplicar índices no MongoDB

```bash
Na raiz do repo: `npm run indexes:ensure` — ou `cd server && npm run indexes:ensure`
```

Índices relevantes (ver também `models/eventGeoGuard.ts`, `models/user.ts`):

- `users`: `isActive + createdAt` (desc), `createdAt` (desc)
- `events` (parcial status público): `municipalityIbgeId + date + startTime`, `citySlug + date + startTime`; também `location 2dsphere`
- `events`: `citySlug + status + category + date` — filtro por chip de categoria na listagem
- `event_participations`: `eventId + userId + kind` (único), `eventId + userId` (único parcial `going`), `eventId + kind + createdAt`, `userId + eventId`
- `events`: `goingCount` (desc) parcial `goingCount > 0` — aba admin Presenças confirmadas
- `events`: `startDate` (desc) + `status` parcial (públicos com `startDate`) — candidatos “tá rolando?”

### Shell mongo (referência)

```javascript
db.users.createIndex({ createdAt: -1 }, { name: "users_created_at_desc" });
db.users.createIndex({ isActive: 1, createdAt: -1 }, { name: "users_active_createdAt_desc" });
db.events.createIndex(
  { municipalityIbgeId: 1, date: 1, startTime: 1 },
  {
    name: "events_public_municipality_date_startTime",
    partialFilterExpression: {
      status: {
        $in: [
          "published", "unconfirmed", "confirmed", "high_confidence",
          "disputed", "closed", "active", "live",
        ],
      },
    },
  }
);
db.events.createIndex(
  { citySlug: 1, date: 1, startTime: 1 },
  {
    name: "events_public_citySlug_date_startTime",
    partialFilterExpression: {
      status: {
        $in: [
          "published", "unconfirmed", "confirmed", "high_confidence",
          "disputed", "closed", "active", "live",
        ],
      },
    },
  }
);
db.eventparticipations.createIndex(
  { eventId: 1, userId: 1 },
  { name: "participation_event_user_going_unique", unique: true, partialFilterExpression: { kind: "going" } }
);
db.eventparticipations.createIndex(
  { eventId: 1, kind: 1, createdAt: -1 },
  { name: "participation_event_kind_createdAt_desc" }
);
db.events.createIndex(
  { goingCount: -1, date: -1 },
  { name: "events_goingCount_desc_date", partialFilterExpression: { goingCount: { $gt: 0 } } }
);
db.events.createIndex(
  { startDate: -1, status: 1 },
  {
    name: "events_live_confirmation_startDate_status",
    partialFilterExpression: {
      status: { $in: ["published", "unconfirmed", "confirmed", "high_confidence", "disputed", "closed", "active", "live"] },
      startDate: { $exists: true },
    },
  }
);
```

Eventos: índices compostos são criados ao subir o app via `attachEventGeoGuard` + `syncIndexes` no script acima.