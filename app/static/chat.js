const login = byId("login");
const shop = byId("shop");
const chat = byId("chat");
const form = byId("form");
const input = byId("message");
const suggestions = byId("suggestions");
const ordersList = byId("orders");
const find = byId("find");

const canRefund = (o) => !o.refund_problem && !o.final_sale;
const FILTERS = {
  All: () => true,
  Delivered: (o) => o.status === "delivered",
  Shipped: (o) => o.status === "shipped",
  Processing: (o) => o.status === "processing",
  "On the way": (o) => o.status !== "delivered",
  "Can refund": canRefund,
  Refunds: (o) => o.refund_status,
  "Final sale": (o) => o.final_sale,
};
const CHIPS = ["All", "Delivered", "Shipped", "Processing", "Final sale"];
const REASONS = ["It arrived damaged", "Wrong item delivered", "It stopped working", "Wrong size", "I changed my mind"];

let account = null;  // the signed-in customer's name and orders
let conversationId = null;
let filter = "All";
let openOrder = null;
let busy = false;
let refundFor = null;  // the order being explained in the chat, if any

const saved = historyMenu(byId("history"), (id) => openChat(id));
orderLinks = { has: (id) => !!account?.orders.some((o) => o.id === id), open: (id) => reveal(id) };

// On small screens only one side is shown at a time.
function showView(view) {
  shop.dataset.view = view;
  if (view === "chat") { byId("chat-dot").hidden = true; chat.scrollTop = chat.scrollHeight; }
}
for (const b of document.querySelectorAll("[data-go]")) b.onclick = () => showView(b.dataset.go);

function setSuggestions(items) {
  suggestions.replaceChildren(...items.map(([label, action]) =>
    el("button", { class: "quick-btn", type: "button", text: label, onclick: () => !busy && action() })));
}

function defaultSuggestions() {
  setSuggestions([
    ["Start a refund", chooseRefund],
    ["What have I ordered?", () => send("What have I ordered?")],
    ["Return policy", () => send("What is your return policy?")],
    ["How long do refunds take?", () => send("How long do refunds take?")],
  ]);
}

function addMessage(text, kind, label) {
  showView("chat");
  return addBubble(chat, text, kind, new Date(), label);
}

// ---------- Guided help ----------

function daysLeft(order) {
  const left = Math.max(0, 30 - daysSince(order.delivered_on));
  return left === 0 ? "Last day to refund" : `${plural(left, "day")} left to refund`;
}

function chooseRefund() {
  if (busy) return;
  endRefund();
  const options = account.orders.filter(canRefund);
  if (!options.length) return addMessage("None of your orders can be refunded right now.", "agent");
  const bubble = addMessage("Which order would you like a refund for? These are the ones that qualify.", "agent");
  addChoices(chat, bubble, options.map((o) => [`${o.item} · ${rupees(o.amount)}`, () => startRefund(o), daysLeft(o)]));
}

function chooseTracking() {
  if (busy) return;
  const moving = account.orders.filter(FILTERS["On the way"]);
  const options = (moving.length ? moving : account.orders).slice(0, 5);
  const bubble = addMessage(moving.length ? "Which order should I check?" : "All your orders have arrived. Which one should I check?", "agent");
  addChoices(chat, bubble, options.map((o) => [o.item, () => send(`Where is order ${o.id}?`), `#${o.id} · ${o.status}`]));
}

function choosePolicy() {
  if (busy) return;
  const bubble = addMessage("Which policy would you like to know about?", "agent");
  addChoices(chat, bubble, [
    ["Returns", () => send("What is your return policy?")],
    ["Refund timing", () => send("How long do refunds take?")],
    ["Shipping", () => send("What is your shipping policy?")],
    ["Cancellation", () => send("What is your cancellation policy?")],
  ]);
}

// ---------- Refunds in the chat ----------

// Shows above the message box what the next message will do.
function setMode(order, title) {
  refundFor = order;
  input.maxLength = 500;
  form.classList.add("refunding");
  byId("mode").replaceChildren(icon(awaitingReply(order) ? "user" : "refund"),
    el("span", { class: "grow" }, el("strong", { text: title }), el("small", { text: `${order.item} · #${order.id}` })),
    el("button", { class: "icon-btn", type: "button", title: "Cancel", "aria-label": "Cancel", onclick: endRefund }, icon("close")));
  byId("mode").hidden = false;
  requestAnimationFrame(() => { chat.scrollTop = chat.scrollHeight; });
}

// A refund is asked for in the chat: the next message typed is the explanation.
function startRefund(order) {
  if (busy) return;
  if (refundFor?.id === order.id) { showView("chat"); return input.focus(); }
  input.value = "";
  if (order.refund_status === "pending") {
    if (!canMessageStaff(order) && !awaitingReply(order)) {
      addMessage(`Staff already have ${STAFF_MESSAGES} messages about order ${order.id}.`, "agent");
      return;
    }
    if (order.staff_message) {
      addMessage(order.staff_message, "human", `Staff · ${order.item}`);
      replyMode(order);
    } else {
      addMessage(`What else should staff know about order ${order.id}? You can send up to ${STAFF_MESSAGES} messages, including your first reason. Type the next one below.`, "agent");
      setMode(order, "Adding details for staff");
      input.placeholder = "Add more explanation";
      setSuggestions([]);
    }
  } else {
    const again = order.refund_status === "rejected" ? " This is your last request for this order." : "";
    addMessage(`Why would you like a refund for order ${order.id} (${order.item})?${again} Pick a reason or explain below.`, "agent");
    setMode(order, "Requesting a refund");
    input.placeholder = "Explain why you need a refund";
    setSuggestions(REASONS.map((reason) => [reason, () => { input.value = `${reason}. `; input.focus(); }]));
  }
  input.focus();
}

// The next message typed goes to staff, not to the AI.
function replyMode(order) {
  const left = STAFF_MESSAGES - customerMessages(order);
  setMode(order, `Replying to staff · ${plural(left, "message")} left`);
  input.placeholder = "Write your reply to staff";
  setSuggestions([["Ask the assistant instead", endRefund]]);
}

// Puts the message box back to ordinary questions.
function endRefund() {
  refundFor = null;
  input.maxLength = 1000;
  input.placeholder = "Type your question…";
  form.classList.remove("refunding");
  byId("mode").hidden = true;
  defaultSuggestions();
}

// Sent straight to the refund rules, so it uses none of the AI allowance.
async function submitRefund(explanation) {
  const order = refundFor;
  const adding = order.refund_status === "pending";
  setBusy(true);
  addMessage(explanation, "user");
  const bubble = addMessage("", "agent");
  bubble.append(typingDots());
  try {
    const response = await fetch(adding ? "/refunds/details" : "/refunds", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ order_id: order.id, explanation, conversation_id: conversationId }),
    });
    if (response.status === 401) return expired();
    const data = await response.json();
    if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "");
    setText(bubble, data.message);
    conversationId = data.conversation_id;
    if (adding) notify("Sent to staff");
    else if (data.message.includes("was submitted")) notify("Refund request submitted");
    loadHistory();
    await refreshAccount();
    const latest = account.orders.find((o) => o.id === order.id);
    // Stay with staff while more of the six messages can still be kept.
    if (adding && latest && canMessageStaff(latest)) {
      if (latest.staff_message) replyMode(latest);
      else {
        setMode(latest, "Adding details for staff");
        input.placeholder = "Add more explanation";
      }
    } else {
      endRefund();
      if (adding && latest && !canMessageStaff(latest) && !latest.staff_message) {
        addMessage(`Staff now have all ${STAFF_MESSAGES} messages about this request.`, "agent");
      }
    }
    setBusy(false);
    chat.scrollTop = chat.scrollHeight;
    return;
  } catch (error) {
    bubble.textContent = error.message || "Please explain in a few more words and try again.";
    bubble.classList.add("error");
  }
  setBusy(false);
  chat.scrollTop = chat.scrollHeight;
  await refreshAccount();
}

// ---------- Orders ----------

function refundButton(order) {
  const button = (text, onclick, style = "soft") =>
    el("button", { class: `btn small ${style}`, type: "button", text, onclick });
  if (order.final_sale) return button("Why no refund?", () => explainFinalSale(order), "quiet");
  if (awaitingReply(order)) return button("Reply to staff", () => startRefund(order), "warm");
  if (canMessageStaff(order)) return button(order.staff_message ? "Message staff" : "Add details", () => startRefund(order));
  if (order.refund_status === "pending") return button("Message limit reached", () => startRefund(order), "quiet");
  if (order.refund_problem) {
    return button("Why no refund?", () => addMessage(`Order ${order.id}: ${order.refund_problem}`, "agent"), "quiet");
  }
  return button(order.refund_status === "rejected" ? "Request again" : "Request refund", () => startRefund(order));
}

// Answered by the page itself, so it uses none of the AI allowance.
function explainFinalSale(order) {
  addMessage(`Order ${order.id} (${order.item}) was sold as final sale, so it cannot be returned `
    + "or refunded, even within 30 days. Items marked \"Final sale\" are listed under that filter.", "agent");
}

function card(order) {
  const open = openOrder === order.id;
  const toggle = () => { openOrder = open ? null : order.id; renderOrders(); };
  let hint = order.delivered_on ? `Delivered ${niceDate(order.delivered_on)}` : `Ordered ${niceDate(order.ordered_on)}`;
  if (canRefund(order)) hint = order.refund_status === "rejected" ? "One more request allowed" : daysLeft(order);
  if (order.final_sale) hint = "";
  if (awaitingReply(order)) hint = "Staff asked you a question";
  return el("article", { class: `order${open ? " open" : ""}${awaitingReply(order) ? " attention" : ""}`, "data-id": order.id },
    el("button", { class: "order-head", type: "button", "aria-expanded": open, onclick: toggle },
      productIcon(order.item),
      el("span", { class: "grow" }, el("strong", { class: "item", text: order.item }),
        el("small", { text: `#${order.id} · ${rupees(order.amount)}` })),
      el("span", { class: "chev" }, icon("arrow"))),
    el("div", { class: "order-status" }, orderBadges(order), el("span", { class: "hint", text: hint })),
    open ? el("div", { class: "order-more" }, ...orderDetails(order)) : miniProgress(order.status),
    el("div", { class: "actions" },
      el("button", { class: "btn small outline", type: "button", onclick: () => send(`Where is order ${order.id}?`) },
        icon("truck"), "Track"),
      refundButton(order)));
}

function setFilter(name) {
  filter = name;
  renderOrders();
}

function reveal(id) {
  filter = "All";
  find.value = "";
  openOrder = id;
  renderOrders();
  showView("orders");
  const node = ordersList.querySelector(`[data-id="${id}"]`);
  node.scrollIntoView({ block: "center", behavior: "smooth" });
  node.classList.add("flash");
}

function renderSummary() {
  const orders = account.orders;
  const count = (name) => orders.filter(FILTERS[name]).length;
  const tiles = [["All", "All orders", "box", "indigo"], ["On the way", "On the way", "truck", "sky"],
    ["Can refund", "Can be refunded", "refund", "lime"], ["Refunds", "My refunds", "clock", "amber"]];
  byId("summary").replaceChildren(...tiles.map(([name, label, glyph, tone]) =>
    el("button", { class: name === filter ? "tile active" : "tile", type: "button", "aria-pressed": name === filter,
      onclick: () => setFilter(name) },
      el("span", { class: `product ${tone}` }, icon(glyph)),
      el("span", {}, el("strong", { text: count(name) }), el("small", { text: label })))));

  const moving = count("On the way");
  byId("hero-text").textContent = moving
    ? `You have ${plural(moving, "order")} on the way. Need a hand with anything?`
    : "All your orders have arrived. Need a hand with anything?";

  byId("alert").replaceChildren(...orders.filter(awaitingReply).map((o) =>
    el("div", { class: "alert" }, icon("bell"),
      el("div", { class: "grow" }, el("strong", { text: `Staff have a question about your ${o.item}` }),
        el("p", { text: o.staff_message })),
      el("button", { class: "btn small warm", type: "button", text: "Reply", onclick: () => startRefund(o) }))));
}

function renderOrders() {
  renderSummary();
  const orders = account.orders;
  const names = CHIPS.includes(filter) ? CHIPS : [...CHIPS, filter];
  byId("filters").replaceChildren(...names.map((name) =>
    chip(name, name === filter, () => setFilter(name), orders.filter(FILTERS[name]).length)));
  const wanted = find.value.trim().toLowerCase();
  const shown = orders.filter(FILTERS[filter]).filter((o) => `${o.item} #${o.id}`.toLowerCase().includes(wanted));
  ordersList.replaceChildren(...shown.map(card));
  if (!shown.length) ordersList.append(emptyState("search", "No orders here", "Try another filter or search."));
}

// ---------- Chat flow ----------

// Shows each message from staff in the chat once.
const announced = new Set();

function announceStaffMessages() {
  for (const order of account.orders) {
    const key = `${order.id}: ${order.staff_message}`;
    if (awaitingReply(order) && !announced.has(key)) {
      announced.add(key);
      addBubble(chat, order.staff_message, "human", new Date(), `Staff · ${order.item} (#${order.id})`);
      if (!refundFor) replyMode(order);
      if (shop.dataset.view !== "chat") byId("chat-dot").hidden = false;
    }
  }
}

function startChat(announce = true) {
  conversationId = null;
  input.value = "";
  saved.select(null);
  const first = account.name.split(" ")[0];
  guide(chat, `Hi ${first}, what do you need help with?`, "Choose an option or type your own question.", [
    ["truck", "Track an order", "See where your parcel is", chooseTracking],
    ["refund", "Get a refund", "Pick an order and tell us why", chooseRefund],
    ["book", "Check a policy", "Returns, shipping and more", choosePolicy],
    ["list", "See all my orders", "A quick summary from the assistant", () => send("What have I ordered?")],
  ]);
  announced.clear();
  endRefund();
  if (announce) announceStaffMessages();
}

// The list of saved chats. Failing to load it never stops the current chat.
async function loadHistory() {
  try {
    const response = await fetch("/chats");
    if (!response.ok) return [];
    const chats = await response.json();
    if (account) saved.fill(chats, conversationId);
    return chats;
  } catch {
    return [];
  }
}

async function openChat(id) {
  startChat(false);
  const response = await fetch(`/chats/${encodeURIComponent(id)}`);
  if (!response.ok) return announceStaffMessages();
  for (const message of await response.json()) addBubble(chat, message.body, message.role, message.at);
  conversationId = id;
  saved.select(id);
  announceStaffMessages();  // after the old messages, so it is not scrolled away
}

function setBusy(value) {
  busy = value;
  saved.disable(value);
  for (const id of ["send", "signout", "reset"]) byId(id).disabled = value;
}

async function send(text) {
  if (busy) return;
  setBusy(true);
  endRefund();
  addMessage(text, "user");
  const bubble = addMessage("", "agent");
  bubble.append(typingDots());
  try {
    const response = await fetch("/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: text, conversation_id: conversationId }),
    });
    if (response.status === 401) return expired();
    const data = await response.json();
    // The server explains its own errors in "detail".
    if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "");
    conversationId = data.conversation_id;
    setText(bubble, data.answer);
    loadHistory();
  } catch (error) {
    bubble.textContent = error instanceof Error && error.name === "Error" && error.message
      ? error.message
      : "Sorry, something went wrong. Please try again.";
    bubble.classList.add("error");
  }
  setBusy(false);
  chat.scrollTop = chat.scrollHeight;
  input.focus();
  await refreshAccount();
}

// ---------- Account ----------

// Returns null when nobody is signed in.
async function fetchAccount() {
  const response = await fetch("/me");
  if (response.status === 401) return null;
  if (!response.ok) throw new Error();
  return response.json();
}

// A refund may have been created or decided, so reload the orders.
async function refreshAccount() {
  try {
    const latest = await fetchAccount();
    if (!latest || !account || JSON.stringify(latest) === JSON.stringify(account)) return;
    const before = new Map(account.orders.map((o) => [o.id, o]));
    for (const o of latest.orders) {
      const old = before.get(o.id);
      if (old?.refund_status === "pending" && o.refund_status !== "pending") {
        notify(`Your refund for ${o.item} was ${o.refund_status}`, o.refund_status === "approved" ? "ok" : "news");
        if (refundFor?.id === o.id) endRefund();
      }
      if (old && !old.staff_message && o.staff_message) notify(`New message from staff about ${o.item}`, "news");
    }
    account = latest;
    renderOrders();
    announceStaffMessages();
  } catch { /* the old list stays on screen */ }
}

// Picks up staff questions and decisions while the customer page is open.
function watchAccount() {
  if (account && !busy) refreshAccount();
}
setInterval(() => {
  if (!document.hidden) watchAccount();
}, 4000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) watchAccount();
});
window.addEventListener("focus", watchAccount);

function expired() {
  setBusy(false);
  showLogin("Your session ended. Please sign in again.");
}

// Shows the sign-in form and removes everything belonging to the last customer.
function showLogin(message = "") {
  account = null;
  conversationId = null;
  endRefund();
  saved.fill([], null);
  for (const id of ["chat", "orders", "filters", "summary", "alert", "mode"]) byId(id).replaceChildren();
  input.value = "";
  find.value = "";
  shop.hidden = true;
  byId("welcome").hidden = false;
  byId("login-error").textContent = message;
}

function showShop() {
  byId("welcome").hidden = true;
  shop.hidden = false;
  filter = "All";
  openOrder = null;
  showView("orders");
  byId("avatar").replaceChildren(avatar(account.name));
  byId("name").textContent = account.name;
  byId("hello").textContent = `Hello, ${account.name.split(" ")[0]}`;
  renderOrders();
  startChat();
  // Carry on with the most recent saved chat.
  loadHistory().then((chats) => {
    if (chats.length && !busy && !conversationId && !chat.querySelector(".message.user, .choices")) openChat(chats[0].id);
  });
}

form.onsubmit = (event) => {
  event.preventDefault();
  const text = input.value.trim();
  if (!text || busy) return;
  input.value = "";
  if (refundFor) submitRefund(text);
  else send(text);
};
find.oninput = renderOrders;
byId("reset").onclick = () => startChat();
byId("hero-refund").onclick = chooseRefund;

login.onsubmit = async (event) => {
  event.preventDefault();
  const error = byId("login-error");
  const button = byId("login-btn");
  error.textContent = "";
  button.disabled = true;
  button.textContent = "Signing in…";
  try {
    const response = await fetch("/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: byId("username").value, password: byId("password").value }),
    });
    if (!response.ok) {
      const data = await response.json();
      error.textContent = typeof data.detail === "string" ? data.detail : "Could not sign in.";
    } else {
      account = await fetchAccount();
      byId("password").value = "";
      showShop();
    }
  } catch {
    error.textContent = "The shop is unavailable. Please try again.";
  }
  button.disabled = false;
  button.textContent = "Sign in";
};

byId("signout").onclick = async () => {
  try {
    await fetch("/logout", { method: "POST" });
    showLogin();
  } catch { /* still signed in, so the page stays as it is */ }
};

async function load() {
  try {
    account = await fetchAccount();
    if (account) showShop();
    else showLogin();
  } catch {
    showLogin("The shop is unavailable. Please refresh the page.");
  }
}

load();
