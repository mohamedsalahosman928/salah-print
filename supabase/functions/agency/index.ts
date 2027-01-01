// @ts-nocheck
// شركة التسويق: خطة الشهر والإعلانات والفلوس والقرارات. للمدير بس، وبتقرا الأوردرات من غير ما تعدّلها
import postgres from "npm:postgres@3.4.7";
const env = (k) => Deno.env.get(k) || "";
const db = postgres(env("SUPABASE_DB_URL"), { prepare: false, max: 3, idle_timeout: 20, connect_timeout: 6, onnotice: () => {} });
const HEAD = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, x-region", "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS", "Access-Control-Max-Age": "86400", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Content-Type": "application/json; charset=utf-8" };
const reply = (status, o) => new Response(JSON.stringify(o), { status, headers: HEAD });
class Fail extends Error { constructor(status, message, code = "error") { super(message); this.status = status; this.code = code; } }
const bad = (m) => new Fail(400, m, "invalid"), str = (v, n) => String(v ?? "").replaceAll("\u0000", "").trim().slice(0, n);
const num = (v, label, max = 1e8) => { const s = str(v, 30).replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[,٬]/g, "").replace("٫", "."); const n = s === "" ? 0 : Number(s); if (!Number.isFinite(n) || n < 0 || n > max) throw bad(label + " لازم يكون رقم صحيح"); return n; };
const cairo = (ms) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Africa/Cairo", dateStyle: "short", timeStyle: "medium" }).format(new Date(ms));
const realDay = (v) => { const s = str(v, 10), d = new Date(s + "T00:00:00Z"); if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || isNaN(d) || d.toISOString().slice(0, 10) !== s) throw bad("التاريخ غير صالح"); return s; };
const realMonth = (v) => { const s = str(v, 7); if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(s)) throw bad("الشهر غير صالح"); return s; };
const monthEnd = (day, add) => new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) + add, 0)).toISOString().slice(0, 10);

async function currentUser(tx, req) {
  const m = (req.headers.get("authorization") || "").match(/^Bearer ([0-9a-f]{64})$/);
  if (!m) throw new Fail(401, "سجّل الدخول الأول", "auth");
  const h = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(m[1])))].map((x) => x.toString(16).padStart(2, "0")).join("");
  const [u] = await tx.unsafe("select u.id, u.role, p.allowed_views_json v, p.can_edit_delete_orders e from salah.sessions s join salah.users u on u.id=s.user_id left join salah.user_permissions p on p.user_id=u.id where s.token=$1 and s.expires_at>$2 and u.is_active=1", [h, cairo(Date.now())]);
  if (!u) throw new Fail(401, "سجّل الدخول الأول", "auth");
  let v = []; try { const a = JSON.parse(u.v || "[]"); if (Array.isArray(a)) v = a; } catch { /* مفيش صلاحيات */ }
  const adm = u.role === "admin";
  return { id: String(u.id), admin: adm, ads: adm || v.includes("campaigns"), edit: adm || (Number(u.e) === 1 && (v.includes("orders") || v.includes("dashboard"))), create: adm || v.includes("order_new"), any: adm || ["orders", "order_new", "campaigns", "dashboard"].some((x) => v.includes(x)) };
}
const deny = () => new Fail(403, "ليس لديك صلاحية لهذا الإجراء", "forbidden");
// فيديوهات الإعلانات، واختيار الفيديو في أمر الشغل. لأي موظف حسب صلاحيته
async function videoRoutes(tx, u, path, method, d) {
  let m;
  if (path === "/videos" && method === "GET") {
    if (!u.any) throw deny();
    const videos = await tx.unsafe(`select v.id, v.campaign_id, v.name, v.fb_ad_id, v.active, (select count(*)::int from salah.agency_order_videos x join salah.orders o on o.id=x.order_id and o.campaign_id=v.campaign_id where x.video_id=v.id and o.status not in ('ملغي','مرتجع')) as orders from salah.agency_videos v order by v.active desc, v.id desc`, []);
    const fb = u.ads ? await tx.unsafe("select distinct on (fb_ad_id) fb_ad_id as id, ad_name as name from salah.agency_video_days order by fb_ad_id, day desc", []) : [];
    return { videos: videos.map((v) => ({ ...v, id: Number(v.id), campaign_id: Number(v.campaign_id) })), fb_ads: fb };
  }
  if ((path === "/videos" && method === "POST") || ((m = path.match(/^\/videos\/(\d{1,15})$/)) && method === "PUT")) {
    if (!u.ads) throw deny();
    const name = str(d.name, 80), camp = str(d.campaign_id, 15), fb = str(d.fb_ad_id, 30) || null, active = d.active === undefined || !!Number(d.active);
    if (!name) throw bad("اكتب اسم الفيديو");
    if (!/^\d+$/.test(camp) || !(await tx.unsafe("select 1 from salah.campaigns where id=$1", [camp])).length) throw bad("اختر الإعلان");
    if (fb && !/^\d{5,30}$/.test(fb)) throw bad("إعلان فيسبوك غير صالح");
    if ((await tx.unsafe("select 1 from salah.agency_videos where campaign_id=$1 and name=$2 and id<>$3", [camp, name, m ? m[1] : 0])).length) throw bad("فيه فيديو بنفس الاسم في الإعلان ده");
    if (fb && (await tx.unsafe("select 1 from salah.agency_videos where fb_ad_id=$1 and id<>$2", [fb, m ? m[1] : 0])).length) throw bad("إعلان فيسبوك ده مربوط بفيديو تاني");
    const r = m ? await tx.unsafe("update salah.agency_videos set campaign_id=$1, name=$2, fb_ad_id=$3, active=$4 where id=$5 returning id", [camp, name, fb, active, m[1]]) : await tx.unsafe("insert into salah.agency_videos(campaign_id,name,fb_ad_id,active) values($1,$2,$3,$4) returning id", [camp, name, fb, active]);
    if (!r.length) throw new Fail(404, "الفيديو غير موجود", "not_found"); return { id: Number(r[0].id) };
  }
  if ((m = path.match(/^\/videos\/(\d{1,15})$/)) && method === "DELETE") {
    if (!u.ads) throw deny();
    if ((await tx.unsafe("select 1 from salah.agency_order_videos x join salah.orders o on o.id=x.order_id where x.video_id=$1 limit 1", [m[1]])).length) throw bad("الفيديو عليه أوردرات. خليه «واقف» بدل الحذف");
    await tx.unsafe("delete from salah.agency_videos where id=$1", [m[1]]); return true;
  }
  if ((m = path.match(/^\/orders\/(\d{1,15})\/video$/)) && method === "GET") {
    if (!u.any) throw deny();
    const [v] = await tx.unsafe("select v.id, v.name from salah.agency_order_videos x join salah.agency_videos v on v.id=x.video_id join salah.orders o on o.id=x.order_id and o.campaign_id=v.campaign_id and o.source_type='ad' where x.order_id=$1", [m[1]]);
    return v ? { id: Number(v.id), name: v.name } : null;
  }
  if (m && method === "PUT") {
    const [o] = await tx.unsafe("select campaign_id, source_type, created_by, created_at from salah.orders where id=$1", [m[1]]);
    if (!o) throw new Fail(404, "أمر الشغل غير موجود", "not_found");
    if (!u.edit && !(u.create && String(o.created_by) === u.id && o.created_at >= cairo(Date.now() - 36e5))) throw deny();
    const id = str(d.video_id, 15);
    if (!id) { await tx.unsafe("delete from salah.agency_order_videos where order_id=$1", [m[1]]); return true; }
    if (!/^\d+$/.test(id) || o.source_type !== "ad" || !(await tx.unsafe("select 1 from salah.agency_videos where id=$1 and campaign_id=$2", [id, o.campaign_id])).length) throw bad("الفيديو ده مش تبع الإعلان المختار");
    await tx.unsafe("insert into salah.agency_order_videos(order_id,video_id) values($1,$2) on conflict(order_id) do update set video_id=excluded.video_id", [m[1], id]); return true;
  }
  return undefined;
}
// أرقام كل فيديو من أول ما اشتغل
async function videoStats(tx) {
  const rows = await tx.unsafe(`select v.id, v.name, v.fb_ad_id, v.active, c.name as campaign, coalesce(f.spend,0) as spend, coalesce(f.chats,0)::int as chats, coalesce(o.orders,0)::int as orders, coalesce(o.profit,0) as profit
    from salah.agency_videos v left join salah.campaigns c on c.id=v.campaign_id
    left join (select fb_ad_id, sum(spend) spend, sum(chats) chats from salah.agency_video_days group by 1) f on f.fb_ad_id=v.fb_ad_id
    left join (select x.video_id, o.campaign_id, count(*) filter (where o.status<>'مرتجع') orders, sum(case when o.status='مرتجع' then -o.return_loss else o.total_sell_price-o.total_material_cost-o.shipping_cost end) profit
      from salah.agency_order_videos x join salah.orders o on o.id=x.order_id and o.source_type='ad' and o.status<>'ملغي' group by 1,2) o on o.video_id=v.id and o.campaign_id=v.campaign_id
    order by v.active desc, v.id desc`, []);
  const [u] = await tx.unsafe(`select count(*)::int as n from salah.orders o where o.source_type='ad' and o.status<>'ملغي' and exists(select 1 from salah.agency_videos v where v.campaign_id=o.campaign_id)
    and not exists(select 1 from salah.agency_order_videos x join salah.agency_videos v on v.id=x.video_id and v.campaign_id=o.campaign_id where x.order_id=o.id)`, []);
  return { videos: rows.map((v) => ({ ...v, id: Number(v.id), spend: Number(v.spend), profit: Number(v.profit) })), unassigned: u.n };
}
function cleanPlan(d) {
  const list = (v, max) => { if (!Array.isArray(v) || v.length > max) throw bad("بيانات الخطة غير صالحة"); return v; };
  const p = { sales: num(d.sales, "هدف المبيعات"), ad_cap: num(d.ad_cap, "سقف الإعلانات"), salary_pct: num(d.salary_pct, "نسبة المرتب", 100), salary_cap: num(d.salary_cap, "أقصى مرتب"), chat_max: num(d.chat_max, "أقصى تكلفة رسالة") };
  p.products = list(d.products || [], 12).map((x) => ({ name: str(x.name, 60), orders: num(x.orders, "عدد الأوردرات", 1e5), price: num(x.price, "السعر"), cost: num(x.cost, "التكلفة"), ship: num(x.ship, "الشحن") })).filter((x) => x.name);
  p.weeks = list(d.weeks || [], 6).map((x) => { const from = num(x.from, "اليوم", 31), to = num(x.to, "اليوم", 31); if (from < 1 || to < from) throw bad("أيام الأسبوع غير صالحة"); return { from, to, orders: num(x.orders, "عدد الأوردرات", 1e5), sales: num(x.sales, "المبيعات"), ads: num(x.ads, "الإعلانات") }; });
  p.ads = list(d.ads || [], 12).map((x) => ({ name: str(x.name, 80), when: str(x.when, 60), budget: num(x.budget, "ميزانية الإعلان"), idea: str(x.idea, 300) })).filter((x) => x.name);
  return p;
}
async function month(tx, mo) {
  const like = mo + "-%", q = (s, a) => tx.unsafe(s, a);
  const plan = (await q("select data from salah.agency_plans where month=$1", [mo]))[0]?.data || null;
  const orders = await q(`select o.id, o.order_date as day, o.status, o.source_type as source, o.total_sell_price as sell, o.total_material_cost as mat, o.shipping_cost as ship, o.shipping_entered as shipped, o.deposit_amount as dep, o.return_loss as loss,
    coalesce((select json_agg(json_build_object('n',p.name,'s',i.sell_price_total)) from salah.order_items i left join salah.products p on p.id=i.product_id where i.order_id=o.id),'[]') as items
    from salah.orders o where o.order_date like $1 and o.status<>'ملغي' order by o.order_date, o.id`, [like]);
  const ads = await q("select campaign_key as key, campaign_name as name, day, spend, chats, fb_orders from salah.agency_ad_days where day like $1 order by day desc, campaign_name", [like]);
  const [ex] = await q("select coalesce(sum(amount),0) as t from salah.expenses where expense_date like $1", [like]);
  const funds = await q("select id, kind, amount, day, done, loan_id, notes from salah.agency_funds order by day, id", []);
  const items = await q("select id, kind, title, details, status, to_char(created_at at time zone 'Africa/Cairo','YYYY-MM-DD') as created from salah.agency_items order by id desc limit 200", []);
  const guide = await q("select id, plan, title, body, is_msg, tone from salah.agency_guide order by plan, sort, id", []);
  const months = (await q("select month as m from salah.agency_plans union select distinct left(day,7) from salah.agency_ad_days union select distinct left(order_date,7) from salah.orders order by 1", [])).map((x) => x.m).filter((x) => /^20\d{2}-\d{2}$/.test(x || ""));
  const [sync] = await q("select to_char(max(updated_at) at time zone 'Africa/Cairo','YYYY-MM-DD HH24:MI') as t from salah.agency_ad_days", []);
  const n = Number;
  const vs = await videoStats(tx);
  return { month: mo, ...vs, today: cairo(Date.now()).slice(0, 10), plan, months, synced: sync?.t || null, guide: guide.map((g) => ({ ...g, id: n(g.id) })), expenses: n(ex.t),
    orders: orders.map((o) => ({ ...o, id: n(o.id), sell: n(o.sell), mat: n(o.mat), ship: n(o.ship), shipped: n(o.shipped), dep: n(o.dep), loss: n(o.loss) })),
    ads: ads.map((a) => ({ ...a, spend: n(a.spend) })), funds: funds.map((f) => ({ ...f, id: n(f.id), loan_id: f.loan_id == null ? null : n(f.loan_id), amount: n(f.amount) })), items: items.map((i) => ({ ...i, id: n(i.id) })) };
}
async function handle(req) {
  const url = new URL(req.url), path = url.pathname.replace(/^.*?\/agency(?=\/|$)/, ""), method = req.method; let m;
  const json = async () => { const t = await req.text(); if (t.length > 50000) throw new Fail(413, "البيانات كبيرة"); try { const d = JSON.parse(t); if (d && typeof d === "object") return d; } catch { /* تحت */ } throw bad("بيانات غير صالحة"); };
  const d = method === "POST" || method === "PUT" ? await json() : null;
  return db.begin(async (tx) => {
    const u = await currentUser(tx, req), done = await videoRoutes(tx, u, path, method, d);
    if (done !== undefined) return done;
    if (!u.admin) throw new Fail(403, "للمدير فقط", "forbidden");
    if (path === "/month" && method === "GET") {
      let mo = url.searchParams.get("m");
      if (!mo) { // الشهر الحالي، ولو مالوش خطة واللي بعده ليه خطة يفتح عليه
        const now = cairo(Date.now()).slice(0, 7), next = monthEnd(now + "-01", 1).slice(0, 7);
        const have = (await tx.unsafe("select month from salah.agency_plans where month in ($1,$2)", [now, next])).map((x) => x.month);
        mo = !have.includes(now) && have.includes(next) ? next : now;
      }
      return month(tx, realMonth(mo));
    }
    if ((m = path.match(/^\/plan\/(\d{4}-\d{2})$/)) && method === "PUT") {
      const p = cleanPlan(d);
      await tx.unsafe("insert into salah.agency_plans(month,data) values($1,$2::text::jsonb) on conflict(month) do update set data=excluded.data, updated_at=now()", [realMonth(m[1]), JSON.stringify(p)]); return p;
    }
    if (path === "/funds" && method === "POST") {
      const kind = d.kind === "loan" ? "loan" : "own", amount = num(d.amount, "المبلغ"), day = realDay(d.day), notes = str(d.notes, 200);
      if (!amount) throw bad("اكتب المبلغ");
      const [r] = await tx.unsafe("insert into salah.agency_funds(kind,amount,day,notes) values($1,$2,$3,$4) returning id", [kind, amount, day, notes]);
      if (kind === "loan") {
        const parts = Math.round(num(d.parts || 1, "عدد الأقساط", 12)) || 1, each = Math.floor(amount / parts);
        if (!each) throw bad("المبلغ أصغر من عدد الأقساط");
        for (let i = 0; i < parts; i++) await tx.unsafe("insert into salah.agency_funds(kind,amount,day,done,loan_id) values('repay',$1,$2,false,$3)", [i === parts - 1 ? amount - each * (parts - 1) : each, monthEnd(day, i), r.id]);
      }
      return { id: Number(r.id) };
    }
    if ((m = path.match(/^\/funds\/(\d{1,15})\/done$/)) && method === "PUT") {
      const r = await tx.unsafe("update salah.agency_funds set done=$1 where id=$2 and kind='repay' returning id", [!!d.done, m[1]]);
      if (!r.length) throw new Fail(404, "القسط غير موجود", "not_found"); return true;
    }
    if ((m = path.match(/^\/funds\/(\d{1,15})$/)) && method === "DELETE") {
      const r = await tx.unsafe("delete from salah.agency_funds where id=$1 and kind<>'repay' returning id", [m[1]]);
      if (!r.length) throw new Fail(404, "المبلغ غير موجود", "not_found"); return true;
    }
    if ((path === "/guide" && method === "POST") || ((m = path.match(/^\/guide\/(\d{1,15})$/)) && method === "PUT")) {
      const title = str(d.title, 160), body = str(d.body, 4000), msg = !!Number(d.is_msg), tone = ["now", "hot"].includes(d.tone) ? d.tone : "";
      if (!title || !body) throw bad("اكتب العنوان والكلام");
      if (m) {
        const r = await tx.unsafe("update salah.agency_guide set title=$1, body=$2, is_msg=$3, tone=$4, updated_at=now() where id=$5 returning id", [title, body, msg, tone, m[1]]);
        if (!r.length) throw new Fail(404, "البند غير موجود", "not_found"); return true;
      }
      const plan = ["promo", "map"].includes(d.plan) ? d.plan : "marketing";
      const [r] = await tx.unsafe("insert into salah.agency_guide(plan,sort,title,body,is_msg,tone) values($1::text,(select coalesce(max(sort),0)+10 from salah.agency_guide where plan=$1::text),$2,$3,$4,$5) returning id", [plan, title, body, msg, tone]); return { id: Number(r.id) };
    }
    if ((m = path.match(/^\/guide\/(\d{1,15})$/)) && method === "DELETE") { await tx.unsafe("delete from salah.agency_guide where id=$1", [m[1]]); return true; }
    if (path === "/items" && method === "POST") {
      const kind = ["decision", "problem", "task"].includes(d.kind) ? d.kind : "task", title = str(d.title, 160);
      if (!title) throw bad("اكتب العنوان");
      const [r] = await tx.unsafe("insert into salah.agency_items(kind,title,details) values($1,$2,$3) returning id", [kind, title, str(d.details, 1000)]); return { id: Number(r.id) };
    }
    if ((m = path.match(/^\/items\/(\d{1,15})$/)) && method === "PUT") {
      if (!["open", "approved", "rejected", "done"].includes(d.status)) throw bad("الحالة غير صالحة");
      const r = await tx.unsafe("update salah.agency_items set status=$1::text, decided_at=case when $1::text='open' then null else now() end where id=$2 returning id", [d.status, m[1]]);
      if (!r.length) throw new Fail(404, "البند غير موجود", "not_found"); return true;
    }
    if ((m = path.match(/^\/items\/(\d{1,15})$/)) && method === "DELETE") { await tx.unsafe("delete from salah.agency_items where id=$1", [m[1]]); return true; }
    throw new Fail(404, "المسار غير موجود", "not_found");
  });
}
Deno.serve({ port: Number(env("LOCAL_PORT") || 8000) }, async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: HEAD });
  try { return reply(200, { data: await handle(req) }); }
  catch (e) {
    if (e instanceof Fail) return reply(e.status, { error: { code: e.code, message: e.message } });
    console.error(e && e.code, e && e.message); return reply(500, { error: { code: "internal", message: "حصل خطأ في السيرفر. جرّب تاني بعد شوية" } });
  }
});
