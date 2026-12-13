# Recorded provider flow fixtures

Synthetic provider-contract recordings used by `recorded-flow.test.ts`. They are
committed immutable inputs, labelled test traffic (`+1555` fictional numbers),
and replayed without network access. Twilio signatures and Linq webhook
signatures are computed in the test from test-only secrets because real provider
signatures are timestamp-sensitive.
