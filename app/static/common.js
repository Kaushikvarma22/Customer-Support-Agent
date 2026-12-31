// Helpers shared by the customer page and the staff page.

const byId = (id) => document.getElementById(id);

// Builds an element. Text is always set as text, so data can never run as code.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key.startsWith("on")) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

const rupees = (amount) => "₹" + Number(amount).toLocaleString("en-IN");
const initials = (name) => name.split(" ").map((part) => part[0]).join("").slice(0, 2);
const niceDate = (value) =>
  value ? new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "";
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// Whole days since a "YYYY-MM-DD" date.
function daysSince(value) {
  const [y, m, d] = value.split("-").map(Number);
  const now = new Date();
  return Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(y, m - 1, d)) / 864e5);
}

function timeAgo(value) {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(value)) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} h ago`;
  return niceDate(value);
}

// ---------- Icons ----------

const ICONS = {
  bag: "M6 8h12l1 12H5zM9 10V7a3 3 0 0 1 6 0v3",
  box: "M12 3l8 4v10l-8 4-8-4V7zM4 7l8 4 8-4M12 11v10",
  truck: "M2 6h12v10H2zM14 10h4l4 4v2h-8M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  check: "M5 12.5l4.5 4.5L19 7.5",
  close: "M6 6l12 12M18 6L6 18",
  refund: "M4 9h11a5 5 0 0 1 0 10H8M8 5L4 9l4 4",
  chat: "M4 5h16v11H9l-5 4zM8 10h8",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  send: "M4 12l16-8-6 16-3-7zM11 13l9-9",
  history: "M4 12a8 8 0 1 0 2.5-5.8L4 8.5M4 4v4.5h4.5M12 8v4l3 2",
  plus: "M12 5v14M5 12h14",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  shield: "M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6zM9 12l2 2 4-4",
  home: "M4 11l8-7 8 7v9h-5v-6H9v6H4z",
  inbox: "M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5",
  list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  users: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1M16 3.5a4 4 0 0 1 0 7M19 14.5a6 6 0 0 1 3 5.5v1",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 21a7 7 0 0 1 14 0",
  book: "M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 19V5M8 7h7M8 11h5",
  pulse: "M3 12h4l3-8 4 16 3-8h4",
  spark: "M12 3l2 6 6 3-6 3-2 6-2-6-6-3 6-3z",
  moon: "M20 14A8 8 0 1 1 10 4a7 7 0 0 0 10 10z",
  sun: "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5",
  out: "M10 4H5v16h5M15 8l4 4-4 4M19 12H9",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  download: "M12 4v11M7 10l5 5 5-5M5 20h14",
  tag: "M3 12V4h8l10 10-8 8zM7.5 8h.01",
  bell: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4",
  arrow: "M9 6l6 6-6 6",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01",
  refresh: "M20 11a8 8 0 0 0-14-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4l2-2M20 20v-5h-5",
  headset: "M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H5a1 1 0 0 1-1-1zM20 14h-3v6h2a1 1 0 0 0 1-1z",
  device: "M3 5h18v11H3zM8 20h8M12 16v4",
  shirt: "M8 4L3 7l2 5 3-1v9h8v-9l3 1 2-5-5-3a4 4 0 0 1-8 0z",
  cup: "M5 8h11v7a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 10h2a2.5 2.5 0 0 1 0 5h-2M8 3v2M12 3v2",
  ball: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM5.5 6c3 3 3 9 0 12M18.5 6c-3 3-3 9 0 12",
  lamp: "M8 3h8l4 9H4zM12 12v8M8 20h8",
  gem: "M6 4h12l4 6-10 11L2 10zM2 10h20M10 4l-2 6 4 11 4-11-2-6",
};

function icon(name) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  const path = document.createElementNS(ns, "path");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "ic");
  svg.setAttribute("aria-hidden", "true");
  path.setAttribute("d", ICONS[name] || ICONS.box);
  svg.append(path);
  return svg;
}

// Icons written in the HTML as <i data-icon="name">.
for (const spot of document.querySelectorAll("[data-icon]")) spot.replaceWith(icon(spot.dataset.icon));

// A picture for each kind of product, guessed from its name.
const KINDS = [
  ["headset", "sky", /headphone|earbud|earphone|speaker/],
  ["ball", "lime", /yoga|resistance|roller|dumbbell|cricket|football|racket|helmet|shaker|tent|sleeping|torch|binocular|first aid|game|blocks/],
  ["device", "indigo", /watch|band|keyboard|mouse|tablet|webcam|hub|ssd|hdmi|power|monitor|phone|charger|protector|light|laptop/],
  ["shirt", "rose", /shoe|jacket|boots|socks|sandal|saree|kurta|pants|shirt/],
  ["gem", "rose", /sunglass|earring|perfume|serum|jewellery|dryer|trimmer/],
  ["bag", "amber", /bag|backpack|wallet|umbrella/],
  ["cup", "amber", /coffee|fryer|blender|pan|kettle|mixer|cooker|purifier|lunch|bottle|flask|spice|container|thermos/],
  ["book", "lime", /notebook|book|novel|sketch|canvas|brush|easel|pen|paper|watercolour/],
  ["lamp", "sky", /lamp|chair|table|organiser|extension|candle|bedsheet|clock|vacuum|curtain|mat|fan|iron/],
];

function productIcon(item) {
  const name = item.toLowerCase();
  const [glyph, tone] = KINDS.find(([, , words]) => words.test(name)) || ["box", "indigo"];
  return el("span", { class: `product ${tone}` }, icon(glyph));
}

function avatar(name) {
  const tone = ["sky", "rose", "amber", "lime", "indigo"][[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % 5];
  return el("span", { class: `avatar ${tone}`, text: initials(name) });
}

const badge = (text, kind) => el("span", { class: `badge b-${kind}`, text });

function chip(label, active, onclick, count) {
  return el("button", { class: active ? "chip active" : "chip", type: "button", "aria-pressed": active, onclick },
    label, count === undefined ? null : el("span", { class: "count", text: count }));
}

function emptyState(glyph, title, text) {
  return el("div", { class: "empty" }, el("span", { class: "empty-icon" }, icon(glyph)),
    el("strong", { text: title }), text ? el("p", { class: "muted", text }) : null);
}

// ---------- Orders ----------

const ORDER_STEPS = [["processing", "Ordered"], ["shipped", "Shipped"], ["delivered", "Delivered"]];

function tracker(status) {
  const reached = ORDER_STEPS.findIndex(([step]) => step === status);
  return el("ol", { class: `tracker at-${reached}`, "aria-label": `Delivery progress: ${status}` },
    ...ORDER_STEPS.map(([, label], i) => el("li", { class: i <= reached ? "done" : "" },
      el("span", { class: "node" }, i <= reached ? icon("check") : null), label)));
}

function miniProgress(status) {
  const reached = ORDER_STEPS.findIndex(([step]) => step === status);
  return el("span", { class: `mini ${status}-bar`, "aria-hidden": "true" },
    ...ORDER_STEPS.map((_, i) => el("i", { class: i <= reached ? "on" : "" })));
}

// Splits a stored reason into the first reason and what was added later.
function reasonThread(reason, staffMessage) {
  const parts = (reason || "").split(/\n(?=Added later: |Reply to staff: )/);
  const line = (who, text, kind) => el("div", { class: `thread-line ${kind}` },
    el("small", { text: who }), el("p", { text }));
  const lines = [line("Reason for refund", parts[0], "from-customer")];
  let asked = !staffMessage;
  const ask = () => { if (!asked) { lines.push(line("Staff asked", staffMessage, "from-staff")); asked = true; } };
  for (const part of parts.slice(1)) {
    if (part.startsWith("Reply to staff: ")) {
      ask();
      lines.push(line("Reply to staff", part.slice(16), "from-customer"));
    } else {
      lines.push(line("Added later", part.slice(13), "from-customer"));
    }
  }
  ask();
  return el("div", { class: "thread" }, ...lines);
}

const STAFF_MESSAGES = 6;  // the reason, plus later messages kept for staff
const requestReason = (o) => o.refund_reason ?? o.reason ?? "";
const customerMessages = (o) => 1 + (requestReason(o).match(/\n(?:Added later|Reply to staff): /g) || []).length;
const canMessageStaff = (o) => o.refund_status === "pending" && customerMessages(o) < STAFF_MESSAGES;
const awaitingReply = (o) => o.refund_status === "pending" && !!o.staff_message
  && !requestReason(o).includes("\nReply to staff: ");

function orderDetails(order) {
  return [
    tracker(order.status),
    el("p", { class: "muted small-text", text: `Ordered ${niceDate(order.ordered_on)} · `
      + (order.delivered_on ? `delivered ${niceDate(order.delivered_on)}` : "not delivered yet") }),
    order.final_sale ? el("p", { class: "notice", text: "Final sale: this item cannot be returned or refunded." }) : null,
    order.refund_reason ? reasonThread(order.refund_reason, order.staff_message) : null,
    order.staff_note ? el("div", { class: "thread-line from-staff" },
      el("small", { text: "Staff note" }), el("p", { text: order.staff_note })) : null,
  ];
}

function orderBadges(order) {
  return el("span", { class: "badges" },
    order.refund_status ? badge(`Refund ${order.refund_status}`, order.refund_status) : badge(order.status, order.status),
    order.final_sale ? badge("Final sale", "final") : null);
}

// ---------- Chat ----------

// Set by each page: lets order numbers in replies open that order.
let orderLinks = { has: () => false, open: () => {} };

// Shows **bold** and makes known order numbers clickable, without innerHTML.
function setText(node, text) {
  const pieces = [];
  text.split("**").forEach((part, i) => {
    const target = i % 2 ? el("strong") : null;
    const out = [];
    for (const bit of part.split(/((?<!(?:Rs\.?|INR|₹|\$)\s?)(?<![\d,.])#?\b\d{4,}\b(?![.,]\d))/)) {
      const id = Number(bit.replace("#", ""));
      if (/^#?\d{4,}$/.test(bit) && orderLinks.has(id)) {
        out.push(el("button", { class: "order-link", type: "button", title: "Show this order", text: bit,
          onclick: () => orderLinks.open(id) }));
      } else if (bit) out.push(bit);
    }
    if (target) { target.append(...out); pieces.push(target); } else pieces.push(...out);
  });
  node.replaceChildren(...pieces);
}

function addBubble(chat, text, kind, at = new Date(), label = "") {
  chat.querySelector(".guide")?.remove();
  const time = new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const bubble = el("div", { class: "bubble" });
  if (kind === "user") bubble.textContent = text;
  else setText(bubble, text);
  const meta = el("div", { class: "meta" }, el("span", { text: time }),
    kind === "user" ? null : el("button", { class: "copy", type: "button", title: "Copy message",
      "aria-label": "Copy message", onclick: () => copyText(bubble.textContent) }, icon("copy")));
  const body = el("div", { class: "msg-body" }, label ? el("small", { class: "msg-label", text: label }) : null, bubble, meta);
  chat.append(el("div", { class: `message ${kind}` },
    kind === "user" ? null : el("span", { class: "msg-avatar" }, icon(kind === "human" ? "user" : "headset")), body));
  chat.scrollTop = chat.scrollHeight;
  return bubble;
}

// Buttons under a message. Choosing one removes them.
function addChoices(chat, bubble, choices) {
  const box = el("div", { class: "choices" }, ...choices.map(([label, action, hint]) =>
    el("button", { class: "choice", type: "button", onclick: () => { box.remove(); action(); } },
      el("span", { text: label }), hint ? el("small", { text: hint }) : null)));
  bubble.after(box);
  chat.scrollTop = chat.scrollHeight;
}

// The menu shown at the start of a new chat. Each option is [icon, title, hint, action].
function guide(chat, title, text, options) {
  chat.replaceChildren(el("div", { class: "guide" },
    el("div", { class: "guide-head" }, el("span", { class: "guide-icon" }, icon("headset")),
      el("h3", { text: title }), el("p", { text })),
    el("div", { class: "guide-list" }, ...options.map(([glyph, label, hint, action]) =>
      el("button", { class: "guide-item", type: "button", onclick: action },
        el("span", { class: "guide-glyph" }, icon(glyph)),
        el("span", { class: "grow" }, el("strong", { text: label }), el("small", { text: hint })),
        icon("arrow"))))));
}

const typingDots = () => el("span", { class: "typing", "aria-label": "Assistant is typing" }, el("i"), el("i"), el("i"));

// A button that opens the list of saved chats.
function historyMenu(button, onPick) {
  let chats = [];
  let current = null;
  const menu = el("div", { class: "menu", hidden: "" });
  button.parentElement.append(menu);
  const close = () => { menu.hidden = true; button.setAttribute("aria-expanded", "false"); };
  const draw = () => {
    menu.replaceChildren(el("div", { class: "menu-title", text: "Saved chats" }),
      ...(chats.length ? chats.map((c) => el("button", {
        class: c.id === current ? "menu-item active" : "menu-item", type: "button",
        onclick: () => { close(); onPick(c.id); },
      }, el("span", { text: c.title }), el("small", { text: timeAgo(c.last_at) })))
        : [el("p", { class: "muted menu-empty", text: "Your chats will be saved here." })]));
    button.querySelector(".count").textContent = chats.length || "";
  };
  button.onclick = () => {
    if (!menu.hidden) return close();
    draw();
    menu.hidden = false;
    button.setAttribute("aria-expanded", "true");
  };
  document.addEventListener("click", (e) => { if (!button.parentElement.contains(e.target)) close(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  return {
    fill(list, id) { chats = list; current = id; draw(); },
    select(id) { current = id; },
    disable(value) { button.disabled = value; if (value) close(); },
  };
}

// ---------- Feedback ----------

function notify(message, kind = "ok") {
  const toast = el("div", { class: `toast ${kind}`, role: "status" },
    icon(kind === "bad" ? "info" : kind === "news" ? "bell" : "check"), el("span", { text: message }));
  byId("toasts").append(toast);
  setTimeout(() => { toast.classList.add("leaving"); setTimeout(() => toast.remove(), 300); }, 4000);
}

function copyText(text) {
  navigator.clipboard.writeText(text).then(() => notify("Copied"), () => notify("Could not copy.", "bad"));
}

// Clicking outside a dialog closes it.
for (const dialog of document.querySelectorAll("dialog")) {
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });
}

// ---------- Sign-in and theme ----------

for (const toggle of document.querySelectorAll("[data-reveal]")) {
  toggle.onclick = () => {
    const field = byId(toggle.dataset.reveal);
    field.type = field.type === "password" ? "text" : "password";
    toggle.setAttribute("aria-label", field.type === "password" ? "Show password" : "Hide password");
    toggle.classList.toggle("on", field.type === "text");
  };
}

const root = document.documentElement;
function applyTheme(theme) {
  root.dataset.theme = theme;
  for (const button of document.querySelectorAll("[data-theme-toggle]")) {
    button.replaceChildren(icon(theme === "dark" ? "sun" : "moon"));
  }
}
applyTheme(localStorage.getItem("theme") || "light");
for (const button of document.querySelectorAll("[data-theme-toggle]")) {
  button.onclick = () => {
    applyTheme(root.dataset.theme === "dark" ? "light" : "dark");
    localStorage.setItem("theme", root.dataset.theme);
  };
}
