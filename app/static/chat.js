const login = document.getElementById("login");
const shop = document.getElementById("shop");
const signOutButton = document.getElementById("signout");
const loginError = document.getElementById("login-error");
const chat = document.getElementById("chat");
const form = document.getElementById("form");
const input = document.getElementById("message");
const sendButton = document.getElementById("send");
const resetButton = document.getElementById("reset");
const suggestions = document.getElementById("suggestions");
const filters = document.getElementById("filters");
const ordersList = document.getElementById("orders");
const historyList = document.getElementById("history");

const FILTERS = {
  all: () => true,
  delivered: (o) => o.status === "delivered",
  shipped: (o) => o.status === "shipped",
  processing: (o) => o.status === "processing",
  "final sale": (o) => o.final_sale,
};
const REASONS = ["it arrived damaged", "it stopped working", "wrong size", "I changed my mind"];

let account = null;  // the signed-in customer's name and orders
let conversationId = null;
let filter = "all";
let openOrder = null;
let busy = false;
let refundFor = null;  // the order being explained in the chat, if any

function setSuggestions(items) {
  suggestions.replaceChildren(...items.map(([label, action]) =>
    el("button", { class: "chip", type: "button", text: label, onclick: () => !busy && action() })));
}

function defaultSuggestions() {
  setSuggestions([
    "What have I ordered?",
    "What is your return policy?",
    "How long do refunds take?",
  ].map((text) => [text, () => send(text)]));
}

// A refund is asked for in the chat: the next message typed is the explanation.
function startRefund(order) {
  if (busy) return;
  refundFor = order;
  const adding = order.refund_status === "pending";
  addMessage(adding
    ? (order.staff_message ? `Staff asked: "${order.staff_message}" Type your reply for order ${order.id} below.`
      : `Order ${order.id} (${order.item}): what else should staff know? Type it below.`)
    : `Why would you like a refund for order ${order.id} (${order.item})? Explain it below, or start with a common reason.`,
    "agent");
  input.value = "";
  input.maxLength = 500;
  input.placeholder = adding ? "Add more explanation" : "Explain why you need a refund";
  const reasons = adding ? [] : REASONS.map((reason) => [reason, () => {
    input.value = `${reason[0].toUpperCase()}${reason.slice(1)}. `;
    input.focus();
  }]);
  setSuggestions([...reasons, ["Cancel", endRefund]]);
  input.focus();
}

// Puts the message box back to ordinary questions.
function endRefund() {
  refundFor = null;
  input.maxLength = 1000;
  input.placeholder = "Ask about an order, policy or refund";
  defaultSuggestions();
}

// Sent straight to the refund rules, so it uses none of the AI allowance.
async function submitRefund(explanation) {
  const order = refundFor;
  const path = order.refund_status === "pending" ? "/refunds/details" : "/refunds";
  setBusy(true);
  addMessage(explanation, "user");
  const bubble = addMessage("", "agent");
  try {
    const response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ order_id: order.id, explanation, conversation_id: conversationId }),
    });
    if (response.status === 401) {
      setBusy(false);
      showLogin("Your session ended. Please sign in again.");
      return;
    }
    const data = await response.json();
    if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "");
    bubble.textContent = data.message;
    conversationId = data.conversation_id;
    endRefund();
    loadHistory();
  } catch (error) {
    bubble.textContent = error.message || "Please explain in a few more words and try again.";
    bubble.classList.add("error");
  }
  setBusy(false);
  chat.scrollTop = chat.scrollHeight;
  await refreshAccount();
}
function refundButton(order) {
  const button = (text, onclick) =>
    el("button", { class: "outline small", type: "button", text, onclick });
  if (order.final_sale) return button("Why no refund?", () => explainFinalSale(order));
  if (order.refund_status === "pending") {
    return button(order.staff_message ? "Reply to staff" : "Add more explanation", () => startRefund(order));
  }
  if (order.refund_problem) {
    return button("Why no refund?", () => addMessage(`Order ${order.id}: ${order.refund_problem}`, "agent"));
  }
  return button(order.refund_status === "rejected" ? "Request again (last chance)" : "Request refund",
    () => startRefund(order));
}

function card(order) {
  const open = openOrder === order.id;
  return orderCard(order, open,
    () => { openOrder = open ? null : order.id; renderOrders(); },
    el("div", { class: "actions" },
      el("button", { class: "primary small", type: "button", text: "Track",
        onclick: () => !busy && send(`Where is order ${order.id}?`) }),
      refundButton(order)));
}
// Answered by the page itself, so it uses none of the AI allowance.
function explainFinalSale(order) {
  addMessage(`Order ${order.id} (${order.item}) was sold as final sale, so it cannot be returned `
    + "or refunded, even within 30 days. Items marked \"final sale\" are listed under that filter.", "agent");
}

function renderOrders() {
  const orders = account.orders;
  filters.replaceChildren(...Object.entries(FILTERS).map(([name, test]) => {
    const total = orders.filter(test).length;
    return el("button", {
      class: name === filter ? "chip active" : "chip", type: "button", text: `${name} ${total}`,
      onclick: () => { filter = name; renderOrders(); },
    });
  }));
  const shown = orders.filter(FILTERS[filter]);
  ordersList.replaceChildren(...shown.map(card));
  if (!shown.length) ordersList.append(el("p", { class: "muted", text: "No orders here." }));
}

function addMessage(text, kind) {
  return addBubble(chat, text, kind);
}

// The next message typed goes to staff, not to the AI.
function replyMode(order) {
  refundFor = order;
  input.maxLength = 500;
  input.placeholder = `Reply to staff about order ${order.id}`;
  setSuggestions([["Not a reply, ask the assistant instead", endRefund]]);
}

// Shows each message from staff in the chat once.
const announced = new Set();

function announceStaffMessages() {
  for (const order of account.orders) {
    const key = `${order.id}: ${order.staff_message}`;
    const replied = (order.refund_reason || "").includes("\nReply to staff: ");
    if (order.refund_status === "pending" && order.staff_message && !replied && !announced.has(key)) {
      announced.add(key);
      addMessage(`Message from staff about order ${order.id} (${order.item}): "${order.staff_message}" `
        + "Type your reply below and it will be sent to staff.", "agent");
      replyMode(order);
    }
  }
}

function startChat(announce = true) {
  conversationId = null;
  openOrder = null;
  filter = "all";
  input.value = "";
  document.getElementById("avatar").textContent = initials(account.name);
  document.getElementById("name").textContent = account.name;
  chat.replaceChildren();
  const card = (name, tone, text, action) => [name, tone, text, () => !busy && action()];
  welcome(chat, `Hi ${account.name.split(" ")[0]}, how can we help?`,
    "Pick a card, choose an order on the left, or just type your question.", [
      card("truck", "blue", "Where is my latest order?", () => send("Where is my latest order?")),
      card("box", "green", "What have I ordered?", () => send("What have I ordered?")),
      card("book", "amber", "What is your return policy?", () => send("What is your return policy?")),
      card("refund", "pink", "I want a refund", showRefundable),
    ]);
  renderOrders();
  announced.clear();
  endRefund();
  if (announce) announceStaffMessages();
}

// Opens an order that can be refunded, so the customer sees where the button is.
function showRefundable() {
  const order = account.orders.find((o) => !o.refund_problem && !o.final_sale);
  if (!order) return addMessage("None of your orders can be refunded right now.", "agent");
  filter = "delivered";
  openOrder = order.id;
  renderOrders();
  ordersList.querySelector(".order.open")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  addMessage(`I opened order ${order.id} (${order.item}) on the left. Click "Request refund" there, `
    + "or choose another delivered order.", "agent");
}

// The list of saved chats. Failing to load it never stops the current chat.
async function loadHistory() {
  try {
    const response = await fetch("/chats");
    if (!response.ok) return [];
    const chats = await response.json();
    fillHistory(historyList, chats, conversationId);
    return chats;
  } catch {
    return [];
  }
}

async function openChat(id) {
  startChat(false);
  if (!id) return announceStaffMessages();
  const response = await fetch(`/chats/${encodeURIComponent(id)}`);
  if (!response.ok) return;
  for (const message of await response.json()) addBubble(chat, message.body, message.role, message.at);
  conversationId = id;
  historyList.value = id;
  announceStaffMessages();  // after the old messages, so it is not scrolled away
}

function setBusy(value) {
  historyList.disabled = value;
  busy = value;
  sendButton.disabled = value;
  signOutButton.disabled = value;
  resetButton.disabled = value;
}

// Returns null when nobody is signed in.
async function fetchAccount() {
  const response = await fetch("/me");
  if (response.status === 401) return null;
  if (!response.ok) throw new Error();
  return response.json();
}

// Shows the sign-in form and removes everything belonging to the last customer.
function showLogin(message = "") {
  account = null;
  conversationId = null;
  chat.replaceChildren();
  ordersList.replaceChildren();
  filters.replaceChildren();
  input.value = "";
  shop.hidden = true;
  signOutButton.hidden = true;
  login.hidden = false;
  loginError.textContent = message;
}

function showShop() {
  login.hidden = true;
  shop.hidden = false;
  signOutButton.hidden = false;
  startChat();
  // Carry on with the most recent saved chat.
  loadHistory().then((chats) => { if (chats.length && !busy && !conversationId) openChat(chats[0].id); });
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
    if (response.status === 401) {
      setBusy(false);
      showLogin("Your session ended. Please sign in again.");
      return;
    }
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

// A refund may have been created or decided, so reload the orders.
async function refreshAccount() {
  try {
    const latest = await fetchAccount();
    if (latest) {
      account = latest;
      renderOrders();
      announceStaffMessages();
    }
  } catch { /* the old list stays on screen */ }
}

// Picks up staff decisions while the page is open.
setInterval(() => {
  if (account && !busy && !document.hidden) refreshAccount();
}, 20000);

form.onsubmit = (event) => {
  event.preventDefault();
  const text = input.value.trim();
  if (!text || busy) return;
  input.value = "";
  if (refundFor) submitRefund(text);
  else send(text);
};

resetButton.onclick = () => { startChat(); historyList.value = ""; };

historyList.onchange = () => openChat(historyList.value);

login.onsubmit = async (event) => {
  event.preventDefault();
  loginError.textContent = "";
  try {
    const response = await fetch("/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: document.getElementById("username").value,
        password: document.getElementById("password").value,
      }),
    });
    if (!response.ok) {
      const data = await response.json();
      loginError.textContent = typeof data.detail === "string" ? data.detail : "Could not sign in.";
      return;
    }
    account = await fetchAccount();
    document.getElementById("password").value = "";
    showShop();
  } catch {
    loginError.textContent = "The shop is unavailable. Please try again.";
  }
};

signOutButton.onclick = async () => {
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
