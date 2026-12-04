# paseo-bot: native mobile checklist (manual)

Playwright cannot drive the native Paseo mobile app, so these steps are run by a human on a real phone.
`tests/mobile.spec.ts` only covers the web UI with phone emulation, not the native app.

Setup: the plugin is installed on a daemon the phone is paired with, the host has a Claude provider, and one test bot exists.
Record the date, device, OS version, Paseo app version and the result of each step in `docs/testing/evidence/paseo-bot/native-mobile.md`.

1. Open the "Bots" entry from the app's navigation. The list shows each bot with avatar, model and last activity, with no clipped text or controls.
2. Create a bot (name, SOUL, provider, model). The keyboard does not cover the field being typed, and the bot appears in the list.
3. Tap "New chat". A Paseo agent opens in the app's own agent view and answers a tiny prompt.
4. In the bot's Memory tab, edit and save `MEMORY.md`. The line/KB counter and the unsaved-changes badge update while typing.
5. In Routines, create a "Run once" routine due in about 2 minutes. Close the app completely.
6. After the due time, reopen the app. The run appears in run history as Done and its chat opens from "Open chat".
7. Create an interval routine and tap "Run now" twice quickly. The second run is Skipped.
8. Archive the bot and delete it after confirming. The bot disappears and its past chats stay in the agent list.
9. Rotate the phone and check the Bots list and the routine editor for horizontal scrolling or clipped buttons.
10. Check that primary buttons are easy to tap with a thumb (40 px touch target on compact).
