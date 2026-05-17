# Validators

**Server code:** [`backend/src/validators.js`](../../backend/src/validators.js)
**Client mirror:** [`frontend/js/validators.js`](../../frontend/js/validators.js) (UX-only; server is the source of truth)

All validators return `{ ok: true, value, ... }` on success or `{ ok: false, error }` on failure. Errors are short human-readable strings safe to render verbatim in the UI.

## Username

```
^[a-z][a-z0-9._-]*$    (after .toLowerCase())
```

- Length: **3–30** characters
- First character must be a letter
- Allowed body: lowercase letters, digits, `.`, `_`, `-`
- Lowercased server-side before storage; the same value is checked for uniqueness

**Errors:**
- `Username is required` — empty after trim
- `Username must be at least 3 characters`
- `Username too long (max 30)`
- `Username must start with a letter and use only letters, digits, . _ -`

## Identifier (email OR mobile)

The identifier field accepts either an email address or a mobile number — the type is detected by the presence of `@`.

**Email branch:** `^[^\s@]+@[^\s@]+\.[^\s@]+$` (after `.toLowerCase()`). Must contain at least one `@` and a `.` after it.

**Mobile branch:** strip spaces/dashes/parens, then `^\+?[0-9]{10,15}$`. 10–15 digits, optional leading `+`.

Returns `{ ok: true, kind: "email" | "mobile", value }`.

**Errors:**
- `Email or mobile is required`
- `Invalid email address`
- `Mobile must be 10–15 digits (optionally starting with +)`

## Password

- Length: **8–128** characters
- Must include at least one letter (`[A-Za-z]`)
- Must include at least one digit (`[0-9]`)

**Errors:**
- `Password must be at least 8 characters`
- `Password too long (max 128)`
- `Password must include a letter`
- `Password must include a digit`

## Composite — `validateRegister(body)`

Runs in order:
1. `validateUsername(body.username)`
2. `normalizeIdentifier(body.identifier)`
3. `validatePassword(body.password)`

Returns first failure. On success: `{ ok: true, kind, username, identifier, password }`.

## Composite — `validateLogin(body)`

Runs:
1. `normalizeIdentifier(body.identifier)`
2. Non-empty `body.password`

Login does **not** use username (it accepts only email/mobile as the identifier). Username is purely a display name.

## Tests

Covered by [`backend/tests/validators.test.js`](../../backend/tests/validators.test.js). See [testing.md](testing.md).
