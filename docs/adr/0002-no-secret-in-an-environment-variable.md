# No secret in an environment variable

A program that receives a variable can print it, encode it or send it anywhere, and hiding it in the logs changes nothing: it is enough to write it backwards. So Daive never hands a secret to a script, a command or a session through its environment. They name it in a header (`Bearer {{ACME_TOKEN}}`) and the keeper makes the HTTP request, only toward the destinations I accepted for that secret.

## Consequences

- Command line tools that read their token from the environment (`npm publish`, `aws`, `psql`) get nothing from the vault. A trusted command, whose environment would hold the secret, was left out: what it runs is often code that Claude can change.
- An API that wants its secret in the query or the body of a request is not served yet.
