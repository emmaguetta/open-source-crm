// Generates a Unipile Hosted Auth link to connect a Google CALENDAR account.
// The dashboard wizard only exposes messaging; calendar goes through the API
// with providers="*:CALENDAR".
// Usage: npm run connect-calendar
function required(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name}. Copy .env.example to .env and fill it.`);
  return v;
}
const dsn = required("UNIPILE_DSN");
const apiKey = required("UNIPILE_API_KEY");

const expiresOn = new Date(Date.now() + 3 * 86400000).toISOString();
const res = await fetch(`https://${dsn}/api/v1/hosted/accounts/link`, {
  method: "POST",
  headers: { "X-API-KEY": apiKey, accept: "application/json", "content-type": "application/json" },
  body: JSON.stringify({
    type: "create",
    providers: "*:CALENDAR",
    api_url: `https://${dsn}`,
    expiresOn,
    name: "calendar",
  }),
});
if (!res.ok) throw new Error(`Unipile POST /hosted/accounts/link -> ${res.status}: ${await res.text()}`);
const r = await res.json();
console.log("\n1. Open this link and authorize access to your calendar:\n");
console.log("   " + (r.url || JSON.stringify(r)));
console.log(
  "\n2. Then run: npm run accounts  -> copy the id of the GOOGLE_CALENDAR account" +
    "\n3. In .env: CALENDAR_ACCOUNT_ID=<that id>" +
    "\n   (the link expires after a few days; re-run this command to generate a new one)\n",
);
