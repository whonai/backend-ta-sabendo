# Índices e listagens — performance

## Gargalos tratados

| Área | Problema | Correção |
|------|----------|----------|
| `GET /admin/users/stats` | `find({})` sem limite (tabela inteira em RAM) | `countDocuments` + `skip/limit` (50/pg) |
| `GET /api/events` | Scan de todos os eventos públicos | Horizonte 45 dias + `sort` + `skip/limit` |
| Participações | `find({ eventId })` para contar | Agregação `$group` por `kind` |
| Front mapa | Filtro local a cada tecla | Debounce 400ms |
| Front eventos | Uma página só na API | Cliente busca páginas até `totalPages` |

## Aplicar índices no MongoDB

```bash
cd server && npm run indexes:ensure
```

Índices relevantes (ver também `models/eventGeoGuard.ts`, `models/user.ts`):

- `users.createdAt` (desc)
- `events`: `status + municipalityIbgeId + date`, `status + citySlug + date`, `location 2dsphere`
- `event_participations`: `eventId + userId`

### Shell mongo (referência)

```javascript
db.users.createIndex({ createdAt: -1 }, { name: "users_created_at_desc" });
db.eventparticipations.createIndex({ eventId: 1, userId: 1 }, { name: "participation_event_user" });
```

Eventos: índices compostos são criados ao subir o app via `attachEventGeoGuard` + `syncIndexes` no script acima.