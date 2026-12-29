// The staff "Assistant" tab: one customer's orders beside a look-up chat.
// Uses `password` from staff.js, which is loaded after this file.
const assistantTab = (() => {
  const find = (id) => document.getElementById(id);
  const picker = find("a-customer");
  const chat = find("a-chat");
  const form = find("a-form");
  const input = find("a-message");
  const sendButton = find("a-send");
  const search = find("a-search");
  const historyList = find("a-history");
  const STATUS_FILTERS = {
    all: () => true,
    delivered: (o) => o.status === "delivered",
    shipped: (o) => o.status === "shipped",
    processing: (o) => o.status === "processing",
    refunds: (o) => o.refund_status,
    "final sale": (o) => o.final_sale,
  };

  let orders = [];
  let conversationId = null;
  let openOrder = null;
  let filter = "all";
  let session = 0;  // changes when the customer changes, so late replies are dropped
  let busy = false;

  const everyone = () => picker.value === "0";
  const chosen = () => orders.filter((o) => everyone() || o.customer_id === Number(picker.value))
    .sort((a, b) => b.ordered_on.localeCompare(a.ordered_on) || a.id - b.id);

  function renderOrders() {
    const mine = chosen();
    find("a-filters").replaceChildren(...Object.entries(STATUS_FILTERS).map(([name, test]) =>
      el("button", { class: name === filter ? "chip active" : "chip", type: "button",
        text: `${name} ${mine.filter(test).length}`,
        onclick: () => { filter = name; renderOrders(); } })));
    const wanted = search.value.trim().toLowerCase();
    const shown = mine.filter(STATUS_FILTERS[filter]).filter((o) =>
      !wanted || `${o.customer} ${o.email} ${o.item} ${o.id}`.toLowerCase().includes(wanted));
    find("a-orders").replaceChildren(...shown.map((order) => {
      const open = openOrder === order.id;
      return orderCard(everyone() ? { ...order, who: order.customer } : order, open,
        () => { openOrder = open ? null : order.id; renderOrders(); },
        el("p", { class: "muted", text: `Refund check: ${order.refund_check}` }),

        el("div", { class: "actions" },
          el("button", { class: "primary small", type: "button", text: "Ask about it",
            onclick: () => send(`Give me the status and details of order ${order.id}.`) }),
          el("button", { class: "outline small", type: "button", text: "Full details",
            onclick: () => showDetail(order) })));
    }));
    if (!shown.length) find("a-orders").append(el("p", { class: "muted", text: "No orders here." }));
  }

  function setBusy(value) {
    busy = value;
    sendButton.disabled = value;
  }

  function startChat() {
    session += 1;
    conversationId = null;
    openOrder = null;
    filter = "all";
    input.value = "";
    search.value = "";
    setBusy(false);
    historyList.value = "";
    chat.replaceChildren();
    const mine = chosen();
    if (!mine.length) return;
    const { customer, email } = mine[0];
    find("a-avatar").textContent = everyone() ? "All" : initials(customer);
    find("a-email").textContent = everyone() ? shopTotals() : email;
    input.placeholder = everyone() ? "Ask about any customer or order"
      : "Ask about this customer's orders";
    const card = (name, tone, text) => [name, tone, text, () => send(text)];
    welcome(chat, everyone() ? "What shall we look up?" : `About ${customer}`,
      "Look-up only: refunds are decided in the Refunds tab.", everyone()
        ? [card("chart", "blue", "Give me an overview of the shop."),
          card("refund", "pink", "Which refunds are waiting?"),
          card("clock", "amber", "What happened recently?")]
        : [card("box", "green", "What orders do they have?"),
          card("truck", "blue", "Which orders are still on the way?"),
          card("book", "amber", "What is the return policy?")]);
    find("a-suggestions").replaceChildren();
    renderOrders();
  }

  async function getChats(path) {
    const response = await fetch(path, { headers: { "X-Admin-Token": password } });
    return response.ok ? response.json() : [];
  }

  async function loadHistory() {
    const mySession = session;
    const chats = await getChats(`/admin/chats?customer_id=${Number(picker.value)}`).catch(() => []);
    if (mySession !== session) return [];
    fillHistory(historyList, chats, conversationId);
    return chats;
  }

  async function openChat(id) {
    startChat();
    const mySession = session;
    if (!id) return;
    const saved = await getChats(
      `/admin/chats/${encodeURIComponent(id)}?customer_id=${Number(picker.value)}`);
    if (mySession !== session) return;
    for (const message of saved) addBubble(chat, message.body, message.role, message.at);
    conversationId = id;
    loadHistory();
  }

  // Shows the latest saved chat for the chosen customer, if there is one.
  async function resume() {
    startChat();
    const chats = await loadHistory();
    if (chats.length) openChat(chats[0].id);
  }

  function shopTotals() {
    const customers = new Set(orders.map((o) => o.customer_id)).size;
    const requests = orders.filter((o) => o.refund_status).length;
    return `${customers} customers · ${orders.length} orders · ${requests} refund requests`;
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
        headers: { "Content-Type": "application/json", "X-Admin-Token": password },
        body: JSON.stringify({ customer_id: Number(picker.value), message: text,
          conversation_id: conversationId }),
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

  form.onsubmit = (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text || busy) return;
    input.value = "";
    send(text);
  };
  picker.onchange = resume;
  historyList.onchange = () => openChat(historyList.value);
  find("a-reset").onclick = startChat;
  search.oninput = renderOrders;

  return {
    // Called with fresh data; the chat stays unless the chosen customer is gone.
    update(latest) {
      orders = latest;
      const names = new Map(orders.map((o) => [o.customer_id, o.customer]));
      const before = picker.value;
      picker.replaceChildren(...[...names].sort((a, b) => a[0] - b[0])
        .map(([id, name]) => new Option(name, id)));
      picker.prepend(new Option("All customers", "0"));
      if (before === "0" || names.has(Number(before))) {
        picker.value = before;
        renderOrders();
        if (everyone()) find("a-email").textContent = shopTotals();
      } else {
        picker.value = "0";
        resume();
      }
    },
    reset() {
      session += 1;
      orders = [];
      conversationId = null;
      setBusy(false);
      input.value = "";
      search.value = "";
      for (const id of ["a-customer", "a-chat", "a-orders", "a-filters", "a-email", "a-avatar", "a-history"]) {
        find(id).replaceChildren();
      }
    },
  };
})();
