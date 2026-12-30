const login = byId("login");
const content = byId("content");
const search = byId("search");

const PAGES = {
  overview: ["overview", "Overview", "How the shop is doing today"],
  refunds: ["refunds", "Refunds", "Review each request and make a decision"],
  orders: ["orders-tab", "Orders", "Search, sort and inspect every order"],
  customers: ["customers", "Customers", "Everyone who shops at ShopEase"],
  assistant: ["assistant", "Assistant", "Ask questions about one customer or the whole shop"],
  activity: ["activity", "Activity", "The latest 100 recorded actions"],
  policies: ["policies", "Policies", "The rules the assistant answers from"],
};
const COLUMNS = [
  ["id", "Order"], ["customer", "Customer"], ["item", "Item"], ["amount", "Price"],
  ["status", "Status"], ["delivered_on", "Delivered"], ["refund_status", "Refund"],
  ["refund_check", "Refund check"],
];
const FILTERS = {
  All: () => true,
  "Refund allowed": (o) => o.refund_check === "Allowed",
  "Has a request": (o) => o.refund_status,
  Waiting: (o) => o.refund_status === "pending",
  Approved: (o) => o.refund_status === "approved",
  Rejected: (o) => o.refund_status === "rejected",
  Delivered: (o) => o.status === "delivered",
  Shipped: (o) => o.status === "shipped",
  Processing: (o) => o.status === "processing",
  "On the way": (o) => o.status !== "delivered",
  "Final sale": (o) => o.final_sale,
};
const MAIN_FILTERS = ["All", "Refund allowed", "Has a request", "On the way", "Final sale"];
const ACTIONS = {
  refund_requested: ["Refund requested", "refund", "amber"],
  refund_refused: ["Refund blocked by rules", "shield", "rose"],
  refund_details_added: ["Customer added details", "chat", "lime"],
  messaged_customer: ["Message sent to customer", "chat", "sky"],
  refund_approved: ["Refund approved", "check", "lime"],
  refund_rejected: ["Refund rejected", "close", "rose"],
  listed_orders: ["Assistant listed orders", "list", "indigo"],
  looked_up_order: ["Assistant looked up an order", "search", "indigo"],
  asked_assistant: ["Staff asked the assistant", "spark", "sky"],
};

// Sent only while signing in. After that the browser keeps a signed cookie.
let password = "";
let signedIn = false;
let data = { pending: [], log: [], orders: [], policies: [] };
let lastSeen = "";
let filter = "All";
let sort = { key: "id", direction: 1 };
let selected = null;  // the refund request open in the inbox
let actor = "All";
let shownOrders = [];
// Text being typed, so that redrawing does not lose it.
const notes = new Map();
const questions = new Map();

const sum = (rows) => rows.reduce((total, o) => total + Number(o.amount), 0);
const orderById = (id) => data.orders.find((o) => o.id === id);
const countOf = (name) => data.orders.filter(FILTERS[name]).length;
orderLinks = { has: (id) => !!orderById(id), open: (id) => showDetail(orderById(id)) };

async function call(path, method = "GET", body = undefined) {
  const headers = {};
  if (password) headers["X-Admin-Token"] = password;
  if (body) headers["Content-Type"] = "application/json";
  const response = await fetch(path, { method, headers, body: body && JSON.stringify(body) });
  if (response.status === 401) throw new Error("Wrong staff password.");
  if (response.status === 429) throw new Error("Too many wrong passwords. Try again in 15 minutes.");
  if (!response.ok) throw new Error("That did not work. Reload and try again.");
  return response.json();
}

// ---------- Navigation ----------

function openTab(name) {
  for (const tab of document.querySelectorAll("[data-tab]")) {
    tab.classList.toggle("active", tab.dataset.tab === name);
    if (tab.dataset.tab === name) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  }
  for (const [key, [id]] of Object.entries(PAGES)) byId(id).hidden = key !== name;
  byId("page-title").textContent = PAGES[name][1];
  byId("page-sub").textContent = PAGES[name][2];
  document.querySelector(".work").scrollTop = 0;
}

function showOrders(name, text = "") {
  filter = name;
  search.value = text;
  renderOrders();
  openTab("orders");
}

function openRequest(id) {
  selected = id;
  renderPending();
  openTab("refunds");
}

function askAbout(customerId) {
  byId("detail").close();
  assistantTab.focus(customerId);
  openTab("assistant");
}

// ---------- Overview ----------

function bar(share, kind) {
  const fill = el("i", { class: `fill-${kind}` });
  fill.style.width = `${share * 100}%`;
  return el("span", { class: "bar" }, fill);
}

function renderOverview() {
  const refunded = sum(data.orders.filter(FILTERS.Approved));
  const kpis = [
    ["Refunds waiting", data.pending.length, `${rupees(sum(data.pending))} to review`, "inbox", "amber", () => openTab("refunds")],
    ["Total orders", data.orders.length, `${rupees(sum(data.orders))} in sales`, "box", "indigo", () => showOrders("All")],
    ["On the way", countOf("On the way"), `${countOf("Shipped")} shipped`, "truck", "sky", () => showOrders("On the way")],
    ["Money refunded", rupees(refunded), `${plural(countOf("Approved"), "refund")} approved`, "refund", "lime", () => showOrders("Approved")],
    ["Customers", new Set(data.orders.map((o) => o.email)).size, "View all customers", "users", "sky", () => openTab("customers")],
    ["Final sale", countOf("Final sale"), "Cannot be refunded", "tag", "rose", () => showOrders("Final sale")],
  ];
  byId("stats").replaceChildren(...kpis.map(([label, value, hint, glyph, tone, action]) =>
    el("button", { class: "kpi", type: "button", onclick: action },
      el("span", { class: `product ${tone}` }, icon(glyph)),
      el("span", { class: "grow" }, el("small", { text: label }), el("strong", { text: value }), el("small", { text: hint })))));

  const total = data.orders.length || 1;
  byId("status-chart").replaceChildren(...["Delivered", "Shipped", "Processing"].map((name) => {
    const n = countOf(name);
    return el("button", { class: "chart-row", type: "button", onclick: () => showOrders(name) },
      el("span", { class: "chart-label" }, el("span", { text: name }),
        el("strong", { text: `${n} · ${Math.round((n / total) * 100)}%` })),
      bar(n / total, name.toLowerCase()));
  }));

  const parts = [["Waiting", "pending"], ["Approved", "approved"], ["Rejected", "rejected"]];
  const requests = countOf("Has a request");
  let at = 0;
  const stops = parts.map(([name, kind]) => {
    const from = at;
    at += requests ? (countOf(name) / requests) * 100 : 0;
    return `var(--c-${kind}) ${from}% ${at}%`;
  });
  const ring = el("div", { class: "ring" }, el("div", {}, el("strong", { text: requests }), el("small", { text: "requests" })));
  if (requests) ring.style.background = `conic-gradient(${stops.join(",")})`;
  byId("refund-chart").replaceChildren(el("div", { class: "donut" }, ring,
    el("div", { class: "legend" }, ...parts.map(([name, kind]) =>
      el("button", { type: "button", onclick: () => (kind === "pending" ? openTab("refunds") : showOrders(name)) },
        el("i", { class: `fill-${kind}` }), el("span", { class: "grow", text: name }), el("strong", { text: countOf(name) }))))));

  byId("next-up").replaceChildren(...data.pending.slice(0, 4).map((r) => queueItem(r, () => openRequest(r.id))));
  if (!data.pending.length) byId("next-up").append(emptyState("check", "All caught up"));
  byId("recent").replaceChildren(...data.log.slice(0, 4).map(logItem));
  if (!data.log.length) byId("recent").append(el("li", {}, emptyState("pulse", "No activity yet")));
}

// ---------- Refund inbox ----------

function requestState(r) {
  if (r.reason.includes("\nReply to staff: ")) return badge("Customer replied", "approved");
  if (r.staff_message) return badge("Awaiting customer", "shipped");
  if (r.attempt > 1) return badge("Second request", "rejected");
  return badge("New", "pending");
}

function queueItem(r, onclick) {
  return el("button", { class: "queue-item", type: "button", onclick },
    avatar(r.customer),
    el("span", { class: "grow" },
      el("span", { class: "between" }, el("strong", { text: r.customer }), el("strong", { text: rupees(r.amount) })),
      el("small", { text: `${r.item} · #${r.order_id}` }),
      el("span", { class: "between" }, requestState(r), el("small", { text: timeAgo(r.created_at) }))));
}

// A text box with ready-made phrases that fill it in.
function textBox(store, id, placeholder, phrases) {
  const box = el("textarea", { rows: "2", maxlength: "500", placeholder, "aria-label": placeholder,
    oninput: () => store.set(id, box.value) });
  box.value = store.get(id) || "";
  const picks = el("div", { class: "picks" }, ...phrases.map(([label, text]) =>
    el("button", { class: "quick-btn", type: "button", text: label,
      onclick: () => { box.value = text; store.set(id, text); box.focus(); } })));
  return { box, picks };
}

function confirmDecision(r, approve) {
  const dialog = byId("confirm");
  const note = (notes.get(r.id) || "").trim();
  const yes = el("button", { class: approve ? "btn primary" : "btn danger", type: "button",
    text: approve ? "Yes, approve" : "Yes, reject" });
  yes.onclick = async () => {
    yes.disabled = true;
    try {
      await call(`/admin/refunds/${r.id}/${approve ? "approve" : "reject"}`, "POST", { note });
      notes.delete(r.id);
      questions.delete(r.id);
      dialog.close();
      notify(`Request #${r.id} ${approve ? "approved" : "rejected"}`);
      await refresh(true);
    } catch (error) {
      dialog.close();
      notify(error.message, "bad");
    }
  };
  dialog.replaceChildren(el("div", { class: "modal-body" },
    el("span", { class: `product big ${approve ? "lime" : "rose"}` }, icon(approve ? "check" : "close")),
    el("h2", { text: approve ? `Approve ${rupees(r.amount)} refund?` : "Reject this refund?" }),
    el("p", { class: "muted", text: `${r.customer} · ${r.item} (#${r.order_id}). This cannot be undone.` }),
    note ? el("div", { class: "thread-line from-staff" }, el("small", { text: "Your note" }), el("p", { text: note })) : null,
    el("div", { class: "actions center-row" },
      el("button", { class: "btn outline", type: "button", text: "Cancel", onclick: () => dialog.close() }), yes)));
  dialog.showModal();
}

function askSection(r) {
  if (r.staff_message) return null;
  const { box, picks } = textBox(questions, r.id, "Ask the customer for more detail", [
    ["Describe the problem", "Could you describe the problem in more detail?"],
    ["When did it happen?", "When did you first notice the problem?"],
    ["Is it unused?", "Is the item unused and in its original packaging?"],
  ]);
  const button = el("button", { class: "btn small outline", type: "button" }, icon("send"), "Send message");
  button.onclick = async () => {
    const message = box.value.trim();
    if (message.length < 3) { box.focus(); return notify("Type your question first.", "bad"); }
    button.disabled = true;
    try {
      await call(`/admin/refunds/${r.id}/message`, "POST", { message });
      questions.delete(r.id);
      notify("Message sent to the customer");
      await refresh(true);
    } catch (error) {
      notify(error.message, "bad");
      button.disabled = false;
    }
  };
  return el("section", { class: "review-part" },
    el("h3", { text: "Need more information?" }),
    el("p", { class: "muted small-text", text: "You can send the customer one message about this request." }),
    picks, box, button);
}

function reviewPanel(r) {
  const order = orderById(r.order_id);
  const theirs = data.orders.filter((o) => o.customer_id === order?.customer_id);
  const others = theirs.filter((o) => o.refund_status && o.id !== r.order_id).length;
  const asked = new Date(r.created_at);
  const gap = Math.max(0, Math.round((Date.UTC(asked.getFullYear(), asked.getMonth(), asked.getDate())
    - Date.parse(r.delivered_on)) / 864e5));
  const check = (text) => el("li", {}, icon("check"), text);
  const note = textBox(notes, r.id, "Note to the customer (optional)", [
    ["Apologise", "Sorry for the trouble. Your refund is on its way."],
    ["Not enough detail", "We need more detail about the problem to approve this."],
    ["Outside policy", "This request does not meet our refund policy."],
  ]);
  return [
    el("div", { class: "review-head" }, productIcon(r.item),
      el("div", { class: "grow" }, el("h2", { text: r.item }),
        el("small", { text: `Request #${r.id} · Order #${r.order_id} · Delivered ${niceDate(r.delivered_on)}` })),
      el("strong", { class: "amount", text: rupees(r.amount) })),
    el("div", { class: "facts" },
      el("div", {}, el("small", { text: "Customer" }), el("strong", { text: r.customer })),
      el("div", {}, el("small", { text: "Lifetime spend" }), el("strong", { text: rupees(sum(theirs)) })),
      el("div", {}, el("small", { text: "Other refunds" }), el("strong", { text: others })),
      el("div", {}, el("small", { text: "Attempt" }), el("strong", { text: `${r.attempt} of 2` }))),
    el("ul", { class: "checks", "aria-label": "Rules this request passed" },
      check("Delivered"), check("Not final sale"), check(`Asked ${plural(gap, "day")} after delivery`)),
    r.attempt > 1 ? el("p", { class: "notice", text:
      `Second and last request. Rejected before${r.previous_note ? `: ${r.previous_note}` : "."}` }) : null,
    el("section", { class: "review-part" }, el("h3", { text: "Conversation" }), reasonThread(r.reason, r.staff_message)),
    askSection(r),
    el("section", { class: "review-part" }, el("h3", { text: "Your decision" }), note.picks, note.box,
      el("div", { class: "actions" },
        el("button", { class: "btn primary", type: "button", onclick: () => confirmDecision(r, true) }, icon("check"), "Approve"),
        el("button", { class: "btn danger-soft", type: "button", onclick: () => confirmDecision(r, false) }, icon("close"), "Reject"),
        el("span", { class: "grow" }),
        order ? el("button", { class: "btn quiet", type: "button", text: "Order details", onclick: () => showDetail(order) }) : null)),
  ].filter(Boolean);
}

function renderPending() {
  const order = { old: (a, b) => a.id - b.id, new: (a, b) => b.id - a.id, high: (a, b) => b.amount - a.amount };
  const list = [...data.pending].sort(order[byId("queue-sort").value]);
  byId("nav-count").textContent = list.length || "";
  byId("queue-total").textContent = `${list.length} waiting`;
  byId("inbox").classList.toggle("is-empty", !list.length);
  if (!list.length) {
    byId("pending").replaceChildren();
    byId("review").replaceChildren(emptyState("check", "All caught up", "No refund requests are waiting."));
    return;
  }
  if (!list.some((r) => r.id === selected)) selected = list[0].id;
  byId("pending").replaceChildren(...list.map((r) => {
    const item = queueItem(r, () => {
      selected = r.id;
      renderPending();
      if (innerWidth <= 860) byId("review").scrollIntoView({ behavior: "smooth" });
    });
    item.classList.toggle("active", r.id === selected);
    return item;
  }));
  byId("review").replaceChildren(...reviewPanel(list.find((r) => r.id === selected)));
}

// ---------- Orders ----------

function renderOrders() {
  const names = MAIN_FILTERS.includes(filter) ? MAIN_FILTERS : [...MAIN_FILTERS, filter];
  byId("filters").replaceChildren(...names.map((name) =>
    chip(name, name === filter, () => { filter = name; renderOrders(); }, countOf(name))));

  byId("head").replaceChildren(el("tr", {}, ...COLUMNS.map(([key, label]) => {
    const arrow = sort.key === key ? (sort.direction === 1 ? " ↑" : " ↓") : "";
    return el("th", {}, el("button", { class: "sort", type: "button", text: label + arrow,
      onclick: () => { sort = { key, direction: sort.key === key ? -sort.direction : 1 }; renderOrders(); } }));
  })));

  const wanted = search.value.trim().toLowerCase();
  shownOrders = data.orders
    .filter(FILTERS[filter])
    .filter((o) => !wanted || COLUMNS.map(([key]) => o[key] ?? "").join(" ").toLowerCase().includes(wanted))
    .sort((a, b) => sort.direction *
      String(a[sort.key] ?? "").localeCompare(String(b[sort.key] ?? ""), undefined, { numeric: true }));

  byId("orders").replaceChildren(...shownOrders.map((o) => el("tr", { onclick: () => showDetail(o) },
    el("td", {}, el("button", { class: "link", type: "button", text: `#${o.id}` })),
    el("td", { text: o.customer }),
    el("td", {}, el("span", { class: "cell" }, productIcon(o.item), o.item, o.final_sale ? badge("Final sale", "final") : null)),
    el("td", { text: rupees(o.amount) }),
    el("td", {}, badge(o.status, o.status)),
    el("td", { text: niceDate(o.delivered_on) || "—" }),
    el("td", {}, o.refund_status ? badge(o.refund_status, o.refund_status) : "—"),
    el("td", { class: o.refund_check === "Allowed" ? "ok-text" : "muted", text: o.refund_check }))));
  if (!shownOrders.length) {
    byId("orders").append(el("tr", {}, el("td", { colspan: COLUMNS.length }, emptyState("search", "No matching orders"))));
  }
  byId("count").textContent = `Showing ${shownOrders.length} of ${data.orders.length} orders · ${rupees(sum(shownOrders))} total`;
}

function exportCsv() {
  // A leading quote stops spreadsheet programs from running text as a formula.
  const cell = (v) => `"${String(v ?? "").replace(/^([=+\-@])/, "'$1").replaceAll('"', '""')}"`;
  const lines = [COLUMNS.map(([, label]) => label), ...shownOrders.map((o) => COLUMNS.map(([key]) => o[key]))];
  const link = el("a", { download: "shopease-orders.csv",
    href: URL.createObjectURL(new Blob([lines.map((l) => l.map(cell).join(",")).join("\n")], { type: "text/csv" })) });
  link.click();
  URL.revokeObjectURL(link.href);
  notify(`Exported ${plural(shownOrders.length, "order")}`);
}

function showDetail(o) {
  const dialog = byId("detail");
  const request = data.pending.find((r) => r.order_id === o.id);
  const rows = [
    ["Customer", o.customer], ["Email", o.email], ["Status", o.status],
    ["Final sale", o.final_sale ? "Yes" : "No"], ["Refund request", o.refund_status || "None"],
    ["Requests used", o.attempts ? `${o.attempts} of 2` : ""],
    ["Requested", niceDate(o.refund_requested_at)], ["Decided", niceDate(o.refund_decided_at)],
    ["Refund check", o.refund_check],
  ].filter(([, value]) => value);
  dialog.replaceChildren(el("div", { class: "drawer-body" },
    el("div", { class: "between" }, el("small", { text: `Order #${o.id}` }),
      el("button", { class: "icon-btn", type: "button", "aria-label": "Close", onclick: () => dialog.close() }, icon("close"))),
    el("div", { class: "review-head" }, productIcon(o.item), el("h2", { class: "grow", text: o.item }),
      el("strong", { class: "amount", text: rupees(o.amount) })),
    ...orderDetails(o),
    el("dl", {}, ...rows.flatMap(([label, value]) => [el("dt", { text: label }), el("dd", { text: value })])),
    el("div", { class: "actions" },
      request ? el("button", { class: "btn primary", type: "button", text: "Review refund",
        onclick: () => { dialog.close(); openRequest(request.id); } }) : null,
      el("button", { class: "btn outline", type: "button", onclick: () => askAbout(o.customer_id) },
        icon("spark"), "Ask about customer"))));
  dialog.showModal();
}

// ---------- Customers, policies, activity ----------

function renderCustomers() {
  const wanted = byId("c-search").value.trim().toLowerCase();
  const people = [...Map.groupBy(data.orders, (o) => o.customer_id).values()].map((orders) => ({
    ...orders[0], orders, spent: sum(orders), refunds: orders.filter((o) => o.refund_status).length,
  }));
  const order = { name: (a, b) => a.customer.localeCompare(b.customer), spent: (a, b) => b.spent - a.spent,
    refunds: (a, b) => b.refunds - a.refunds || b.spent - a.spent };
  const shown = people.filter((p) => `${p.customer} ${p.email}`.toLowerCase().includes(wanted))
    .sort(order[byId("c-sort").value]);
  byId("customer-cards").replaceChildren(...shown.map((p) => {
    const waiting = p.orders.filter(FILTERS.Waiting).length;
    return el("article", { class: "panel card" },
      el("div", { class: "card-head" }, avatar(p.customer),
        el("div", { class: "grow" }, el("strong", { text: p.customer }), el("small", { text: p.email })),
        waiting ? badge(`${waiting} waiting`, "pending") : null),
      el("div", { class: "facts three" },
        el("div", {}, el("small", { text: "Orders" }), el("strong", { text: p.orders.length })),
        el("div", {}, el("small", { text: "Spent" }), el("strong", { text: rupees(p.spent) })),
        el("div", {}, el("small", { text: "Refunds" }), el("strong", { text: p.refunds }))),
      el("small", { text: `${p.orders.filter(FILTERS["On the way"]).length} on the way` }),
      el("div", { class: "actions" },
        el("button", { class: "btn small outline", type: "button", text: "View orders", onclick: () => showOrders("All", p.customer) }),
        el("button", { class: "btn small soft", type: "button", onclick: () => askAbout(p.customer_id) }, icon("spark"), "Ask assistant")));
  }));
  if (!shown.length) byId("customer-cards").append(emptyState("users", "No matching customers"));
}

function renderPolicies() {
  const look = { shipping: ["truck", "sky"], returns: ["box", "indigo"], refunds: ["refund", "lime"], cancellation: ["close", "rose"] };
  byId("policy-cards").replaceChildren(...data.policies.map((policy) => {
    const [glyph, tone] = look[policy.topic] || ["book", "amber"];
    return el("article", { class: "panel card" },
      el("div", { class: "card-head" }, el("span", { class: `product ${tone}` }, icon(glyph)), el("h2", { class: "cap", text: policy.topic })),
      el("p", { text: policy.body }));
  }));
}

function logItem(entry) {
  const [label, glyph, tone] = ACTIONS[entry.action] || [entry.action.replaceAll("_", " "), "pulse", "indigo"];
  const who = data.orders.find((o) => o.customer_id === entry.customer_id)?.customer;
  const order = orderById(entry.order_id);
  return el("li", {}, el("span", { class: `product ${tone}` }, icon(glyph)),
    el("div", { class: "grow" },
      el("div", { class: "between" }, el("strong", { text: label }), el("small", { text: timeAgo(entry.at) })),
      el("div", { class: "feed-meta" }, badge(entry.actor, entry.actor),
        who ? el("span", { text: who }) : null,
        order ? el("button", { class: "order-link", type: "button", text: `#${order.id}`, onclick: () => showDetail(order) })
          : entry.order_id ? el("span", { text: `#${entry.order_id}` }) : null,
        entry.detail ? el("span", { class: "muted", text: entry.detail }) : null)));
}

function renderLog() {
  const names = { All: "Everyone", customer: "Customers", staff: "Staff", agent: "Assistant" };
  const of = (key) => data.log.filter((e) => key === "All" || e.actor === key);
  byId("log-filters").replaceChildren(...Object.entries(names).map(([key, label]) =>
    chip(label, key === actor, () => { actor = key; renderLog(); }, of(key).length)));
  byId("log").replaceChildren(...of(actor).map(logItem));
  if (!of(actor).length) byId("log").append(el("li", {}, emptyState("pulse", "No activity yet")));
}

// ---------- Loading and sign-in ----------

async function refresh(force = false) {
  const [pending, log, orders, policies] = await Promise.all(
    [call("/admin/refunds"), call("/admin/log"), call("/admin/orders"), call("/admin/policies")]);
  if (!signedIn) return;  // signed out while loading
  const seen = JSON.stringify([pending, log, orders, policies]);
  if (!force && seen === lastSeen) return;
  if (lastSeen && !force) {
    const known = new Set(data.pending.map((r) => r.id));
    const fresh = pending.filter((r) => !known.has(r.id)).length;
    if (fresh) notify(`${plural(fresh, "new refund request")} arrived`, "news");
  }
  lastSeen = seen;
  data = { pending, log, orders, policies };
  renderOverview();
  // Leave the inbox alone while someone is typing in it.
  if (force || !byId("review").contains(document.activeElement) || document.activeElement.tagName !== "TEXTAREA") renderPending();
  renderOrders();
  renderCustomers();
  renderPolicies();
  renderLog();
  assistantTab.update(data.orders);
}

function signOut() {
  password = "";
  signedIn = false;
  lastSeen = "";
  selected = null;
  filter = actor = "All";
  search.value = byId("c-search").value = "";
  data = { pending: [], log: [], orders: [], policies: [] };
  showLogin();
  byId("detail").close();
  byId("confirm").close();
  assistantTab.reset();
  notes.clear();
  questions.clear();
  for (const id of ["stats", "status-chart", "refund-chart", "next-up", "recent", "pending", "review", "orders",
    "customer-cards", "policy-cards", "log", "detail", "confirm"]) byId(id).replaceChildren();
}

function showLogin() {
  byId("opening").hidden = true;
  content.hidden = true;
  byId("welcome").hidden = false;
}

function showDesk() {
  signedIn = true;
  byId("opening").hidden = true;
  byId("welcome").hidden = true;
  content.hidden = false;
  openTab("overview");
}

login.onsubmit = async (event) => {
  event.preventDefault();
  const button = byId("login-btn");
  password = byId("password").value.trim();
  byId("login-error").textContent = "";
  button.disabled = true;
  button.textContent = "Signing in…";
  try {
    const response = await fetch("/staff/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    if (response.status === 401) throw new Error("Wrong staff password.");
    if (response.status === 429) throw new Error("Too many wrong passwords. Try again in 15 minutes.");
    if (!response.ok) throw new Error("That did not work. Reload and try again.");
    password = "";
    byId("password").value = "";
    signedIn = true;
    await refresh(true);
    showDesk();
  } catch (error) {
    signOut();
    byId("login-error").textContent = error.message;
  }
  button.disabled = false;
  button.textContent = "Sign in";
};

byId("lock").onclick = async () => {
  try { await fetch("/staff/logout", { method: "POST" }); } catch { /* the page still signs out */ }
  signOut();
};

// A reload keeps the staff cookie, so open the dashboard again when it is still valid.
(async () => {
  try {
    signedIn = true;
    await refresh(true);
    showDesk();
  } catch {
    signedIn = false;
    showLogin();
  }
})();
byId("export").onclick = exportCsv;
byId("reload").onclick = () => refresh(true).then(() => notify("Up to date"), (e) => notify(e.message, "bad"));
byId("jump").onsubmit = (event) => {
  event.preventDefault();
  const text = byId("jump-text").value.trim().replace(/^#/, "");
  byId("jump-text").value = "";
  const exact = orderById(Number(text));
  if (exact) showDetail(exact);
  else showOrders("All", text);
};
document.addEventListener("keydown", (e) => {
  if (e.key === "/" && !content.hidden && !e.target.closest("input, textarea, select, dialog")) {
    e.preventDefault();
    byId("jump-text").focus();
  }
});
search.oninput = renderOrders;
byId("queue-sort").onchange = renderPending;
byId("c-search").oninput = renderCustomers;
byId("c-sort").onchange = renderCustomers;
for (const tab of document.querySelectorAll("[data-tab]")) tab.onclick = () => openTab(tab.dataset.tab);
for (const b of document.querySelectorAll("[data-open]")) b.onclick = () => openTab(b.dataset.open);

// New requests appear by themselves while the dashboard is open and visible.
setInterval(() => {
  if (signedIn && !content.hidden && !document.hidden) refresh().catch(() => {});
}, 15000);
