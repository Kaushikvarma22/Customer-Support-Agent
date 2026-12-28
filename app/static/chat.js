const customerSelect = document.getElementById("customer");
const chat = document.getElementById("chat");
const form = document.getElementById("form");
const input = document.getElementById("message");
const sendButton = document.getElementById("send");
const resetButton = document.getElementById("reset");
const suggestions = document.getElementById("suggestions");
const filters = document.getElementById("filters");
const ordersList = document.getElementById("orders");

const FILTERS = ["all", "delivered", "shipped", "processing"];
const STEPS = ["processing", "shipped", "delivered"];
const REASONS = ["it arrived damaged", "it stopped working", "it is the wrong size", "I changed my mind"];

let customers = [];
let conversationId = null;
let filter = "all";
let openOrder = null;
let busy = false;

const currentCustomer = () => customers.find((c) => c.id === Number(customerSelect.value));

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

// Fills in the refund sentence and offers common reasons to finish it.
function startRefund(order) {
  const start = `I want a refund for order ${order.id} because `;
  input.value = start;
  input.focus();
  setSuggestions(REASONS.map((reason) => [reason, () => { input.value = ""; send(start + reason); }]));
}

function tracker(status) {
  const reached = STEPS.indexOf(status);
  return el("div", { class: "tracker" }, ...STEPS.map((step, index) =>
    el("span", { class: index <= reached ? "step done" : "step", text: step })));
}

function orderCard(order) {
  const open = openOrder === order.id;
  const head = el("button", {
    class: "order-head", type: "button", "aria-expanded": open,
    onclick: () => { openOrder = open ? null : order.id; renderOrders(); },
  },
    el("span", { class: "order-title" },
      el("strong", { text: order.item }),
      el("small", { text: `#${order.id} · ${niceDate(order.ordered_on)}` })),
    el("span", { class: "order-side" },
      el("strong", { text: rupees(order.amount) }),
      order.refund_status
        ? badge(`refund ${order.refund_status}`, order.refund_status)
        : badge(order.status, order.status)));

  if (!open) return el("div", { class: "order" }, head);

  return el("div", { class: "order open" }, head,
    tracker(order.status),
    el("p", { class: "muted", text:
      (order.delivered_on ? `Delivered ${niceDate(order.delivered_on)}` : "Not delivered yet")
      + (order.final_sale ? " · Final sale" : "") }),
    el("div", { class: "actions" },
      el("button", { class: "primary small", type: "button", text: "Track",
        onclick: () => !busy && send(`Where is order ${order.id}?`) }),
      el("button", { class: "outline small", type: "button", text: "Request refund",
        onclick: () => !busy && startRefund(order) })));
}

function renderOrders() {
  const orders = currentCustomer().orders;
  filters.replaceChildren(...FILTERS.map((name) => {
    const total = orders.filter((o) => name === "all" || o.status === name).length;
    return el("button", {
      class: name === filter ? "chip active" : "chip", type: "button", text: `${name} ${total}`,
      onclick: () => { filter = name; renderOrders(); },
    });
  }));
  const shown = orders.filter((o) => filter === "all" || o.status === filter);
  ordersList.replaceChildren(...shown.map(orderCard));
  if (!shown.length) ordersList.append(el("p", { class: "muted", text: "No orders here." }));
}

function addMessage(text, kind) {
  const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const bubble = el("div", { class: "bubble", text });
  chat.append(el("div", { class: `message ${kind}` }, bubble, el("small", { text: time })));
  chat.scrollTop = chat.scrollHeight;
  return bubble;
}

function startChat() {
  const customer = currentCustomer();
  conversationId = null;
  openOrder = null;
  filter = "all";
  input.value = "";
  document.getElementById("avatar").textContent = initials(customer.name);
  chat.replaceChildren();
  addMessage(`Hi ${customer.name.split(" ")[0]}! Pick an order on the left, or ask me anything about your orders, our policies or a refund.`, "agent");
  renderOrders();
  defaultSuggestions();
}

function setBusy(value) {
  busy = value;
  sendButton.disabled = value;
  customerSelect.disabled = value;
  resetButton.disabled = value;
}

async function fetchCustomers() {
  const response = await fetch("/customers");
  if (!response.ok) throw new Error();
  return response.json();
}

async function send(text) {
  if (busy) return;
  setBusy(true);
  defaultSuggestions();
  addMessage(text, "user");
  const bubble = addMessage("", "agent");
  bubble.append(el("span", { class: "typing", "aria-label": "Assistant is typing" },
    el("i"), el("i"), el("i")));
  try {
    const response = await fetch("/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customer_id: Number(customerSelect.value),
        message: text,
        conversation_id: conversationId,
      }),
    });
    const data = await response.json();
    // The server explains its own errors in "detail".
    if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "");
    conversationId = data.conversation_id;
    bubble.textContent = data.answer;
  } catch (error) {
    bubble.textContent = error instanceof Error && error.name === "Error" && error.message
      ? error.message
      : "Sorry, something went wrong. Please try again.";
    bubble.classList.add("error");
  }
  setBusy(false);
  chat.scrollTop = chat.scrollHeight;
  input.focus();
  // A refund may have been created or decided, so refresh the order badges.
  try {
    customers = await fetchCustomers();
    renderOrders();
  } catch { /* the old list stays on screen */ }
}

form.onsubmit = (event) => {
  event.preventDefault();
  const text = input.value.trim();
  if (!text || busy) return;
  input.value = "";
  send(text);
};

customerSelect.onchange = startChat;
resetButton.onclick = startChat;

async function load() {
  try {
    customers = await fetchCustomers();
    for (const customer of customers) {
      customerSelect.add(new Option(customer.name, customer.id));
    }
    startChat();
  } catch {
    addMessage("The shop is unavailable. Please refresh the page.", "agent");
  }
}

load();
