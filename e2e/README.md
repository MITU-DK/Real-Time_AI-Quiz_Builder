# End-to-end test

One host and two players play a complete three-question game in real browsers against the real backend, PostgreSQL and Redis. Only the two AI endpoints are faked, inside the browser, so no provider key is needed. The test checks that each player's final rank and score equal the stored results, that the report endpoint's counts equal what was played, and that the Questions tab shows them.

```bash
cd e2e && npm install
bash run-local.sh          # needs Docker and Google Chrome; starts throwaway PostgreSQL and Redis, runs, cleans up
```

`run-local.sh` uses the Chrome already installed (`E2E_USE_SYSTEM_CHROME=1`). In CI the `e2e` job installs Playwright's Chromium instead and uploads the HTML report and trace when the test fails. Open a trace with `npx playwright show-trace <trace.zip>`.

To run against servers you started yourself, export the `POSTGRES_*`, `REDIS_*` and `JWT_SECRET` variables, run the migrations, and run `npx playwright test`; Playwright reuses a backend already listening on 3001 and a frontend already on 5173 when not in CI.
