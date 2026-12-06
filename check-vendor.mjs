import postgres from 'postgres';
const s = postgres(process.env.DATABASE_URL, { prepare: false });
const r = await s.unsafe(`select v.trading_name, v.status, v.subscription_exempt
  from vendors v
  join vendor_members m on m.vendor_id = v.id
  join users u on u.id = m.user_id
  where lower(u.email) = 'mql5engineer254@gmail.com'`);
console.log(r.length ? r : 'No vendor application yet');
await s.end();
