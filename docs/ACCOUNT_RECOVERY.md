# Account recovery (investigation, not implemented)

Today a collector account is a random bearer token in the phone's keychain.

- **Deleting the app or changing phone starts a new account.** The local garage on the phone is separate and unaffected.
- **Nothing personal is collected.** The prompt requires that recovery keeps it that way: no email, phone number or name may become mandatory.

## Options

| Option | Personal data | What it needs | Works across platforms | Main risk |
| --- | --- | --- | --- | --- |
| **Recovery code**: a random 128-bit code shown once, which the player writes down or saves to a password manager. The server stores only its hash. | None | Server endpoints and one screen | Yes | Lost code means lost account (same as today). A code can be given to someone else, so collector accounts become transferable. |
| **Platform keychain backup**: the token is kept in iCloud Keychain (synchronizable) or Android Block Store. | None given to VYNR | A small native module; expo-secure-store has no synchronizable option | No (iOS to iOS, Android to Android) | Depends on the player's Apple or Google backup settings. |
| **Passkey** (WebAuthn) bound to the account | None given to VYNR | Associated domains, a passkey library, server verification | Through the platform's passkey sync | More work; needs the owner's domain. |
| **Sign in with Apple or Google**, optional | A stable pseudonymous id; email can be withheld (Apple) or not requested | Developer accounts and console setup | Yes | It is a third-party identity, even if optional. |

## Recommendation

Do these in order:

1. **A recovery code first.** It is the smallest change and needs no accounts or credentials. It keeps the "nothing personal" rule.
2. **Passkeys later** if players ask for something easier.

Sign-in providers should stay optional.

A recovery code needs these rules:

1. Show it once, and offer to copy it to a password manager.
2. Store only an HMAC of it.
3. Limit restore attempts per IP and per day.
4. When a restore succeeds:
   - revoke the old token;
   - issue a new token;
   - record the restore in `audit_events`.
5. Offer to rotate the code after each use.
6. Make restoring a code on a second device sign out the first device.

Before building, the owner decides two things:

- **Transferable accounts.** Are they acceptable? They could let rare collections be sold outside the game. The closed-loop economy rules forbid selling currency, not accounts, so this needs an explicit decision.
- **Which option.** Is a recovery code the right first step?
