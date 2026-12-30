// The staff "Assistant" page: orders beside a look-up chat.
// Uses `password` and `showDetail` from staff.js, which is loaded after this file.
const assistantTab = (() => {
  const picker = byId("a-customer");
  const chat = byId("a-chat");
  const input = byId("a-message");
  const search = byId("a-search");
  const STATUS_FILTERS = {
    All: () => true,
    Delivered: (o) => o.status === "delivered",
    Shipped: (o) => o.status === "shipped",
    Processing: (o) => o.status === "processing",
    Refunds: (o) => o.refund_status,
    "Final sale": (o) => o.final_sale,
  };
  const SHOP_ASKS = [
    ["home", "Shop overview", "Totals for every customer", "Give me an overview of the shop."],
    ["inbox", "Waiting refunds", "Requests that need a decision", "Which refunds are waiting?"],
    ["box", "Orders still processing", "Orders that have not shipped", "Which orders are still processing?"],
    ["pulse", "Recent activity", "The latest entries in the log", "What happened recently?"],
  ];
  const ONE_ASKS = [
    ["list", "All their orders", "Everything this customer bought", "What orders do they have?"],
    ["truck", "Still on the way", "Orders not delivered yet", "Which orders are still on the way?"],
    ["refund", "Refund status", "Any refund requests they made", "Do they have any refund requests?"],
    ["book", "Return policy", "Check the shop's rules", "What is the return policy?"],
  ];

  let orders = [];
  let conversationId = null;
  let openOrder = null;
  let filter = "All";
  let session = 0;  // changes when the customer changes, so late replies are dropped
  let busy = false;
  const saved = historyMenu(byId("a-history"), (id) => openChat(id));

  const everyone = () => picker.value === "0";
  const chosen = () => orders.filter((o) => everyone() || o.customer_id === Number(picker.value))
    .sort((a, b) => b.ordered_on.localeCompare(a.ordered_on) || a.id - b.id);

  function renderOrders() {
    const mine = chosen();
    byId("a-filters").replaceChildren(...Object.entries(STATUS_FILTERS).map(([name, test]) =>
      chip(name, name === filter, () => { filter = name; renderOrders(); }, mine.filter(test).length)));
    const wanted = search.value.trim().toLowerCase();
    const shown = mine.filter(STATUS_FILTERS[filter]).filter((o) =>
      !wanted || `${o.customer} ${o.email} ${o.item} ${o.id}`.toLowerCase().includes(wanted));
    byId("a-orders").replaceChildren(...shown.map((order) => {
      const open = openOrder === order.id;
      return el("div", { class: open ? "row-card open" : "row-card" },
        el("button", { class: "order-head", type: "button", "aria-expanded": open,
          onclick: () => { openOrder = open ? null : order.id; renderOrders(); } },
          productIcon(order.item),
          el("span", { class: "grow" }, el("strong", { class: "item", text: order.item }),
            el("small", { text: `#${order.id} · ${everyone() ? order.customer : rupees(order.amount)}` })),
          order.refund_status ? badge(order.refund_status, order.refund_status) : badge(order.status, order.status)),
        open ? el("div", { class: "order-more" }, ...orderDetails(order),
          el("p", { class: "small-text" }, el("strong", { text: "Refund check: " }), order.refund_check),
          el("div", { class: "actions" },
            el("button", { class: "btn small primary", type: "button", text: "Ask about it",
              onclick: () => send(`Give me the status and details of order ${order.id}.`) }),
            el("button", { class: "btn small outline", type: "button", text: "Full details",
              onclick: () => showDetail(order) }))) : null);
    }));
    if (!shown.length) byId("a-orders").append(emptyState("search", "No orders here"));
  }

  function setBusy(value) {
    busy = value;
    byId("a-send").disabled = value;
  }

  function shopTotals() {
    const customers = new Set(orders.map((o) => o.customer_id)).size;
    const requests = orders.filter((o) => o.refund_status).length;
    return `${customers} customers · ${orders.length} orders · ${requests} refund requests`;
  }

  function startChat() {
    session += 1;
    conversationId = null;
    openOrder = null;
    filter = "All";
    input.value = "";
    search.value = "";
    setBusy(false);
    saved.select(null);
    chat.replaceChildren();
    const mine = chosen();
    if (!mine.length) return;
    const { customer, email } = mine[0];
    const asks = everyone() ? SHOP_ASKS : ONE_ASKS;
    byId("a-email").textContent = everyone() ? shopTotals() : email;
    byId("a-title").textContent = everyone() ? "Asking about all customers" : `Asking about ${customer}`;
    input.placeholder = everyone() ? "Ask about any customer or order" : "Ask about this customer's orders";
    guide(chat, everyone() ? "What would you like to look up?" : `What do you need about ${customer}?`,
      "This assistant can read shop data but cannot change it.",
      asks.map(([glyph, label, hint, text]) => [glyph, label, hint, () => send(text)]));
    byId("a-suggestions").replaceChildren(...asks.map(([, label, , text]) =>
      el("button", { class: "quick-btn", type: "button", text: label, onclick: () => send(text) })));
    renderOrders();
  }

  async function getChats(path) {
    const response = await fetch(path, { headers: password ? { "X-Admin-Token": password } : {} });
    return response.ok ? response.json() : [];
  }

  async function loadHistory() {
    const mySession = session;
    const chats = await getChats(`/admin/chats?customer_id=${Number(picker.value)}`).catch(() => []);
    if (mySession !== session) return [];
    saved.fill(chats, conversationId);
    return chats;
  }

  async function openChat(id) {
    startChat();
    const mySession = session;
    const messages = await getChats(
      `/admin/chats/${encodeURIComponent(id)}?customer_id=${Number(picker.value)}`).catch(() => []);
    if (mySession !== session) return;
    for (const message of messages) addBubble(chat, message.body, message.role, message.at);
    conversationId = id;
    saved.select(id);
  }

  // Shows the latest saved chat for the chosen customer, if there is one.
  async function resume() {
    startChat();
    saved.fill([], null);
    const chats = await loadHistory();
    if (chats.length && !busy && !conversationId) openChat(chats[0].id);
  }

  async function send(text) {
    if (busy) return;
    setBusy(true);
    const mySession = session;
    addBubble(chat, text, "user");
    const bubble = addBubble(chat, "", "agent");
    bubble.append(typingDots());
    let answer;
    let failed = false;
    try {
      const response = await fetch("/admin/chat", {
        method: "POST",
        headers: password
          ? { "Content-Type": "application/json", "X-Admin-Token": password }
          : { "Content-Type": "application/json" },
        body: JSON.stringify({ customer_id: Number(picker.value), message: text, conversation_id: conversationId }),
      });
      const data = await response.json();
      failed = !response.ok;
      if (failed) {
        answer = typeof data.detail === "string" ? data.detail : "That did not work.";
      } else {
        answer = data.answer;
        if (mySession === session) {
          conversationId = data.conversation_id;
          loadHistory();
        }
      }
    } catch {
      failed = true;
      answer = "Sorry, something went wrong. Please try again.";
    }
    if (mySession !== session) return;
    setText(bubble, answer);
    if (failed) bubble.classList.add("error");
    chat.scrollTop = chat.scrollHeight;
    setBusy(false);
  }

  byId("a-form").onsubmit = (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text || busy) return;
    input.value = "";
    send(text);
  };
  picker.onchange = resume;
  byId("a-reset").onclick = startChat;
  search.oninput = renderOrders;

  return {
    // Called with fresh data; the chat stays unless the chosen customer is gone.
    update(latest) {
      orders = latest;
      const names = new Map(orders.map((o) => [o.customer_id, o.customer]));
      const before = picker.value;
      picker.replaceChildren(new Option("All customers", "0"),
        ...[...names].sort((a, b) => a[1].localeCompare(b[1])).map(([id, name]) => new Option(name, id)));
      if (before === "0" || names.has(Number(before))) {
        picker.value = before;
        renderOrders();
        if (everyone()) byId("a-email").textContent = shopTotals();
      } else {
        picker.value = "0";
        resume();
      }
    },
    focus(customerId) {
      if (picker.value === String(customerId)) return;
      picker.value = String(customerId);
      resume();
    },
    reset() {
      session += 1;
      orders = [];
      conversationId = null;
      setBusy(false);
      saved.fill([], null);
      input.value = "";
      search.value = "";
      for (const id of ["a-customer", "a-chat", "a-orders", "a-filters", "a-email", "a-suggestions"]) byId(id).replaceChildren();
    },
  };
})();
