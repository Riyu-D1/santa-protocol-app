// Canonical implementation lives in lib/db/fake.ts so the running app can
// share one fake database across route graphs. This re-export preserves the
// existing test API exactly: same class, same .rows() behaviour.
export { MockMemoryDatabaseClient } from "../../db/fake";
