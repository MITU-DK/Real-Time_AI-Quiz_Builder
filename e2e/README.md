# End-to-end tests

Ten specs: mistakes from homework that come back the next day and open on another device (`practice`; the browser's clock is moved, the server's is not), a quiz published, found, copied by a new teacher and made private again (`library`), a heist with three players where the totals must add up (`heist`), a quiz with every question type written by hand, played live and as homework, then changed (`builder`), the AI draft can always be closed, resumed, discarded or cancelled, and archiving and editor-cancel ask first (`draft`), a full live game with explanations and the weak-spots summary (`full-game`), editing explanations (`explanations`), homework (`homework`), teams/streaks/reactions/projector (`live-extras`) and a quiz made from the teacher's own notes (`material`). The material spec runs the real refusals (a scanned PDF, a file over 5 MB) against the real backend and fakes only the AI call that writes the questions.

The first spec in detail:

One host and two players play a complete three-question game in real browsers against the real backend, PostgreSQL and Redis. Only the two AI endpoints are faked, inside the browser, so no provider key is needed. The test checks that each player's final rank and score equal the stored results, that the report endpoint's counts equal what was played, and that the Questions tab shows them.

```bash
cd e2e && npm install
bash run-local.sh          # needs Docker and Google Chrome; starts throwaway PostgreSQL and Redis, runs, cleans up
```

`run-local.sh` uses the Chrome already installed (`E2E_USE_SYSTEM_CHROME=1`). In CI the `e2e` job installs Playwright's Chromium instead and uploads the HTML report and trace when the test fails. Open a trace with `npx playwright show-trace <trace.zip>`.

To run against servers you started yourself, export the `POSTGRES_*`, `REDIS_*` and `JWT_SECRET` variables, run the migrations, and run `npx playwright test`; Playwright reuses a backend already listening on 3001 and a frontend already on 5173 when not in CI. To run beside dev servers that already use those ports, set `E2E_API_PORT` and `E2E_WEB_PORT` (for example `E2E_API_PORT=3201 E2E_WEB_PORT=5201 bash run-local.sh`).
