# QuizArena frontend

React 19, TypeScript, Vite, Tailwind CSS and Zustand. See the [root README](../README.md) for the product overview, setup and architecture.

```bash
cp .env.example .env   # VITE_API_URL and VITE_SOCKET_URL
npm ci
npm run dev            # http://localhost:5173
```

| Command | Purpose |
|---|---|
| `npm run lint` | ESLint (must be clean; CI enforces it) |
| `npm test` | Vitest unit tests (API client, session handling, podium) |
| `npm run build` | Type-check and production build |

The Socket.IO client is typed with the event maps in `src/types/socket.ts`. They mirror `backend/src/types/socket.types.ts`, so change both when a payload changes.
