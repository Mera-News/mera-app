# Architecture and encryption

How the app is put together, what leaves the phone, and what is not protected. To build it, see [building the app](build.md).

## The parts

The app is built on Expo SDK 58, React Native 0.88 and React 19.

- **This repository** holds the screens, the native modules (device attestation, the on-device model, key exchange, language packs) and the Apollo Client, which uses a no-cache policy.
- **[mera-news-client](https://github.com/Mera-News/mera-news-client)** holds the logic behind the screens: the WatermelonDB database, the Zustand stores, the scheduler, scoring, chat and encryption.
- **The AI logic** that builds the feed (topics, relevance scoring and the chat agents) is in `lib/news-harness/` of mera-news-client. It does not depend on React Native and can be run from the command line with `harness-local/` in this repository. See [NEWS_HARNESS.md](../NEWS_HARNESS.md).

The app asks the server for article ids for your topics, fetches the articles, keeps them on the phone, and scores them there with a language model.

## Where the AI runs

Relevance scores, topics and the reasons for picks come from a language model. It runs in one of two places, chosen under Settings, then Mera Protocol:

- **Private cloud** (the default): a model in a trusted execution environment (TEE), reached with end-to-end encryption.
- **On this phone** (beta): a model on the phone itself. The AI work then needs no network call. News still comes from Mera Labs' server.

The design is called the Mera Protocol: your profile and reading history are kept on the phone, and AI work happens only on the phone or inside an encrypted environment.

## What leaves the phone for news

The app sends the real topic phrases. They travel with your session, because the server checks your plan and counts the day's reading, so the server sees your account and your topics together while it answers. No stored record links an account to a topic: topics are stored by their text alone, with no owner field, and a test on the server checks every collection for such a link. Request bodies are not logged.

There is no decoy or padding layer, so nothing hides the topic list from the server.

## End-to-end encryption in the private cloud

The app encrypts to a public key that comes with the model's attestation report. The report comes from `/api/attestation/report` on the [inference gateway](https://github.com/Mera-News/mera-inference-gateway), and the models run at NEAR AI or RedPill. The key exchange and cipher depend on the model's key: X25519 with XChaCha20-Poly1305, or secp256k1 with AES-GCM.

The gateway relays requests. It does not run in a TEE itself and it refuses no request over attestation.

### What the app checks

The check is in `lib/algorithms/attestation-verify.ts` of mera-news-client, in pure JavaScript. It reads the Intel TDX quote and checks:

- the quote signature, the quoting enclave's signature and the binding of the attestation key,
- the certificate chain up to an Intel SGX Root CA hash that is fixed in the app,
- that the key the app is about to encrypt to is the key committed inside the quote. Without this, a genuine quote served next to a swapped key would pass.

Every cloud call runs this check: chat, scoring jobs and batch calls. If it fails, the key is refused, nothing is encrypted to it or sent, and the request moves to the next model or fails. No setting turns this off.

The **Verify attestation** screen (Settings, then Mera Protocol) runs the check again with a fresh random value from the phone, which shows that the report is new. It also reads NVIDIA's signed result for the GPUs, and for NEAR AI it follows NEAR's deployment log to the file that pins the proxy image. That shows which image NEAR says it installed, not what the software does.

### What is not enforced

- Freshness on normal calls. The random value is used only on the Verify attestation screen.
- Intel's platform patch level and the identity of the quoting enclave. That needs Intel data the app does not fetch.
- The enclave's software measurements against published values.
- That the GPUs belong to the enclave. NVIDIA's result does not show that.

So the check covers who holds the key (a genuine Intel TDX machine), not which software it runs.

### Not end-to-end encrypted

Web search in chat and fact checks. The search words, the claim or the article to check go to Mera Labs' servers over a normal secure connection, and on to the search service that answers them.

## Accounts

Better Auth handles accounts. You sign in with the phone itself: App Attest on iOS, Play Integrity on Android. There is no email, password, Apple or Google sign-in. Each account is anonymous, with a placeholder address the server makes up, and the server refuses to create an account with a real address or to add one. On Android the server stores only a keyed hash of the device id. Session tokens are kept in expo-secure-store. Google sign-in is used only to connect Google Drive for backups. Answers you send to questions from the Mera Labs team are kept with your account.

## Public and private

Sign-in, the app's GraphQL API that wraps the news server, billing, push notifications, account deletion jobs and the admin board are private. Mera Labs' production runs the code of the public news server inside these private services. [mera-news-clustering](https://github.com/Mera-News/mera-news-clustering), the program that groups reports of one event into a story, is public too. Anyone can run the news side themselves. The app cannot connect to a self-run server or to a pod today.

## Known gaps

- **Topics are not masked.** The real phrases are sent.
- **Identity travels with topics.** Each news request carries your session. Platform logs keep the path, status and IP address of failed requests for 30 days.
- **Attestation covers the key, not the software.** See above.
- **No reproducible builds.** [RELEASES.md](../RELEASES.md) lists each over-the-air update with its commit and the SHA-256 of its bundles, so you can compare what your phone runs with what was published. It cannot show that the bundle was built from that commit, and the store build has no published hash. Mera Labs' servers publish no signed image, digest or deployed commit.
- **Source code cannot show which code a server runs.** This is true of every service that publishes its server code.
- **Some records have no time limit.** Deleting an account signs it out on every device at once and removes its device keys and push token, and it cannot be cancelled. After 30 days its profile settings, feedback, unblock requests, daily usage, sessions and sign-in links are deleted. A stub of the account without personal details and the billing record are kept with no time limit. Other periods: raw payment events from the billing provider 180 days, sessions 1 year, daily article counts 90 days, feedback 365 days, unblock request transcripts 90 or 180 days, the email log 30 days, the push log 14 days (with no account id). On the phone, deletion wipes the database, stores, keychain and files. Backups already in your own iCloud or Google Drive stay there.
- **Protection against prompt injection** in content the AI reads is still being improved.
