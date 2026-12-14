# Capacitor notes

Santa Protocol is a mobile web app first. The PWA shell is intentionally small: static icons, splash images and the offline fallback are cached; live game state, SMS data and API responses are never cached.

If this is wrapped in Capacitor later:

- Use the deployed HTTPS origin as the server URL; do not bundle live game data.
- Keep `DEMO_MODE` and provider configuration server-side. No Linq, Supabase service-role, Nebius or admin keys belong in the app bundle.
- The manifest already uses `display: standalone`, portrait orientation, maskable icons, `#f4f2ef` background and `#c8102e` theme colour.
- iOS safe areas use `viewport-fit=cover`; any native shell should preserve edge-to-edge layout and test the bottom home indicator.
- Push notifications are not required for the product because gameplay already happens over SMS/iMessage.
- Test camera-free operation: the QR flow is for players scanning with their own phones, not for scanning inside the app.
