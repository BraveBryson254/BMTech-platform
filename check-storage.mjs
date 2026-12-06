const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const h = { apikey: key, "Content-Type": "application/json" };
let r = await fetch(url + "/storage/v1/bucket", { headers: h });
console.log("List buckets:", r.status, await r.text());
r = await fetch(url + "/storage/v1/bucket", { method: "POST", headers: h, body: JSON.stringify({ id: "bmtech", name: "bmtech", public: false }) });
console.log("Create bmtech:", r.status, await r.text());
