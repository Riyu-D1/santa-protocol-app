# Demo leak route (MOCK)

`POST /api/demo/leak` is a demo-only Guardian proof route. It never sends a Linq message and never writes real payment or personal data.

The route is enabled only when `DEMO_MODE=true` and the request carries the configured `ADMIN_TOKEN` as `Authorization: Bearer ...` or `x-admin-token`. It builds an obviously fake assignment leak for the supplied `gameId` (or uses a supplied Guardian context), runs `checkOutbound`, and returns the verdict plus redacted text so the dashboard can display the `BLOCKED` moment.

The built-in people and result are labelled `MOCK` in the response. Once W0's database helpers land, this route can be adapted to load real game context without changing the Guardian contract.
