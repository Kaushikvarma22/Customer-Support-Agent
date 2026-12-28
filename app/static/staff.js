const byId = (id) => document.getElementById(id);
const login = byId("login");
const content = byId("content");
const lockButton = byId("lock");
const search = byId("search");
const toast = byId("toast");

const COLUMNS = [
  ["id", "Order"], ["customer", "Customer"], ["item", "Item"], ["amount", "Price"],
  ["status", "Status"], ["delivered_on", "Delivered"], ["refund_status", "Refund"],
  ["refund_check", "Refund check"],
];
const FILTERS = {
  All: () => true,
  "Refund allowed": (o) => o.refund_check === "Allowed",
  "Has a request": (o) => o.refund_status,
  "On the way": (o) => o.status !== "delivered",
  "Final sale": (o) => o.final_sale,
};

// Kept only in this page's memory; refreshing the page forgets it.
let password = "";
let data = { pending: [], log: [], orders: [], policies: [] };
let lastSeen = "";
let filter = "All";
let sort = { key: "id", direction: 1 };

async function call(path, method = "GET") {
  const response = await fetch(path, { method, headers: { "X-Admin-Token": password } });
  if (response.status === 401) throw new Error("Wrong staff password.");
  if (response.status === 429) throw new Error("Too many wrong passwords. Try again in 15 minutes.");
  if (!response.ok) throw new Error("That did not work. Reload and try again.");
  return response.json();
}

function notify(message) {
  toast.textContent = message;
  toast.className = "show";
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => { toast.className = ""; }, 3000);
}

// The first click asks "sure?", the second one does it.
function decisionButton(label, id, action) {
  const button = el("button", { class: action === "approve" ? "primary" : "danger", type: "button", text: label });
  let armed = false;
  button.onclick = async () => {
    if (!armed) {
      armed = true;
      button.textContent = `Confirm ${label.toLowerCase()}?`;
      setTimeout(() => { armed = false; button.textContent = label; }, 3000);
      return;
    }
    button.disabled = true;
    try {
      await call(`/admin/refunds/${id}/${action}`, "POST");
      notify(`Request #${id}: ${action === "approve" ? "approved" : "rejected"}.`);
      await refresh(true);
    } catch (error) {
      notify(error.message);
      button.disabled = false;
    }
  };
  return button;
}

function renderStats() {
  const count = (status) => data.orders.filter((o) => o.refund_status === status).length;
  const cards = [
    ["Refunds waiting", data.pending.length, "pending"], ["Approved", count("approved"), "approved"],
    ["Rejected", count("rejected"), "rejected"], ["Orders", data.orders.length, "shipped"],
    ["On the way", data.orders.filter((o) => o.status !== "delivered").length, "shipped"],
    ["Customers", new Set(data.orders.map((o) => o.email)).size, "agent-stat"],
  ];
  byId("stats").replaceChildren(...cards.map(([label, value, kind]) =>
    el("div", { class: `stat ${kind}` }, el("strong", { text: value }), el("span", { text: label }))));
}

function renderPending() {
  const cards = data.pending.map((request) =>
    el("article", { class: "panel card" },
      el("div", { class: "card-head" },
        el("span", { class: "avatar", text: initials(request.customer) }),
        el("div", {}, el("strong", { text: request.customer }),
          el("small", { text: `Request #${request.id} · order ${request.order_id}` })),
        el("strong", { class: "amount", text: rupees(request.amount) })),
      el("p", {}, el("strong", { text: request.item }),
        ` · delivered ${niceDate(request.delivered_on)}`),
      el("blockquote", { text: request.reason }),
      el("div", { class: "actions" },
        decisionButton("Approve", request.id, "approve"),
        decisionButton("Reject", request.id, "reject"))));
  byId("pending").replaceChildren(...cards);
  if (!cards.length) {
    byId("pending").append(el("p", { class: "muted", text: "All caught up. Nothing is waiting." }));
  }
}

function renderOrders() {
  byId("filters").replaceChildren(...Object.keys(FILTERS).map((name) =>
    el("button", { class: name === filter ? "chip active" : "chip", type: "button", text: name,
      onclick: () => { filter = name; renderOrders(); } })));

  byId("head").replaceChildren(el("tr", {}, ...COLUMNS.map(([key, label]) => {
    const arrow = sort.key === key ? (sort.direction === 1 ? " ▲" : " ▼") : "";
    return el("th", {}, el("button", { class: "sort", type: "button", text: label + arrow,
      onclick: () => {
        sort = { key, direction: sort.key === key ? -sort.direction : 1 };
        renderOrders();
      } }));
  })));

  const wanted = search.value.trim().toLowerCase();
  const shown = data.orders
    .filter(FILTERS[filter])
    .filter((o) => !wanted || COLUMNS.map(([key]) => o[key] ?? "").join(" ").toLowerCase().includes(wanted))
    .sort((a, b) => sort.direction *
      String(a[sort.key] ?? "").localeCompare(String(b[sort.key] ?? ""), undefined, { numeric: true }));

  byId("orders").replaceChildren(...shown.map((o) => el("tr", { onclick: () => showDetail(o) },
    el("td", {}, el("button", { class: "sort link", type: "button", text: o.id })),
    el("td", { text: o.customer }),
    el("td", { text: o.item }),
    el("td", { text: rupees(o.amount) }),
    el("td", {}, badge(o.status, o.status)),
    el("td", { text: niceDate(o.delivered_on) }),
    el("td", {}, o.refund_status ? badge(o.refund_status, o.refund_status) : null),
    el("td", { class: o.refund_check === "Allowed" ? "ok-text" : "muted", text: o.refund_check }))));
  byId("count").textContent = `Showing ${shown.length} of ${data.orders.length} orders.`;
}

function showDetail(o) {
  const dialog = byId("detail");
  const rows = [
    ["Customer", `${o.customer} (${o.email})`],
    ["Item", o.item],
    ["Price", rupees(o.amount)],
    ["Status", o.status],
    ["Ordered", niceDate(o.ordered_on)],
    ["Delivered", niceDate(o.delivered_on) || "Not yet"],
    ["Final sale", o.final_sale ? "Yes" : "No"],
    ["Refund request", o.refund_status || "None"],
    ["Refund reason", o.refund_reason],
    ["Requested", niceDate(o.refund_requested_at)],
    ["Decided", niceDate(o.refund_decided_at)],
    ["Refund check", o.refund_check],
  ].filter(([, value]) => value);
  dialog.replaceChildren(
    el("h2", { text: `Order ${o.id}` }),
    el("dl", {}, ...rows.flatMap(([label, value]) =>
      [el("dt", { text: label }), el("dd", { text: value })])),
    el("button", { class: "primary", type: "button", text: "Close", onclick: () => dialog.close() }));
  dialog.showModal();
}

function openTab(name) {
  for (const tab of document.querySelectorAll("[data-tab]")) {
    tab.classList.toggle("active", tab.dataset.tab === name);
  }
  for (const [key, page] of Object.entries(pages)) page.hidden = key !== name;
}

function renderCustomers() {
  const groups = Map.groupBy(data.orders, (o) => o.email);
  byId("customer-cards").replaceChildren(...[...groups.values()].map((orders) => {
    const { customer, email } = orders[0];
    const spent = orders.reduce((sum, o) => sum + Number(o.amount), 0);
    const requests = orders.filter((o) => o.refund_status);
    return el("article", { class: "panel card" },
      el("div", { class: "card-head" },
        el("span", { class: "avatar", text: initials(customer) }),
        el("div", {}, el("strong", { text: customer }), el("small", { text: email }))),
      el("p", { text: `${orders.length} orders · ${rupees(spent)} total` }),
      el("p", { class: "muted", text:
        `${orders.filter((o) => o.status !== "delivered").length} on the way · `
        + `${requests.length} refund request(s), ${requests.filter((o) => o.refund_status === "pending").length} waiting` }),
      el("button", { class: "outline small", type: "button", text: "View orders", onclick: () => {
        search.value = customer;
        filter = "All";
        renderOrders();
        openTab("orders");
      } }));
  }));
}

function renderPolicies() {
  byId("policy-cards").replaceChildren(...data.policies.map((policy) =>
    el("article", { class: "panel card" },
      el("h3", { text: policy.topic }),
      el("p", { text: policy.body }))));
}

function renderLog() {
  const items = data.log.map((entry) =>
    el("li", { class: entry.actor },
      el("div", {},
        badge(entry.actor, entry.actor),
        el("strong", { text: entry.action.replaceAll("_", " ") }),
        entry.order_id ? el("span", { text: `order ${entry.order_id}` }) : null),
      el("small", { text: `${new Date(entry.at).toLocaleTimeString()} ${entry.detail}` })));
  byId("log").replaceChildren(...items);
  if (!items.length) byId("log").append(el("p", { class: "muted", text: "No activity yet." }));
}

async function refresh(force = false) {
  const [pending, log, orders, policies] = await Promise.all(
    [call("/admin/refunds"), call("/admin/log"), call("/admin/orders"), call("/admin/policies")]);
  // Redraw only when something changed, so a half-confirmed button is not reset.
  const seen = JSON.stringify([pending, log, orders, policies]);
  if (!force && seen === lastSeen) return;
  lastSeen = seen;
  data = { pending, log, orders, policies };
  renderStats();
  renderPending();
  renderOrders();
  renderCustomers();
  renderPolicies();
  renderLog();
}

function signOut() {
  password = "";
  lastSeen = "";
  data = { pending: [], log: [], orders: [], policies: [] };
  content.hidden = true;
  lockButton.hidden = true;
  login.hidden = false;
  byId("detail").close();
  for (const id of ["stats", "pending", "orders", "customer-cards", "policy-cards", "log", "detail"]) {
    byId(id).replaceChildren();
  }
}

login.onsubmit = async (event) => {
  event.preventDefault();
  password = byId("password").value.trim();
  byId("login-error").textContent = "";
  try {
    await refresh(true);
    byId("password").value = "";
    login.hidden = true;
    content.hidden = false;
    lockButton.hidden = false;
  } catch (error) {
    signOut();
    byId("login-error").textContent = error.message;
  }
};

lockButton.onclick = signOut;
search.oninput = renderOrders;

const pages = {
  refunds: byId("refunds"), orders: byId("orders-tab"), customers: byId("customers"),
  policies: byId("policies"), activity: byId("activity"),
};
for (const tab of document.querySelectorAll("[data-tab]")) tab.onclick = () => openTab(tab.dataset.tab);

// New requests appear by themselves while the dashboard is open and visible.
setInterval(() => {
  if (password && !content.hidden && !document.hidden) refresh().catch(() => {});
}, 15000);
