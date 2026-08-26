// Lists the accounts connected in your Unipile workspace (id, type, identity),
// so you can fill the *_ACCOUNT_ID variables in .env.
// Usage: npm run accounts
function required(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name}. Copy .env.example to .env and fill it.`);
  return v;
}
const dsn = required("UNIPILE_DSN");
const apiKey = required("UNIPILE_API_KEY");

const res = await fetch(`https://${dsn}/api/v1/accounts`, {
  headers: { "X-API-KEY": apiKey, accept: "application/json" },
});
if (!res.ok) throw new Error(`Unipile GET /accounts -> ${res.status}: ${await res.text()}`);
const data = await res.json();
for (const a of data.items ?? data) {
  const who = a.name ?? a.username ?? a?.connection_params?.mail?.username ?? "";
  console.log(`${a.id}\t${a.type}\t${who}`);
}
