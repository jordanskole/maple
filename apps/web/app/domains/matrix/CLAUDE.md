# Matrix domain

The seam between the web app and our Matrix homeserver (`apps/matrix`).

- **Dev-only for now.** `MatrixProbePage` (route `/dev/matrix`) signs in with a password, joins or creates one room (local alias `probe`) and shows its messages live. It proves the browser can chat through the homeserver; it is not the family chat, which still lives in the `chat` domain.
- The homeserver address comes from `VITE_MATRIX_HOMESERVER_URL` in the git-ignored `apps/web/.env.local`. The page never needs the server name: it reads it from the signed-in user id.
- No end-to-end encryption: the homeserver has it turned off (ADR 0008).
- Password sign-in is for test accounts only. Sign-in through the identity provider comes later.
